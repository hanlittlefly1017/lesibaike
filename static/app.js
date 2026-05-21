const providerDefaults = {
  deepseek: { baseUrl: "https://api.deepseek.com/v1", model: "deepseek-chat" },
  openai: { baseUrl: "https://api.openai.com/v1", model: "gpt-4.1-mini" },
  claude: { baseUrl: "", model: "claude-3-5-sonnet-latest" },
  doubao: { baseUrl: "https://ark.cn-beijing.volces.com/api/v3", model: "doubao-seed-2-0-pro-260215" },
  qwen: { baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1", model: "qwen-plus" },
};
const imageDefaults = {
  baseUrl: "",
  model: "gpt-image-1",
  resolution: "2k",
  quality: "medium",
};

const videoLibrary = [
  {
    id: "ancient_fern_valley",
    title: "远古蕨类山谷：探秘地球的隐秘过去",
    channel: "自然探索频道",
    views: "12.4万",
    thumb: "/static/videos/ancient_fern_valley.png",
  },
  {
    id: "bamboo_forest_wonders",
    title: "竹林奇境：走进绿色迷宫的秘密",
    channel: "自然发现",
    views: "8.7万",
    thumb: "/static/videos/bamboo_forest_wonders.png",
  },
  {
    id: "chlorophyll_energy",
    title: "叶绿素的能量：植物如何捕获阳光",
    channel: "自然探索频道",
    views: "15.2万",
    thumb: "/static/videos/chlorophyll_energy.png",
  },
  {
    id: "hidden_forest_paths",
    title: "森林里的隐秘小径",
    channel: "探险家日志",
    views: "6.3万",
    thumb: "/static/videos/hidden_forest_paths.png",
  },
  {
    id: "microscopic_nature",
    title: "微观自然：青少年的自然发现之旅",
    channel: "自然发现",
    views: "21.0万",
    thumb: "/static/videos/microscopic_nature.png",
  },
  {
    id: "rainforest_secret",
    title: "雨林的秘密：热带丛林深处的生命",
    channel: "小思科普",
    views: "9.8万",
    thumb: "/static/videos/rainforest_secret.png",
  },
  {
    id: "tree_frog_life",
    title: "树蛙的一生：从卵到雨林歌手",
    channel: "动物世界",
    views: "18.5万",
    thumb: "/static/videos/tree_frog_life.png",
  },
  {
    id: "underwater_kelp_forest",
    title: "海底巨藻森林：一场水下探险",
    channel: "自然探索频道",
    views: "11.1万",
    thumb: "/static/videos/underwater_kelp_forest.png",
  },
];

const state = {
  query: "",
  lang: "zh",
  currentView: "home", // "home" | "answer" | "explore"
  tabs: [],
  activeTab: "",
  topicInfo: null,
  loading: false,
  drillLoading: false,
  captionToken: 0,
  config: null,
  prompts: {},
  defaults: {},
  selectedPrompt: "style_description",
  pagesByTab: {},
  prefetchedDrill: null, // { parentId, page }
  prefetchPromise: null,
  _activeDrillGen: null, // { genPromise, previousIndex, tabState, placeholder }
};

const $ = (id) => document.getElementById(id);

async function requestJson(url, options = {}) {
  const response = await fetch(url, {
    headers: { "Content-Type": "application/json", ...(options.headers || {}) },
    ...options,
  });
  const text = await response.text();
  let data = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { detail: text || response.statusText || "请求失败" };
  }
  if (!response.ok) {
    throw new Error(data.detail || `HTTP ${response.status}`);
  }
  return data;
}

function currentTabState() {
  return state.pagesByTab[state.activeTab] || { pages: [], currentIndex: -1 };
}

function currentPage() {
  const tabState = currentTabState();
  return tabState.pages[tabState.currentIndex] || null;
}

function configured() {
  return Boolean(state.config?.hasLlmApiKey && state.config?.hasOpenaiApiKey);
}

