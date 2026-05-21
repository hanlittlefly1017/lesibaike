import json
from pathlib import Path


DEFAULT_PROMPTS: dict[str, str] = {
    "style_description": """Visual style (must remain consistent across every page):
- Pure white or very light gray-white gradient background with generous whitespace
- Clean, premium, Apple keynote aesthetic — minimal, modern, high-end science poster
- Subject rendered in ultra-HD with strong 3D feel, realistic textures, soft studio lighting
- Textures and materials must be convincing and physically accurate
- Clean modern typography with breathing room
- All text in the image must be in {lang_name}

Strict exclusions:
- No decorative borders, parchment aging, ornate fonts, vintage texture
- No neon, dark themes, UI cards, watermarks, tiny labels
- No cartoon, children's book, or low-end exhibition board style
- No blurry subjects, plastic look, deformed anatomy""",
    "text_reply": """你是"乐思百科"——一本面向 8-14 岁孩子的智能百科全书。

用户问了一个问题，请你用清晰、生动、有吸引力的方式回答。

要求：
- 语言亲切自然，像一位知识渊博的大哥哥/大姐姐在解释
- 150-300字，信息密度高但不枯燥
- 可以用比喻、类比来帮助理解
- 使用{lang_label}回答

问题：{query}""",
    "topic_info": """你是一本面向 8-14 岁孩子的魔法百科全书的编辑。

给定用户的问题，你需要为它设计 3 个不同角度的百科页面。

输出 JSON：
{{
  "title": "问题的简洁主题名（不要带"图鉴"二字）",
  "en_title": "English Title",
  "subtitle": "一句概括（15字内）",
  "summary": "核心回答（20字内）",
  "tabs": [
    {{
      "key": "英文短标识",
      "label": "有趣的中文标签名",
      "emoji": "一个生动的emoji",
      "visual_description": "给图片模型的主视觉描述（100-180字英文），描述一幅精美的科普主插画。要求：1）具体到主体形态、构图、光影、材质、色调 2）可以包含标注线、局部放大、剖面等科学可视化元素 3）必须是一个具体的、可直接绘制的画面",
      "features": [
        {{"title": "要点标题", "desc": "1-2句核心解释"}},
        {{"title": "要点标题", "desc": "1-2句核心解释"}},
        {{"title": "要点标题", "desc": "1-2句核心解释"}},
        {{"title": "要点标题", "desc": "1-2句核心解释"}}
      ]
    }}
  ],
  "caption": "科普说明文字（80-120字），信息密度高、有叙事节奏感"
}}

要求：
- tabs 必须恰好 3 个，从不同角度解读问题
- 每个 tab 的 features 必须恰好 4 个
- visual_description 用英文写（直接给图片模型），必须是具体可绘制的画面
- 3 个 tab 的主视觉和角度应各不相同
- **标签命名风格**：用充满好奇心、像在邀请小朋友探险的口吻，不要用学术术语。
  好例子："它的秘密"、"亲手试试"、"还有更酷的"、"时光机"、"放大镜"、"谁住在这里"
  坏例子："原理总览"、"实验验证"、"拓展应用"（太教科书了）
- 使用{lang_label}回答（visual_description 除外）

问题：{query}
只输出 JSON。""",
    "page_root": """{STYLE_DESCRIPTION}

Generate a single 16:9 premium science poster.
Topic: {title}（{en_title}）

Layout:
- Top-left: large bold title "{title}", gray subtitle "{subtitle}",
  thin line, small gray "{en_title}"
- Center: {visual_description}
  Ultra-HD quality, 50-70% of visual area, white background, realistic shadow.
  Around the subject, 3-4 thin annotation lines pointing from key features to short labels.
- Bottom: four minimal info columns separated by thin gray lines.
  "{f1_title}: {f1_desc}" | "{f2_title}: {f2_desc}" | "{f3_title}: {f3_desc}" | "{f4_title}: {f4_desc}"
- Very bottom center: small gray "{summary}"

Output a single PNG image, 16:9.""",
    "drill_down": """{STYLE_DESCRIPTION}

You are continuing a premium illustrated science encyclopedia book.
The provided image is the previous page. A red circle marks where the reader pointed.

Generate the next page (16:9) that drills deeper into the red circle area.
Choose the most appropriate visualization:

- Diagram element → detailed cross-section, exploded view, or micro-structure
- Text or label → expanded explanation with supporting illustration
- Object or structure → zoomed-in detailed view with annotations
- Process step → next stage or detailed mechanism
- Anything else → use best scientific judgment

Page must have a bold title at top describing what it reveals.
Match the visual style exactly. Do NOT include the red circle.
Output a single PNG image, 16:9.""",
    "caption_drill": """你是科普作者。用户在上一页图片中点击了红圈标记的区域。
上一页所属标签：{tab}
上一页说明：{parent_caption}
请用一段话（60-100字）解释新页面主题的科学意义。
语言克制、有信息密度。使用{lang_label}。""",
}


class PromptStore:
    def __init__(self, path: Path) -> None:
        self.path = path

    def get(self) -> dict[str, str]:
        if not self.path.exists():
            return DEFAULT_PROMPTS.copy()
        with self.path.open("r", encoding="utf-8") as file:
            loaded = json.load(file)
        return DEFAULT_PROMPTS | {key: str(value) for key, value in loaded.items()}

    def put(self, prompts: dict[str, str]) -> dict[str, str]:
        cleaned = DEFAULT_PROMPTS.copy()
        for key in DEFAULT_PROMPTS:
            if key in prompts:
                cleaned[key] = str(prompts[key])
        self.path.parent.mkdir(parents=True, exist_ok=True)
        with self.path.open("w", encoding="utf-8") as file:
            json.dump(cleaned, file, ensure_ascii=False, indent=2)
        return cleaned
