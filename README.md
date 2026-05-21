# 乐思百科 LesiBaike

**Ask anything, see everything.** — AI 驱动的互动百科，输入任何问题，即刻获得图文并茂的深度科普。

An AI-powered interactive encyclopedia for curious minds. Ask any question and get richly illustrated, explorable explanations generated in real-time.

### Home / 首页
![Home](static/screenshots/home.png)

### Text Reply / 文本回复
![Answer](static/screenshots/answer.png)

### Deep Explore / 深度探索
![Explore](static/screenshots/explore.png)

---

## Features / 功能亮点

- **Streaming text answers** — 流式文本回复，打字机效果即时呈现
- **AI-generated illustrations** — 每个主题自动生成精美科普配图，支持多视角（全景、剖面、微观…）
- **Click to zoom in** — 点击图片任意区域，AI 会生成该局部的详细解释图
- **Multi-provider support** — 支持 DeepSeek / OpenAI / Claude / 火山引擎(豆包) / 阿里云(通义千问)
- **Local cache** — 已生成的内容本地缓存，无需重复消耗 API 额度
- **BYOK (Bring Your Own Key)** — 完全使用你自己的 API Key，数据保留在本地
- **Bilingual** — 支持中文 / English 双语切换

## Quick Start / 快速开始

### Prerequisites / 环境要求

- Python 3.11+
- [uv](https://docs.astral.sh/uv/) (Python package manager)
- A modern browser (Chrome, Edge, Safari, Firefox)

### Install & Run / 安装运行

```bash
git clone https://github.com/hanlittlefly1017/lesibaike.git
cd lesibaike
uv sync
uv run uvicorn server.main:app --host 127.0.0.1 --port 8000
```

Open http://127.0.0.1:8000 in your browser.

Windows users can double-click `start_windows.bat` to launch.

### Configuration / 配置

On first launch, click the gear icon (top-right) to configure your API keys:

| Provider | LLM Model | Image Model |
|----------|-----------|-------------|
| DeepSeek | deepseek-chat | — |
| OpenAI | gpt-4.1-mini | gpt-image-1 / gpt-image-2 |
| Claude | claude-3-5-sonnet | — |
| 火山引擎 (Doubao) | doubao-seed-2-0-pro | doubao-seedream-5-0 |
| 阿里云 (Qwen) | qwen-plus | — |

You need **two keys**: one for text (LLM), one for image generation (OpenAI-compatible).

A reference config file is at `server/config.example.json`. Your actual config is saved to `server/config.local.json` (git-ignored, never uploaded).

## How It Works / 工作原理

```
User Input → Streaming Text Reply → Deep Explore (click button)
                                          ↓
                              Topic Analysis (LLM) → Tab Generation
                                          ↓
                              Image Generation (per tab/view)
                                          ↓
                              Click image region → Drill-down image
```

1. **Text answer**: User asks a question → LLM streams a child-friendly explanation
2. **Deep explore**: Generates a topic structure with multiple perspective tabs
3. **Illustration**: Each tab generates a full scientific illustration via image API
4. **Drill-down**: Click any region of the image to zoom in and get a detailed sub-illustration

## Interaction Details / 交互细节

### User flow / 用户流程

1. **输入问题** → 进入文本回复页，LLM 以打字机效果逐字流式输出回答
2. **文本回复完成后** → 显示相关视频推荐，同时后台静默预生成深度探索内容（topic + 首图）
3. **点击"深度探索"按钮** → 打开浮层面板，浮层外区域模糊处理；若后台已预生成完毕则立即展示
4. **浮层内** → 顶部 tab 切换不同视角，右侧边栏显示当前 tab 所有已生成的页面缩略图
5. **点击图片任意区域** → 生成该局部区域的放大详解图，新图出现在右侧历史中

### Key rules / 核心规则

| Rule | Description |
|------|-------------|
| **点击空白返回** | 图片生成过程中，点击浮层外的模糊区域（或浮层内的 loading 蒙层）可立即返回文本页，生成在后台继续，完成后图片出现在右侧历史中 |
| **点击区域缓存** | 点击图片生成子页面时，若点击位置与历史记录距离 ≤ 8%（归一化坐标），直接复用之前的结果，不重复生成 |
| **预生成机制** | 文本回复完毕后自动在后台预生成 topic 信息和首张科普图，用户点击"深度探索"时可即时展示 |
| **本地缓存** | 所有生成的图片和元数据保存在 `static/generated/`，相同问题再次访问直接读取缓存（毫秒级） |
| **引导动效** | "深度探索"按钮带有脉冲光圈 + 手指动画提示，相关视频旁有文案引导，降低用户认知成本 |

### Navigation / 导航

- **返回按钮（←）** — 在深度探索历史中后退
- **前进按钮（→）** — 在深度探索历史中前进
- **重置** — 回到首页
- **品牌 logo** — 点击回到首页

## Project Structure / 项目结构

```
server/           FastAPI backend, LLM/image calls, caching, prompts
  main.py         API endpoints
  models.py       LLM & Image client wrappers
  generator.py    Page generation orchestration
  cache.py        Local file cache logic
  config.py       Runtime configuration
  prompts.py      Default prompt templates
static/           Frontend (vanilla HTML/CSS/JS)
  app.js          Main application logic
  style.css       Styles
  index.html      Entry point
  generated/      Cached generated images (demo data included)
  topics/         Cached topic metadata
  videos/         Demo video thumbnails
tests/            Unit & API tests
```

## Development / 开发

```bash
# Run with hot reload
uv run uvicorn server.main:app --reload --host 127.0.0.1 --port 8000

# Run tests
uv run pytest

# Check JS syntax
node --check static/app.js
```

## Known Limitations / 已知限制

- Image generation can be slow (30-90s per image depending on provider and quality settings)
- Factual accuracy depends on the LLM — always verify important information
- Obscure or highly specialized topics may produce inaccurate illustrations
- Generated content is meant as educational inspiration, not authoritative reference

## Credits / 致谢

- Inspired by [vthinkxie/illustrated-explainer-spec](https://github.com/vthinkxie/illustrated-explainer-spec)
- Prompt engineering insights from @berryxia on X

## License

MIT License — see [LICENSE](LICENSE) for details.