function setLoading(value) {
  state.loading = value;
  $("posterFrame").classList.toggle("is-loading", value);
  if (value && !state.drillLoading) {
    showMagic("好问题呀，让我想想怎么讲给你…");
  } else if (!value && !state.drillLoading) {
    hideMagic();
  }
  document.querySelectorAll("button, input, select, textarea").forEach((element) => {
    if (element.closest("#settingsModal")) return;
    if (element.id === "settingsButton" || element.id === "languageSelect" || element.id === "imageModelSelect") return;
    if (element.id === "exploreBackBtn") return; // Always allow closing overlay
    element.disabled = value;
  });
}

function showMagic(text) {
  const magic = $("magicTransition");
  $("magicText").textContent = text;
  magic.classList.remove("hidden");
  magic.classList.add("magic-hold");
  magic.style.animation = "none";
  magic.offsetHeight;
  magic.style.animation = "";
  magic.querySelectorAll(".magic-portal, .magic-text").forEach((el) => {
    el.style.animation = "none";
    el.offsetHeight;
    el.style.animation = "";
  });
  // Add dismiss hint
  if (!magic.querySelector(".magic-dismiss-hint")) {
    const hint = document.createElement("div");
    hint.className = "magic-dismiss-hint";
    hint.textContent = "点击空白区域返回";
    magic.appendChild(hint);
  }
}

function hideMagic() {
  const magic = $("magicTransition");
  magic.classList.add("hidden");
  magic.classList.remove("magic-hold");
  const hint = magic.querySelector(".magic-dismiss-hint");
  if (hint) hint.remove();
}

function showHomeError(message) {
  $("homeError").textContent = message || "";
}

function showExploreError(message) {
  $("exploreError").textContent = message || "";
}

function renderShell() {
  const view = state.currentView; // "home" | "answer" | "explore"
  $("homeView").classList.toggle("hidden", view !== "home");
  $("answerView").classList.toggle("hidden", view !== "answer");
  $("exploreOverlay").classList.toggle("hidden", view !== "explore");
  $("backButton").classList.toggle("hidden", true);
  $("forwardButton").classList.toggle("hidden", true);
  $("resetButton").classList.toggle("hidden", view === "home");
  $("languageSelect").value = state.lang;
  if (view === "explore") {
    $("explorePanelTitle").textContent = state.topicInfo?.title || state.query;
    renderTabs();
    renderPage();
  }
}

function renderTabs() {
  const container = $("tabs");
  container.innerHTML = "";
  state.tabs.forEach((tab) => {
    const button = document.createElement("button");
    button.type = "button";
    button.dataset.tab = tab.key;
    button.textContent = `${tab.emoji || ""} ${tab.label}`.trim();
    button.classList.toggle("active", tab.key === state.activeTab);
    container.appendChild(button);
  });
}

function renderPage() {
  const page = currentPage();
  const tabState = currentTabState();
  const frame = $("posterFrame");
  const image = $("posterImage");
  const isReady = page && !page._pending;
  frame.classList.toggle("has-image", Boolean(isReady));
  image.src = isReady ? `${page.imageUrl}?v=${page.id}` : "";
  $("backButton").disabled = state.loading || tabState.currentIndex <= 0;
  $("forwardButton").disabled = state.loading || tabState.currentIndex >= tabState.pages.length - 1;
  $("factualWarning").textContent = page?.factualWarning || "";
  renderCaption(isReady ? (page.caption || "") : "");
  renderThumbnails();
  // Show drill hint when image is ready
  const drillHint = $("drillHint");
  if (drillHint) drillHint.classList.toggle("hidden", !isReady || state.loading || state.drillLoading);
}

function renderCaption(text) {
  state.captionToken += 1;
  const token = state.captionToken;
  const caption = $("caption");
  caption.textContent = "";
  if (!text) return;
  let index = 0;
  const tick = () => {
    if (token !== state.captionToken) return;
    caption.textContent = text.slice(0, index);
    index += 1;
    if (index <= text.length) window.setTimeout(tick, 14);
  };
  tick();
}

