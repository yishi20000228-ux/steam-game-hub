(() => {
  const $ = (id) => document.getElementById(id);
  const form = $("search-form"), input = $("search-input"), typeSelect = $("type-select"), steamStoreLink = $("steam-store-link");
  const grid = $("game-grid"), resultCount = $("result-count"), resultsTitle = $("results-title");
  const resultDescription = $("results-description"), tagsBox = $("tag-row"), pagination = $("pagination");
  const apiStatus = $("api-status");
  const playDialog = $("play-dialog"), playFrame = $("play-frame");
  const popularTags = ["动作", "RPG", "射击", "冒险", "模拟", "经营", "休闲", "怀旧", "在线小游戏", "开放世界"];
  let page = 1, total = 0, activeTag = new URLSearchParams(location.search).get("tag") || "", debounceTimer = null, sourceCatalog = [], activeSearchController = null, searchRequestId = 0;

  function escapeHtml(value) {
    return String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }
  function renderTags() {
    tagsBox.innerHTML = popularTags.map((tag) => `<button class="tag-chip${activeTag === tag ? " active" : ""}" type="button" data-tag="${escapeHtml(tag)}">${escapeHtml(tag)}</button>`).join("");
    tagsBox.querySelectorAll("[data-tag]").forEach((button) => button.addEventListener("click", () => {
      activeTag = activeTag === button.dataset.tag ? "" : button.dataset.tag;
      page = 1; renderTags(); loadResults();
    }));
  }
  function typeLabel(type) { return type === "online" ? "在线游玩" : type === "mobile" ? "手机游戏" : type === "retro" ? "怀旧游戏" : "PC 游戏"; }
  function generatedCover(game, variant = "card") {
    const seedText = String(game.slug || game.title || "game");
    let seed = 0;
    for (let i = 0; i < seedText.length; i++) seed = (seed * 31 + seedText.charCodeAt(i)) >>> 0;
    const palette = seed % 6;
    const category = String(game.category || "游戏");
    const glyph = /赛车|竞速|驾驶|汽车/.test(category) ? "🏁" : /射击|动作|格斗/.test(category) ? "⚔️" : /益智|解谜|棋牌/.test(category) ? "🧩" : /体育|运动/.test(category) ? "🏆" : /怀旧|街机|模拟器/.test(category) || game.game_type === "retro" ? "🕹️" : "🎮";
    const kind = typeLabel(game.game_type);
    const className = variant === "detail" ? "detail-poster-fallback" : "cover-fallback";
    return `<div class="${className} generated-cover generated-cover-p${palette}" role="img" aria-label="${escapeHtml(game.title)} 自动生成封面">
      <span class="generated-cover-brand">SGH <i>／</i> GAME LIBRARY</span>
      <span class="generated-cover-orbit" aria-hidden="true"></span>
      <span class="generated-cover-emblem" aria-hidden="true">${glyph}</span>
      <strong class="generated-cover-title">${escapeHtml(game.title)}</strong>
      <span class="generated-cover-meta">${escapeHtml(kind)} <i>·</i> ${escapeHtml(category)}</span>
      <span class="generated-cover-foot">AUTO COVER · STEAM GAME HUB</span>
    </div>`;
  }
  function cardHtml(game) {
    const fallback = generatedCover(game);
    const cover = game.cover
      ? `<img loading="lazy" decoding="async" fetchpriority="low" src="${escapeHtml(game.cover)}" alt="${escapeHtml(game.title)}" onerror="this.remove();this.parentElement.querySelector('.cover-fallback').hidden=false">`
      : "";
    const sourceLinks = (game.source_links || []).filter((source) => /^https:\/\//i.test(source.url || ""));
    const isBrowserGame = ["online", "retro"].includes(game.game_type);
    const sources = sourceLinks.length
      ? sourceLinks.map((source) => isBrowserGame
        ? `<span class="source-chip">${escapeHtml(source.name)} 游戏来源</span>`
        : `<a class="source-chip" href="${escapeHtml(source.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(source.name)} 游戏/下载页 ↗</a>`).join("")
      : (game.sources || []).map((name) => `<span class="source-chip">${escapeHtml(name)}</span>`).join("");
    const tags = (game.tags || []).map((tag) => `<button class="game-tag" type="button" data-tag="${escapeHtml(tag)}">${escapeHtml(tag)}</button>`).join("");
    let action = sourceLinks.length
      ? `<a class="action-btn primary" href="/game.html?slug=${encodeURIComponent(game.slug)}">本站内查看资源</a>`
      : "<span class='action-btn disabled'>暂无可用下载</span>";
    const rawPlayUrl = String(game.play_url || "");
    const canEmbedPlay = game.embed_allowed === 1 || game.embed_allowed === true;
    const playUrl = canEmbedPlay ? rawPlayUrl : (/^https?:\/\//i.test(rawPlayUrl) ? rawPlayUrl : "");
    if (["online", "retro"].includes(game.game_type) && playUrl && canEmbedPlay) {
      action = `<button class="action-btn primary" type="button" data-embed="${escapeHtml(playUrl)}" data-title="${escapeHtml(game.title)}">本站内游玩</button>`;
    } else if (["online", "retro"].includes(game.game_type) && playUrl) {
      action = `<a class="action-btn primary" href="${escapeHtml(playUrl)}" target="_blank" rel="noopener noreferrer">打开游戏本体 ↗</a>`;
    } else if (["online", "retro"].includes(game.game_type)) {
      action = "<span class='action-btn disabled'>暂无可用游戏入口</span>";
    } else if (game.first_download_id) {
      action = `<a class="action-btn primary" href="/api/download/${Number(game.first_download_id)}">下载${game.download_count > 1 ? `（${Number(game.download_count)} 个来源）` : ""}</a>`;
    }
    const detailAction = game.external && sourceLinks.length
      ? `<a class="action-btn" href="${escapeHtml(sourceLinks[0].url)}" target="_blank" rel="noopener noreferrer">商店详情</a>`
      : `<a class="action-btn" href="/game.html?slug=${encodeURIComponent(game.slug)}">游戏详情</a>`;
    return `<article class="game-card">
      <div class="cover-wrap">${cover}${fallback.replace('role="img"', game.cover ? 'hidden role="img"' : 'role="img"')}<span class="type-label">${typeLabel(game.game_type)}</span></div>
      <div class="game-info">
        <div class="title-row"><h3>${escapeHtml(game.title)}</h3></div>
        ${game.title_en ? `<div class="game-en">${escapeHtml(game.title_en)}</div>` : ""}
        ${game.description ? `<p class="game-description">${escapeHtml(game.description)}</p>` : ""}
        <div class="tag-list">${tags}</div>
        ${sources ? `<div class="source-list" style="margin-top:10px">${sources}</div>` : ""}
        <div class="card-actions">${action}${detailAction}</div>
      </div>
    </article>`;
  }
  let localArcadeCatalogPromise = null;
  async function getLocalArcadeCatalog() {
    if (!localArcadeCatalogPromise) {
      localArcadeCatalogPromise = fetch("/arcade/catalog.json", { headers: { Accept: "application/json" } })
        .then(async response => response.ok ? response.json() : [])
        .then(data => Array.isArray(data) ? data : [])
        .catch(() => []);
    }
    return localArcadeCatalogPromise;
  }
  async function renderLocalArcadeResults(query) {
    const catalogue = await getLocalArcadeCatalog();
    if (!catalogue.length) return false;
    const normalizedQuery = String(query || "").toLowerCase();
    const filtered = catalogue.filter(game => {
      const haystack = [game.title, game.title_en, game.description, ...(game.tags || [])].join(" ").toLowerCase();
      return (!normalizedQuery || haystack.includes(normalizedQuery)) && (!activeTag || (game.tags || []).includes(activeTag));
    });
    total = filtered.length;
    const pageSize = 24;
    const pages = Math.max(1, Math.ceil(total / pageSize));
    const visible = filtered.slice((page - 1) * pageSize, page * pageSize);
    resultCount.textContent = `${total} 款本站在线游戏`;
    resultsTitle.textContent = query ? `“${query}”的本站在线游戏` : activeTag ? `标签：${activeTag}` : "本站 HTML5 在线游戏";
    resultDescription.textContent = "这些游戏文件由本站直接提供，不需要跳转第三方网页。";
    apiStatus.textContent = "已载入本站自托管游戏目录";
    grid.innerHTML = visible.length ? visible.map(cardHtml).join("") : '<div class="state-card">没有匹配的本站在线游戏。</div>';
    pagination.hidden = pages <= 1;
    $("page-label").textContent = `第 ${page} / ${pages} 页`;
    $("prev-page").disabled = page <= 1;
    $("next-page").disabled = page >= pages;
    return true;
  }
  async function loadResults() {
    const query = input.value.trim();
    const params = new URLSearchParams({ q: query, page: String(page), limit: "24" });
    if (typeSelect.value !== "all") params.set("type", typeSelect.value);
    if (activeTag) params.set("tag", activeTag);
    if (activeSearchController) activeSearchController.abort();
    const controller = new AbortController();
    activeSearchController = controller;
    const requestId = ++searchRequestId;
    grid.innerHTML = '<div class="state-card">正在搜索数据库…</div>';
    try {
      const response = await fetch(`/api/search?${params}`, { headers: { Accept: "application/json" }, signal: controller.signal });
      const data = await response.json();
      if (requestId !== searchRequestId) return;
      if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
      let displayItems = Array.isArray(data.items) ? data.items : [];
      if (typeSelect.value === "online" && !displayItems.length) {
        const renderedLocal = await renderLocalArcadeResults(query);
        if (renderedLocal) return;
      }
      total = Number(data.total || 0);
      resultCount.textContent = `${total} 款游戏`;
      resultsTitle.textContent = query ? `“${query}”的搜索结果` : activeTag ? `标签：${activeTag}` : "精选游戏";
      resultDescription.textContent = "覆盖已接入的免费游戏资源站；Steam 商店保持独立，不混入此处的免费资源搜索结果。";
      apiStatus.textContent = "搜索数据库已连接";
      if (displayItems.length) {
        grid.innerHTML = displayItems.map(cardHtml).join("");
      } else if (typeSelect.value === "online") {
        grid.innerHTML = '<div class="state-card">暂时没有可在本站内游玩的在线游戏。该分类不会提供外部跳转入口。</div>';
      } else {
        const sourceSearchLinks = sourceCatalog.map((source) => {
          try {
            const domain = new URL(source.homepage).hostname.replace(/^www[.]/i, "");
            const searchUrl = "https://www.google.com/search?q=" + encodeURIComponent("site:" + domain + " " + query);
            return `<a class="source-chip" href="${escapeHtml(searchUrl)}" target="_blank" rel="noopener noreferrer">在 ${escapeHtml(source.name)} 搜索 ↗</a>`;
          } catch { return ""; }
        }).join("");
        grid.innerHTML = `<div class="state-card">暂时没有直接匹配的收录结果。你可以继续按关键词搜索已连接的资源站：<div class="source-list" style="justify-content:center;margin-top:16px">${sourceSearchLinks}</div></div>`;
      }
      const pages = Math.max(1, Math.ceil(total / Number(data.limit || 24)));
      pagination.hidden = pages <= 1;
      $("page-label").textContent = `第 ${page} / ${pages} 页`;
      $("prev-page").disabled = page <= 1;
      $("next-page").disabled = page >= pages;
    } catch (error) {
      if (error.name === "AbortError" || requestId !== searchRequestId) return;
      if (typeSelect.value === "online" && await renderLocalArcadeResults(query)) return;
      apiStatus.textContent = "数据库连接失败";
      grid.innerHTML = `<div class="state-card">搜索失败：${escapeHtml(error.message)}<br>请确认 D1 已创建、绑定并执行数据库初始化。</div>`;
      resultCount.textContent = "暂不可用";
      pagination.hidden = true;
    }
  }
  form.addEventListener("submit", (event) => { event.preventDefault(); clearTimeout(debounceTimer); page = 1; loadResults(); });
  input.addEventListener("input", () => {
    if (steamStoreLink) steamStoreLink.href = "/steam.html?q=" + encodeURIComponent(input.value.trim());
    clearTimeout(debounceTimer);
    if (activeSearchController) activeSearchController.abort();
    searchRequestId++;
    debounceTimer = setTimeout(() => { page = 1; loadResults(); }, 220);
  });
  typeSelect.addEventListener("change", () => { page = 1; loadResults(); });
  async function loadSources() {
    try {
      const response = await fetch("/api/sources", { headers: { Accept: "application/json" } });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
      sourceCatalog = (data.items || []).filter((source) => !["steam", "sgh-arcade"].includes(source.slug));
      const directory = $("source-directory");
      if (directory) directory.innerHTML = sourceCatalog.filter((source) => /^https:\/\//i.test(source.homepage || "")).map((source) =>
        `<a class="source-chip" href="${escapeHtml(source.homepage)}" target="_blank" rel="noopener noreferrer">${escapeHtml(source.name)} ↗</a>`
      ).join("");
    } catch (error) { apiStatus.textContent = `来源列表暂不可用：${error.message}`; }
  }
  $("prev-page").addEventListener("click", () => { if (page > 1) { page--; loadResults(); window.scrollTo({ top: 420, behavior: "smooth" }); } });
  $("next-page").addEventListener("click", () => { page++; loadResults(); window.scrollTo({ top: 420, behavior: "smooth" }); });
  grid.addEventListener("click", (event) => {
    const tagButton = event.target.closest("[data-tag]");
    if (tagButton) {
      activeTag = tagButton.dataset.tag;
      page = 1;
      renderTags();
      loadResults();
      return;
    }
    const embedButton = event.target.closest("[data-embed]");
    if (embedButton) {
      const playUrl = embedButton.dataset.embed || "";
      const localArcade = /^\/arcade\/[a-z0-9-]+\/index\.html$/i.test(playUrl);
      playFrame.setAttribute("sandbox", localArcade
        ? "allow-scripts allow-pointer-lock allow-fullscreen allow-modals"
        : "allow-scripts allow-same-origin allow-forms allow-pointer-lock allow-fullscreen allow-modals");
      playFrame.src = playUrl;
      $("play-title").textContent = embedButton.dataset.title || "在线游玩";
      playDialog.showModal();
    }
  });
  $("close-play").addEventListener("click", () => { playDialog.close(); playFrame.src = "about:blank"; });
  playDialog.addEventListener("close", () => { playFrame.src = "about:blank"; });
  renderTags();
  // Start independent requests without making first results wait for the source directory.
  loadSources();
  loadResults();
})();
