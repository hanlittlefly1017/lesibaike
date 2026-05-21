import base64
import json
import re
from pathlib import Path
from typing import Any
from urllib.request import urlopen

from openai import OpenAI, OpenAIError

from .config import RuntimeConfig


class ModelCallError(RuntimeError):
    pass


def _extract_json(text: str) -> dict[str, Any]:
    stripped = text.strip()
    if stripped.startswith("```"):
        stripped = re.sub(r"^```(?:json)?", "", stripped).strip()
        stripped = re.sub(r"```$", "", stripped).strip()
    match = re.search(r"\{.*\}", stripped, flags=re.S)
    if not match:
        raise ValueError("LLM did not return JSON")
    return json.loads(match.group(0))


def _download_image(url: str) -> bytes:
    with urlopen(url, timeout=120) as resp:
        return resp.read()


def _is_doubao_llm(config: RuntimeConfig) -> bool:
    return config.llmProvider == "doubao"


def _is_doubao_image(config: RuntimeConfig) -> bool:
    return "doubao" in (config.imageModel or "").lower()


def _image_size(config: RuntimeConfig) -> str:
    if _is_doubao_image(config):
        return "2560x1440"
    return "1536x1024"


class LlmClient:
    def __init__(self, config: RuntimeConfig) -> None:
        self.config = config

    def _client(self) -> OpenAI:
        return OpenAI(
            api_key=self.config.llmApiKey,
            base_url=self.config.llmBaseUrl or None,
            timeout=120,
        )

    def json(self, system_prompt: str, user_prompt: str) -> dict[str, Any]:
        kwargs: dict[str, Any] = {
            "model": self.config.llmModel,
            "messages": [
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": user_prompt},
            ],
            "temperature": 0.4,
        }
        if not _is_doubao_llm(self.config):
            kwargs["response_format"] = {"type": "json_object"}
        response = self._client().chat.completions.create(**kwargs)
        return _extract_json(response.choices[0].message.content or "")

    def text(self, prompt: str) -> str:
        response = self._client().chat.completions.create(
            model=self.config.llmModel,
            messages=[{"role": "user", "content": prompt}],
            temperature=0.7,
        )
        return (response.choices[0].message.content or "").strip()

    def chat(self, system_prompt: str, user_prompt: str) -> str:
        response = self._client().chat.completions.create(
            model=self.config.llmModel,
            messages=[
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": user_prompt},
            ],
            temperature=0.7,
        )
        return (response.choices[0].message.content or "").strip()

    def chat_stream(self, system_prompt: str, user_prompt: str):
        """Yields text chunks as they arrive."""
        stream = self._client().chat.completions.create(
            model=self.config.llmModel,
            messages=[
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": user_prompt},
            ],
            temperature=0.7,
            stream=True,
        )
        for chunk in stream:
            delta = chunk.choices[0].delta if chunk.choices else None
            if delta and delta.content:
                yield delta.content


class ImageClient:
    def __init__(self, config: RuntimeConfig) -> None:
        self.config = config
        self.client = OpenAI(
            api_key=config.openaiApiKey,
            base_url=config.imageBaseUrl or None,
            timeout=180,
            default_headers={"api-key": config.openaiApiKey},
        )

    def generate(self, prompt: str) -> bytes:
        try:
            model = self.config.imageModel or "gpt-image-1"
            size = _image_size(self.config)

            if _is_doubao_image(self.config):
                response = self.client.images.generate(
                    model=model,
                    prompt=prompt,
                    size=size,
                    response_format="url",
                )
                url = response.data[0].url
                if not url:
                    raise ModelCallError("Image API returned empty URL")
                return _download_image(url)
            else:
                response = self.client.images.generate(
                    model=model,
                    prompt=prompt,
                    size=size,
                    quality=self.config.imageQuality or "medium",
                )
                b64 = response.data[0].b64_json
                if b64:
                    return base64.b64decode(b64)
                url = response.data[0].url
                if url:
                    return _download_image(url)
                raise ModelCallError("Image API returned no image data")
        except OpenAIError as exc:
            raise ModelCallError(f"Image API request failed: {exc}") from exc

    def edit(self, image_path: Path, prompt: str) -> bytes:
        try:
            model = self.config.imageModel or "gpt-image-1"
            size = _image_size(self.config)

            if _is_doubao_image(self.config):
                image_data = image_path.read_bytes()
                b64 = base64.b64encode(image_data).decode("ascii")
                data_uri = f"data:image/png;base64,{b64}"
                response = self.client.images.generate(
                    model=model,
                    prompt=prompt,
                    size=size,
                    response_format="url",
                    extra_body={"image": data_uri},
                )
                url = response.data[0].url
                if not url:
                    raise ModelCallError("Image API returned empty URL")
                return _download_image(url)
            else:
                with image_path.open("rb") as image:
                    response = self.client.images.edit(
                        model=model,
                        image=image,
                        prompt=prompt,
                        size=size,
                    )
                b64 = response.data[0].b64_json
                if b64:
                    return base64.b64decode(b64)
                url = response.data[0].url
                if url:
                    return _download_image(url)
                raise ModelCallError("Image API returned no image data")
        except OpenAIError as exc:
            raise ModelCallError(f"Image API request failed: {exc}") from exc