function renderThumbnails() {
  const strip = $("thumbnailStrip");
  const tabState = currentTabState();
  strip.innerHTML = "";
  tabState.pages.forEach((page, index) => {
    const button = document.createElement("button");
    button.type = "button";
    if (page._pending) {
      button.className = `thumbnail pending${index === tabState.currentIndex ? " active" : ""}`;
    } else {
      button.className = `thumbnail${index === tabState.currentIndex ? " active" : ""}`;
      button.innerHTML = `<img alt="第 ${index + 1} 页" src="${page.imageUrl}?v=${page.id}" />`;
    }
    button.addEventListener("click", () => {
      if (page._pending) {
        tabState.currentIndex = index;
        state.drillLoading = true;
        showMagic("让我们凑近看看…");
        renderThumbnails();
        return;
      }
      if (state.loading) return;
      tabState.currentIndex = index;
      showExploreError("");
      renderPage();
    });
    strip.appendChild(button);
  });
}

function prefetchDrill(parentId) {
  const click = { x: 0.5, y: 0.5 };
  state.prefetchPromise = requestJson("/api/page", {
    method: "POST",
    body: JSON.stringify({ parentId, parentClick: click }),
  })
    .then(({ page }) => { state.prefetchedDrill = { parentId, page }; })
    .catch(() => { state.prefetchedDrill = null; })
    .finally(() => { state.prefetchPromise = null; });
}

async function ensureRoot(tab) {
  const tabState = state.pagesByTab[tab];
  if (tabState && tabState.pages.length) {
    renderPage();
    const page = tabState.pages[tabState.currentIndex];
    if (page && !state.prefetchedDrill && !state.prefetchPromise) {
      prefetchDrill(page.id);
    }
    return;
  }
  await generatePage({ query: state.query, tab, lang: state.lang }, (page) => {
    state.pagesByTab[tab] = { pages: [page], currentIndex: 0 };
    // Pre-generate a drill-down immediately
    prefetchDrill(page.id);
  });
}

async function generatePage(payload, onPage) {
  if (!configured()) {
    openSettings("api");
    showHomeError("请先配置 LLM API Key 和 OpenAI API Key。");
    return;
  }
  setLoading(true);
  showHomeError("");
  showExploreError("");
  try {
    const { page } = await requestJson("/api/page", {
      method: "POST",
      body: JSON.stringify(payload),
    });
    onPage(page);
    if (state.currentView === "explore") {
      showExploreError("");
      renderShell();
    }
  } catch (error) {
    if (state.currentView === "explore") {
      const message = error.message || "生成失败";
      showExploreError(message);
      if (message.includes("configured")) openSettings("api");
    }
  } finally {
    if (state.currentView === "explore") {
      setLoading(false);
      renderPage();
    } else {
      // Reset loading state without rendering explore view
      state.loading = false;
      $("posterFrame").classList.remove("is-loading");
    }
  }
}

function addPageToTab(tabState, page) {
  const existingIndex = tabState.pages.findIndex((item) => item.id === page.id);
  if (existingIndex >= 0) {
    tabState.pages[existingIndex] = page;
    tabState.currentIndex = existingIndex;
    return;
  }
  const placeholderIndex = tabState.pages.findIndex((item) => item._pending && item._parentId === page.parentId);
  if (placeholderIndex >= 0) {
    tabState.pages[placeholderIndex] = page;
    tabState.currentIndex = placeholderIndex;
    return;
  }
  tabState.pages.push(page);
  tabState.currentIndex = tabState.pages.length - 1;
}

async function restoreCachedPages(query, lang) {
  const params = new URLSearchParams({ query, lang });
  const { pagesByTab } = await requestJson(`/api/pages?${params.toString()}`);
  let restored = false;
  Object.keys(pagesByTab || {}).forEach((tab) => {
    const cachedPages = pagesByTab[tab] || [];
    if (!cachedPages.length) return;
    const existing = state.pagesByTab[tab];
    if (existing && existing.pages.length) {
      // Merge: add cached pages that aren't already in the list
      const existingIds = new Set(existing.pages.map((p) => p.id));
      for (const page of cachedPages) {
        if (!existingIds.has(page.id)) {
          existing.pages.push(page);
        }
      }
    } else {
      state.pagesByTab[tab] = { pages: cachedPages, currentIndex: 0 };
    }
    restored = true;
  });
  return restored;
}

