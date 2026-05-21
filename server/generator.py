import asyncio
import tempfile
from pathlib import Path
from typing import Any

from .cache import CacheStore, child_page_id, root_page_id
from .config import RuntimeConfig
from .marker import mark_click
from .models import ImageClient, LlmClient


LANG_NAMES = {"zh": "中文", "en": "English"}
LANG_LABELS = {"zh": "中文", "en": "English"}


class PageGenerator:
    def __init__(
        self,
        cache: CacheStore,
        config: RuntimeConfig,
        generated_dir: Path,
    ) -> None:
        self.cache = cache
        self.config = config
        self.generated_dir = generated_dir
        self.lock = asyncio.Lock()

    def get_topic_info(
        self, query: str, lang: str, prompts: dict[str, str]
    ) -> dict[str, Any]:
        """Get topic info (cached or from LLM). Synchronous."""
        cached = self.cache.read_topic(query, lang)
        if cached:
            return cached
        llm = LlmClient(self.config)
        info = llm.json(
            "Return valid JSON only.",
            prompts["topic_info"].format(
                query=query,
                lang_label=LANG_LABELS[lang],
            ),
        )
        self.cache.write_topic(query, lang, info)
        return info

    async def get_topic_info_async(
        self, query: str, lang: str, prompts: dict[str, str]
    ) -> dict[str, Any]:
        """Async wrapper for get_topic_info."""
        cached = self.cache.read_topic(query, lang)
        if cached:
            return cached
        if not self.config.ready():
            raise PermissionError("API keys are not configured")
        return await asyncio.to_thread(self.get_topic_info, query, lang, prompts)


    async def create_root(
        self,
        query: str,
        tab: str,
        lang: str,
        prompts: dict[str, str],
    ) -> dict[str, Any]:
        page_id = root_page_id(query, tab, lang)
        cached = self.cache.read_page(page_id)
        if cached:
            return cached

        async with self.lock:
            cached = self.cache.read_page(page_id)
            if cached:
                return cached
            return await asyncio.wait_for(
                asyncio.to_thread(self._create_root_sync, page_id, query, tab, lang, prompts),
                timeout=210,
            )

    async def create_child(
        self,
        parent_id: str,
        click: dict[str, float],
        prompts: dict[str, str],
    ) -> dict[str, Any]:
        nearby = self.cache.find_nearby_child(parent_id, click["x"], click["y"])
        if nearby:
            return nearby
        page_id = child_page_id(parent_id, click["x"], click["y"])
        cached = self.cache.read_page(page_id)
        if cached:
            return cached

        async with self.lock:
            nearby = self.cache.find_nearby_child(parent_id, click["x"], click["y"])
            if nearby:
                return nearby
            cached = self.cache.read_page(page_id)
            if cached:
                return cached
            return await asyncio.wait_for(
                asyncio.to_thread(self._create_child_sync, page_id, parent_id, click, prompts),
                timeout=210,
            )

    def _create_root_sync(
        self,
        page_id: str,
        query: str,
        tab: str,
        lang: str,
        prompts: dict[str, str],
    ) -> dict[str, Any]:
        self._ensure_ready()
        image_client = ImageClient(self.config)
        topic = self.get_topic_info(query, lang, prompts)
        image_prompt = self._root_prompt(tab, prompts, topic, lang)
        image_bytes = image_client.generate(image_prompt)
        caption = topic.get("caption", "")
        page = {
            "id": page_id,
            "imageUrl": f"/static/generated/{page_id}.png",
            "caption": caption,
            "parentId": None,
            "parentClick": None,
            "initialQuery": query,
            "tab": tab,
            "lang": lang,
            "topicInfo": topic,
        }
        self.cache.write_page(page_id, image_bytes, page)
        return page

    def _create_child_sync(
        self,
        page_id: str,
        parent_id: str,
        click: dict[str, float],
        prompts: dict[str, str],
    ) -> dict[str, Any]:
        self._ensure_ready()
        parent = self.cache.read_page(parent_id)
        if not parent:
            raise ValueError("Parent page not found")

        image_client = ImageClient(self.config)
        llm = LlmClient(self.config)
        with tempfile.NamedTemporaryFile(suffix=".png", delete=False) as marked:
            marked_path = Path(marked.name)
        try:
            mark_click(self.cache.image_path(parent_id), marked_path, click["x"], click["y"])
            style = prompts["style_description"].format(lang_name=LANG_NAMES[parent["lang"]])
            image_prompt = prompts["drill_down"].format(STYLE_DESCRIPTION=style)
            image_bytes = image_client.edit(marked_path, image_prompt)
        finally:
            marked_path.unlink(missing_ok=True)

        caption = llm.text(
            prompts["caption_drill"].format(
                lang_label=LANG_LABELS[parent["lang"]],
                parent_caption=parent.get("caption", ""),
                tab=parent.get("tab", ""),
            )
        )
        page = {
            "id": page_id,
            "imageUrl": f"/static/generated/{page_id}.png",
            "caption": caption,
            "parentId": parent_id,
            "parentClick": {"x": round(click["x"], 4), "y": round(click["y"], 4)},
            "initialQuery": parent["initialQuery"],
            "tab": parent["tab"],
            "lang": parent["lang"],
        }
        self.cache.write_page(page_id, image_bytes, page)
        return page

    def _ensure_ready(self) -> None:
        if not self.config.ready():
            raise PermissionError("API keys are not configured")

    def _root_prompt(
        self, tab: str, prompts: dict[str, str], topic: dict[str, Any], lang: str
    ) -> str:
        style = prompts["style_description"].format(lang_name=LANG_NAMES[lang])
        tabs = topic.get("tabs") or []
        tab_data = None
        for t in tabs:
            if t.get("key") == tab:
                tab_data = t
                break
        if not tab_data and tabs:
            tab_data = tabs[0]
        if not tab_data:
            tab_data = {
                "visual_description": f"A detailed scientific illustration about {topic.get('title', '')}",
                "features": [],
            }

        features = list(tab_data.get("features") or [])[:4]
        while len(features) < 4:
            features.append({"title": "...", "desc": "..."})

        values = {
            "STYLE_DESCRIPTION": style,
            "title": topic.get("title", ""),
            "en_title": topic.get("en_title", ""),
            "subtitle": topic.get("subtitle", ""),
            "summary": topic.get("summary", ""),
            "visual_description": tab_data.get("visual_description", ""),
        }
        for i, f in enumerate(features, start=1):
            values[f"f{i}_title"] = f.get("title", "")
            values[f"f{i}_desc"] = f.get("desc", "")
        return prompts["page_root"].format(**values)
