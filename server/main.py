from pathlib import Path
from typing import Literal

from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field, model_validator

from .cache import CacheStore, ID_PATTERN
from .config import runtime_config
from .generator import PageGenerator
from .models import ModelCallError
from .prompts import DEFAULT_PROMPTS, PromptStore


ROOT = Path(__file__).resolve().parents[1]
STATIC_DIR = ROOT / "static"
GENERATED_DIR = STATIC_DIR / "generated"

cache = CacheStore(GENERATED_DIR)
prompt_store = PromptStore(ROOT / "server" / "prompts.json")
runtime_config.storage_path = ROOT / "server" / "config.local.json"
runtime_config.load()
page_generator = PageGenerator(cache, runtime_config, GENERATED_DIR)

app = FastAPI(title="乐思百科")
app.mount("/static", StaticFiles(directory=STATIC_DIR), name="static")


@app.middleware("http")
async def prevent_app_shell_cache(request, call_next):
    response = await call_next(request)
    if request.url.path in {"/", "/static/app.js"}:
        response.headers["Cache-Control"] = "no-store"
    return response


class ConfigPayload(BaseModel):
    llmProvider: Literal["deepseek", "openai", "claude", "doubao", "qwen"] = "deepseek"
    llmApiKey: str = ""
    llmBaseUrl: str = ""
    llmModel: str = ""
    openaiApiKey: str = ""
    imageBaseUrl: str = ""
    imageModel: str = ""
    imageResolution: str = ""
    imageQuality: str = ""


class ClickPayload(BaseModel):
    x: float = Field(ge=0, le=1)
    y: float = Field(ge=0, le=1)


class PagePayload(BaseModel):
    query: str | None = Field(default=None, min_length=1, max_length=100)
    tab: str | None = None
    lang: Literal["zh", "en"] | None = "zh"
    parentId: str | None = Field(default=None, pattern=ID_PATTERN)
    parentClick: ClickPayload | None = None

    @model_validator(mode="after")
    def validate_shape(self) -> "PagePayload":
        is_child = self.parentId is not None or self.parentClick is not None
        if is_child:
            if not self.parentId or not self.parentClick:
                raise ValueError("Child page requires parentId and parentClick")
            return self
        if not self.query or not self.tab or not self.lang:
            raise ValueError("Root page requires query, tab and lang")
        return self


class TopicPayload(BaseModel):
    query: str = Field(min_length=1, max_length=100)
    lang: Literal["zh", "en"] = "zh"


class ImageModelPayload(BaseModel):
    imageModel: str


class PromptsPayload(BaseModel):
    prompts: dict[str, str]


@app.get("/")
def index() -> FileResponse:
    return FileResponse(STATIC_DIR / "index.html")


@app.get("/api/config")
def get_config() -> dict[str, dict[str, str | bool]]:
    return {"config": runtime_config.public_view()}


@app.post("/api/config")
def update_config(payload: ConfigPayload) -> dict[str, dict[str, str | bool]]:
    try:
        runtime_config.update(payload.model_dump())
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    return {"config": runtime_config.public_view()}


@app.post("/api/image-model")
def update_image_model(payload: ImageModelPayload) -> dict[str, dict[str, str | bool]]:
    runtime_config.imageModel = payload.imageModel.strip()
    runtime_config.save()
    return {"config": runtime_config.public_view()}


@app.get("/api/prompts")
def get_prompts() -> dict[str, dict[str, str]]:
    return {"prompts": prompt_store.get(), "defaults": DEFAULT_PROMPTS}


@app.put("/api/prompts")
def put_prompts(payload: PromptsPayload) -> dict[str, dict[str, str]]:
    return {"prompts": prompt_store.put(payload.prompts), "defaults": DEFAULT_PROMPTS}


@app.get("/api/history")
def get_history() -> dict[str, list[dict]]:
    return {"history": cache.list_history()}


@app.get("/api/pages")
def list_pages(query: str, lang: Literal["zh", "en"] = "zh") -> dict[str, dict[str, list[dict]]]:
    return {"pagesByTab": cache.list_pages(query, lang)}


@app.post("/api/explain")
async def explain(payload: TopicPayload) -> StreamingResponse:
    """Quick text explanation via SSE stream."""
    import asyncio
    import queue
    import threading
    import time as _time

    prompts = prompt_store.get()
    prompt_template = prompts.get("text_reply", "请回答：{query}")
    user_prompt = prompt_template.format(
        query=payload.query,
        lang_label="中文" if payload.lang == "zh" else "English",
    )

    from .models import LlmClient

    q: queue.Queue = queue.Queue()
    start_ts = _time.time()

    def _run():
        try:
            llm = LlmClient(runtime_config)
            chunk_count = 0
            first_chunk_ts = None
            for chunk in llm.chat_stream(
                "You are a helpful encyclopedia for children.", user_prompt
            ):
                chunk_count += 1
                if first_chunk_ts is None:
                    first_chunk_ts = _time.time()
                    print(f"[stream] 首个token到达 {first_chunk_ts - start_ts:.2f}s: '{chunk}'")
                q.put(chunk)
            end_ts = _time.time()
            print(f"[stream] LLM流完成 总chunks={chunk_count} 耗时={end_ts - start_ts:.2f}s 首token延迟={(first_chunk_ts or end_ts) - start_ts:.2f}s")
        except Exception as exc:
            print(f"[stream] LLM异常: {exc}")
            q.put(exc)
        finally:
            q.put(None)  # sentinel

    threading.Thread(target=_run, daemon=True).start()

    async def _event_stream():
        yield_count = 0
        while True:
            try:
                item = await asyncio.to_thread(q.get, timeout=120)
            except Exception:
                break
            if item is None:
                print(f"[stream] SSE推送完成 总yield={yield_count} 耗时={_time.time() - start_ts:.2f}s")
                yield "event: done\ndata: \n\n"
                break
            if isinstance(item, Exception):
                yield f"event: error\ndata: {item}\n\n"
                yield "event: done\ndata: \n\n"
                break
            yield_count += 1
            if yield_count == 1:
                print(f"[stream] 首次SSE yield {_time.time() - start_ts:.2f}s")
            yield f"data: {item}\n\n"

    return StreamingResponse(
        _event_stream(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


@app.post("/api/topic")
async def get_topic(payload: TopicPayload) -> dict[str, dict]:
    prompts = prompt_store.get()
    try:
        topic = await page_generator.get_topic_info_async(
            payload.query, payload.lang, prompts
        )
    except PermissionError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    except ModelCallError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc
    return {"topic": topic}


@app.post("/api/page")
async def create_page(payload: PagePayload) -> dict[str, dict]:
    prompts = prompt_store.get()
    try:
        if payload.parentId and payload.parentClick:
            page = await page_generator.create_child(
                payload.parentId,
                payload.parentClick.model_dump(),
                prompts,
            )
        else:
            page = await page_generator.create_root(
                payload.query or "",
                payload.tab or "overview",
                payload.lang or "zh",
                prompts,
            )
    except PermissionError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except TimeoutError as exc:
        raise HTTPException(status_code=504, detail="生成超时，请降低质量或稍后重试") from exc
    except ModelCallError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc
    return {"page": page}