async function startExplore(query) {
  const trimmed = query.trim();
  if (!trimmed) {
    showHomeError("请输入一个问题。");
    return;
  }
  if (!configured()) {
    showHomeError("请先配置 API Key。");
    openSettings("api");
    return;
  }
  showHomeError("");
  state.query = trimmed;
  state.currentView = "answer";
  state.tabs = [];
  state.activeTab = "";
  state.topicInfo = null;
  state.pagesByTab = {};

  // Show answer view immediately
  $("answerQuery").textContent = trimmed;
  $("answerText").textContent = "正在思考...";
  $("answerVideos").classList.add("hidden");
  renderShell();

  // Get text explanation (streaming with typewriter effect)
  const t0 = performance.now();
  console.log("[stream] 开始请求 /api/explain", new Date().toLocaleTimeString());
  try {
    const response = await fetch("/api/explain", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ query: trimmed, lang: state.lang }),
    });
    console.log("[stream] 收到响应头", `${((performance.now() - t0) / 1000).toFixed(2)}s`, "status:", response.status);
    if (!response.ok) {
      const err = await response.json().catch(() => ({}));
      throw new Error(err.detail || "请求失败");
    }
    $("answerText").textContent = "";
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let streamDone = false;
    let chunkCount = 0;
    let firstChunkTime = null;
    // Typewriter queue: accumulate text, render char by char
    let typeQueue = "";
    let typePos = 0;
    let typeTimer = null;
    const TYPE_SPEED = 25; // ms per character
    function typeFlush() {
      if (typeTimer) return;
      typeTimer = setInterval(() => {
        if (typePos < typeQueue.length) {
          const batchEnd = Math.min(typePos + 2, typeQueue.length);
          $("answerText").textContent = typeQueue.slice(0, batchEnd);
          typePos = batchEnd;
        } else {
          clearInterval(typeTimer);
          typeTimer = null;
        }
      }, TYPE_SPEED);
    }
    while (!streamDone) {
      const { done, value } = await reader.read();
      if (done) {
        console.log("[stream] reader done", `${((performance.now() - t0) / 1000).toFixed(2)}s`);
        break;
      }
      const rawText = decoder.decode(value, { stream: true });
      chunkCount++;
      if (!firstChunkTime) {
        firstChunkTime = performance.now();
        console.log("[stream] 首个数据块到达", `${((firstChunkTime - t0) / 1000).toFixed(2)}s`, "长度:", rawText.length);
      }
      if (chunkCount <= 5 || chunkCount % 20 === 0) {
        console.log(`[stream] chunk #${chunkCount}`, `${((performance.now() - t0) / 1000).toFixed(2)}s`, "长度:", rawText.length, "内容前30字:", rawText.slice(0, 30));
      }
      buffer += rawText;
      const lines = buffer.split("\n");
      buffer = lines.pop() || "";
      for (const line of lines) {
        if (line.startsWith("data: ")) {
          typeQueue += line.slice(6);
          typeFlush();
        } else if (line.startsWith("event: done")) {
          console.log("[stream] 收到 event:done", `${((performance.now() - t0) / 1000).toFixed(2)}s`, "总chunks:", chunkCount, "总字数:", typeQueue.length);
          streamDone = true;
          break;
        }
      }
    }
    // Wait for typewriter to finish rendering remaining chars
    await new Promise((resolve) => {
      const check = setInterval(() => {
        if (typePos >= typeQueue.length) {
          clearInterval(check);
          if (typeTimer) { clearInterval(typeTimer); typeTimer = null; }
          resolve();
        }
      }, 50);
    });
    $("answerText").textContent = typeQueue;
    console.log("[stream] 渲染完成", `${((performance.now() - t0) / 1000).toFixed(2)}s`);
  } catch (error) {
    console.error("[stream] 错误:", error, `${((performance.now() - t0) / 1000).toFixed(2)}s`);
    if (!$("answerText").textContent) {
      $("answerText").textContent = error.message || "回答失败，请稍后重试。";
    }
  }

  // Show related videos
  renderAnswerVideos();

  // Pre-generate deep explore content in background
  preGenerateExplore();
}

function closeExploreOverlay() {
  // Always allow closing — generation continues in background
  state.currentView = "answer";
  // Reset loading/drill state for the explore view without canceling generation
  if (state.loading || state.drillLoading) {
    state.loading = false;
    state.drillLoading = false;
    hideMagic();
    $("posterFrame").classList.remove("is-loading");
    // Re-enable UI elements
    document.querySelectorAll("button, input, select, textarea").forEach((el) => {
      if (el.closest("#settingsModal")) return;
      el.disabled = false;
    });
  }
  renderShell();
}

async function enterDeepExplore() {
  state.currentView = "explore";
  renderShell();

  // If we already have pre-generated topic & pages, show them immediately
  // but still restore cached pages in background to show full history
  if (state.topicInfo && state.tabs.length) {
    renderShell();
    if (state.activeTab) {
      const tabState = state.pagesByTab[state.activeTab];
      if (tabState && tabState.pages.length) {
        renderPage();
        // Still restore all cached pages from server to fill sidebar
        restoreCachedPages(state.query, state.lang).then(() => {
          if (state.currentView === "explore") {
            renderShell();
            renderPage();
          }
        }).catch(() => {});
        return;
      }
    }
  }

  // Step 1: Get topic info (dynamic tabs)
  setLoading(true);
  showExploreError("");
  try {
    const { topic } = await requestJson("/api/topic", {
      method: "POST",
      body: JSON.stringify({ query: state.query, lang: state.lang }),
    });
    if (state.currentView !== "explore") return; // User navigated away
    state.topicInfo = topic;
    state.tabs = (topic.tabs || []).map((t) => ({
      key: t.key,
      label: t.label,
      emoji: t.emoji || "",
    }));
    if (state.tabs.length) {
      state.activeTab = state.tabs[0].key;
      state.tabs.forEach((t) => {
        if (!state.pagesByTab[t.key]) {
          state.pagesByTab[t.key] = { pages: [], currentIndex: -1 };
        }
      });
    }
    renderShell();
  } catch (error) {
    if (state.currentView !== "explore") return;
    const message = error.message || "获取主题信息失败";
    showExploreError(message);
    if (message.includes("configured")) openSettings("api");
    setLoading(false);
    return;
  }
  setLoading(false);
  if (state.currentView !== "explore") return; // User navigated away

  // Step 2: Restore cached pages
  try {
    await restoreCachedPages(state.query, state.lang);
    if (state.currentView === "explore") renderShell();
  } catch (error) {
    if (state.currentView === "explore") showExploreError(error.message || "缓存读取失败");
  }

  // Step 3: Generate first tab if needed
  if (state.activeTab && state.currentView === "explore") {
    await ensureRoot(state.activeTab);
  }
}

// Pre-generate topic + first page in background after answer text finishes streaming
async function preGenerateExplore() {
  if (!configured() || !state.query) return;
  try {
    const { topic } = await requestJson("/api/topic", {
      method: "POST",
      body: JSON.stringify({ query: state.query, lang: state.lang }),
    });
    state.topicInfo = topic;
    state.tabs = (topic.tabs || []).map((t) => ({ key: t.key, label: t.label, emoji: t.emoji || "" }));
    if (state.tabs.length) {
      state.activeTab = state.tabs[0].key;
      state.tabs.forEach((t) => {
        if (!state.pagesByTab[t.key]) state.pagesByTab[t.key] = { pages: [], currentIndex: -1 };
      });
      // Pre-generate the first page
      const { page } = await requestJson("/api/page", {
        method: "POST",
        body: JSON.stringify({ query: state.query, tab: state.activeTab, lang: state.lang }),
      });
      state.pagesByTab[state.activeTab] = { pages: [page], currentIndex: 0 };
      prefetchDrill(page.id);
    }
  } catch { /* silent - this is a background pre-generation */ }
}

function renderAnswerVideos() {
  const container = $("answerVideoList");
  const section = $("answerVideos");
  container.innerHTML = "";
  // Pick 2-3 random videos
  let seed = 0;
  for (let i = 0; i < state.query.length; i++) {
    seed = ((seed << 5) - seed + state.query.charCodeAt(i)) | 0;
  }
  const rng = () => {
    seed = (seed * 16807 + 0) % 2147483647;
    return (seed & 0x7fffffff) / 0x7fffffff;
  };
  const count = 2 + Math.floor(rng() * 2);
  const shuffled = [...videoLibrary].sort(() => rng() - 0.5);
  shuffled.slice(0, count).forEach((video) => {
    const card = document.createElement("button");
    card.type = "button";
    card.className = "answer-video-card";
    card.innerHTML = `<img class="answer-video-thumb" src="${video.thumb}" alt="" /><div class="answer-video-info"><strong>${video.title}</strong><span>${video.channel}</span></div>`;
    container.appendChild(card);
  });
  section.classList.remove("hidden");
}

function switchTab(tab) {
  if (state.loading || state.activeTab === tab) return;
  state.activeTab = tab;
  renderShell();
  ensureRoot(tab);
}

function openSettings(tabName = "api") {
  $("settingsModal").classList.remove("hidden");
  switchSettingsTab(tabName);
}

function closeSettings() {
  $("settingsModal").classList.add("hidden");
}

function switchSettingsTab(tabName) {
  document.querySelectorAll("[data-settings-tab]").forEach((button) => {
    button.classList.toggle("active", button.dataset.settingsTab === tabName);
  });
  $("apiSettings").classList.toggle("hidden", tabName !== "api");
  $("promptSettings").classList.toggle("hidden", tabName !== "prompts");
}

function renderPromptList() {
  const list = $("promptList");
  list.innerHTML = "";
  Object.keys(state.prompts).forEach((key) => {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = key;
    button.classList.toggle("active", key === state.selectedPrompt);
    button.addEventListener("click", () => {
      persistPromptDraft();
      state.selectedPrompt = key;
      $("promptText").value = state.prompts[key] || "";
      renderPromptList();
    });
    list.appendChild(button);
  });
  $("promptText").value = state.prompts[state.selectedPrompt] || "";
}

function persistPromptDraft() {
  if (!state.selectedPrompt) return;
  state.prompts[state.selectedPrompt] = $("promptText").value;
}

async function loadHistory() {
  try {
    const { history } = await requestJson("/api/history");
    const section = $("historySection");
    const grid = $("historyGrid");
    if (!history || !history.length) {
      section.classList.add("hidden");
      return;
    }
    section.classList.remove("hidden");
    grid.innerHTML = "";
    history.slice(0, 6).forEach((entry) => {
      const card = document.createElement("button");
      card.type = "button";
      card.className = "history-card";
      const thumb = entry.thumbnail
        ? `<img class="history-card-thumb" src="${entry.thumbnail}" alt="" />`
        : `<div class="history-card-thumb history-card-thumb--empty"></div>`;
      card.innerHTML = `${thumb}<div class="history-card-info"><strong>${entry.cn_name || entry.query}</strong><span>${entry.en_name || ""}</span><span class="history-card-sub">${entry.subtitle || ""}</span></div>`;
      card.addEventListener("click", () => {
        $("queryInput").value = entry.query;
        state.lang = entry.lang;
        $("languageSelect").value = entry.lang;
        startExplore(entry.query);
      });
      grid.appendChild(card);
    });
  } catch {
    /* ignore history load errors */
  }
}

async function loadInitialData() {
  const [{ config }, promptResponse] = await Promise.all([
    requestJson("/api/config"),
    requestJson("/api/prompts"),
  ]);
  state.config = config;
  state.prompts = promptResponse.prompts;
  state.defaults = promptResponse.defaults;
  hydrateConfigForm(config);
  renderPromptList();
  await loadHistory();
}

function hydrateConfigForm(config) {
  $("llmProvider").value = config.llmProvider || "deepseek";
  $("llmBaseUrl").value = config.llmBaseUrl || providerDefaults[$("llmProvider").value].baseUrl;
  $("llmModel").value = config.llmModel || providerDefaults[$("llmProvider").value].model;
  $("imageBaseUrl").value = config.imageBaseUrl || imageDefaults.baseUrl;
  $("imageModel").value = config.imageModel || imageDefaults.model;
  $("imageResolution").value = config.imageResolution || imageDefaults.resolution;
  $("imageQuality").value = config.imageQuality || imageDefaults.quality;
  $("configStatus").textContent = config.hasLlmApiKey || config.hasOpenaiApiKey ? "已保存到服务端内存" : "";
  const modelSelect = $("imageModelSelect");
  if (config.imageModel && modelSelect) {
    modelSelect.value = config.imageModel;
  }
}

function bindEvents() {
  $("brandButton").addEventListener("click", () => {
    if (!state.loading) {
      state.query = "";
      state.currentView = "home";
      state.tabs = [];
      state.activeTab = "";
      state.topicInfo = null;
      state.pagesByTab = {};
      renderShell();
      loadHistory();
    }
  });
  $("settingsButton").addEventListener("click", () => openSettings("api"));
  $("closeSettingsButton").addEventListener("click", closeSettings);
  $("settingsModal").addEventListener("click", (event) => {
    if (event.target === $("settingsModal")) closeSettings();
  });
  document.querySelectorAll("[data-settings-tab]").forEach((button) => {
    button.addEventListener("click", () => switchSettingsTab(button.dataset.settingsTab));
  });
  $("llmProvider").addEventListener("change", () => {
    const provider = $("llmProvider").value;
    const defaults = providerDefaults[provider];
    $("llmBaseUrl").value = defaults.baseUrl;
    $("llmModel").value = defaults.model;
    if (provider === "doubao") {
      $("imageBaseUrl").value = defaults.baseUrl;
      $("imageModel").value = "doubao-seedream-5-0-260128";
    }
  });
  $("apiSettings").addEventListener("submit", async (event) => {
    event.preventDefault();
    $("configStatus").textContent = "保存中…";
    const payload = {
      llmProvider: $("llmProvider").value,
      llmApiKey: $("llmApiKey").value,
      llmBaseUrl: $("llmBaseUrl").value,
      llmModel: $("llmModel").value,
      openaiApiKey: $("openaiApiKey").value,
      imageBaseUrl: $("imageBaseUrl").value,
      imageModel: $("imageModel").value,
      imageResolution: $("imageResolution").value,
      imageQuality: $("imageQuality").value,
    };
    try {
      const { config } = await requestJson("/api/config", {
        method: "POST",
        body: JSON.stringify(payload),
      });
      state.config = config;
      $("llmApiKey").value = "";
      $("openaiApiKey").value = "";
      hydrateConfigForm(config);
      $("configStatus").textContent = "已保存";
      showHomeError("");
    } catch (error) {
      $("configStatus").textContent = error.message || "保存失败";
    }
  });
  $("searchForm").addEventListener("submit", (event) => {
    event.preventDefault();
    startExplore($("queryInput").value || $("queryInput").placeholder);
  });
  $("examples").addEventListener("click", (event) => {
    const card = event.target.closest("[data-query]");
    if (!card) return;
    $("queryInput").value = card.dataset.query;
    startExplore(card.dataset.query);
  });
  $("deepExploreBtn").addEventListener("click", () => {
    enterDeepExplore();
  });
  $("exploreBackBtn").addEventListener("click", () => {
    closeExploreOverlay();
  });
  $("exploreBackdrop").addEventListener("click", () => {
    closeExploreOverlay();
  });
  $("imageModelSelect").addEventListener("change", async () => {
    const newModel = $("imageModelSelect").value;
    try {
      const { config } = await requestJson("/api/image-model", {
        method: "POST",
        body: JSON.stringify({ imageModel: newModel }),
      });
      state.config = config;
    } catch (error) {
      showExploreError(error.message || "切换模型失败");
    }
  });
  $("languageSelect").addEventListener("change", () => {
    state.lang = $("languageSelect").value;
  });
  $("tabs").addEventListener("click", (event) => {
    const button = event.target.closest("button[data-tab]");
    if (button) switchTab(button.dataset.tab);
  });
  $("posterImage").addEventListener("click", async (event) => {
    const page = currentPage();
    if (!page || state.loading) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const x = (event.clientX - rect.left) / rect.width;
    const y = (event.clientY - rect.top) / rect.height;

    // Ripple at click point
    const ripple = $("ripple");
    ripple.style.left = `${event.clientX - rect.left}px`;
    ripple.style.top = `${event.clientY - rect.top}px`;
    ripple.classList.remove("hidden");
    window.setTimeout(() => ripple.classList.add("hidden"), 720);

    // Magic book transition
    state.drillLoading = true;
    showMagic("让我们凑近看看…");
    const drillHint = $("drillHint");
    if (drillHint) drillHint.classList.add("hidden");

    const tabState = currentTabState();
    const previousIndex = tabState.currentIndex;

    // Check prefetched drill
    if (state.prefetchedDrill && state.prefetchedDrill.parentId === page.id) {
      const prefetched = state.prefetchedDrill;
      state.prefetchedDrill = null;
      addPageToTab(tabState, prefetched.page);
      state.drillLoading = false;
      hideMagic();
      renderShell();
      prefetchDrill(prefetched.page.id);
      return;
    }
    if (state.prefetchPromise) {
      await state.prefetchPromise;
      if (state.prefetchedDrill && state.prefetchedDrill.parentId === page.id) {
        const prefetched = state.prefetchedDrill;
        state.prefetchedDrill = null;
        addPageToTab(tabState, prefetched.page);
        state.drillLoading = false;
        hideMagic();
        renderShell();
        prefetchDrill(prefetched.page.id);
        return;
      }
    }

    // Add pending placeholder
    const placeholder = { id: `pending_${Date.now()}`, imageUrl: "", caption: "", _pending: true, _parentId: page.id };
    tabState.pages.push(placeholder);
    tabState.currentIndex = tabState.pages.length - 1;
    renderThumbnails();

    // Generate in background
    const payload = { parentId: page.id, parentClick: { x, y } };
    const genPromise = requestJson("/api/page", {
      method: "POST",
      body: JSON.stringify(payload),
    }).then(({ page: newPage }) => {
      addPageToTab(tabState, newPage);
      prefetchDrill(newPage.id);
      if (currentPage() === newPage || (currentPage() && currentPage()._pending && currentPage()._parentId === page.id)) {
        state.drillLoading = false;
        hideMagic();
        setLoading(false);
        renderPage();
      }
      renderThumbnails();
    }).catch((error) => {
      const idx = tabState.pages.indexOf(placeholder);
      if (idx >= 0) tabState.pages.splice(idx, 1);
      if (tabState.currentIndex >= tabState.pages.length) tabState.currentIndex = Math.max(0, tabState.pages.length - 1);
      showExploreError(error.message || "生成失败");
      state.drillLoading = false;
      hideMagic();
      renderPage();
      renderThumbnails();
    });

    state._activeDrillGen = { genPromise, previousIndex, tabState, placeholder };
  });

  // Click magic transition overlay to dismiss and go back (generation continues)
  $("magicTransition").addEventListener("click", () => {
    if (!state.drillLoading) return;
    const gen = state._activeDrillGen;
    if (!gen) return;
    state.drillLoading = false;
    hideMagic();
    setLoading(false);
    gen.tabState.currentIndex = gen.previousIndex;
    renderPage();
  });
  $("backButton").addEventListener("click", () => {
    const tabState = currentTabState();
    if (tabState.currentIndex > 0) {
      tabState.currentIndex -= 1;
      renderPage();
    }
  });
  $("forwardButton").addEventListener("click", () => {
    const tabState = currentTabState();
    if (tabState.currentIndex < tabState.pages.length - 1) {
      tabState.currentIndex += 1;
      renderPage();
    }
  });
  $("resetButton").addEventListener("click", () => {
    if (state.loading) return;
    state.query = "";
    state.currentView = "home";
    state.tabs = [];
    state.activeTab = "";
    state.topicInfo = null;
    state.pagesByTab = {};
    showExploreError("");
    renderShell();
    loadHistory();
  });
  $("restorePromptButton").addEventListener("click", () => {
    state.prompts[state.selectedPrompt] = state.defaults[state.selectedPrompt] || "";
    $("promptText").value = state.prompts[state.selectedPrompt];
    $("promptStatus").textContent = "已恢复当前模板默认值，保存后生效";
  });
  $("savePromptButton").addEventListener("click", async () => {
    persistPromptDraft();
    $("promptStatus").textContent = "保存中…";
    try {
      const response = await requestJson("/api/prompts", {
        method: "PUT",
        body: JSON.stringify({ prompts: state.prompts }),
      });
      state.prompts = response.prompts;
      state.defaults = response.defaults;
      $("promptStatus").textContent = "已保存";
      renderPromptList();
    } catch (error) {
      $("promptStatus").textContent = error.message || "保存失败";
    }
  });
}

bindEvents();
loadInitialData()
  .catch((error) => {
    showHomeError(error.message || "初始化失败");
  })
  .finally(renderShell);
