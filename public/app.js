(() => {
  const $ = (id) => document.getElementById(id);
  const form = $("search-form");
  const input = $("search-input");
  const steamStoreLink = $("steam-store-link");
  const grid = $("game-grid");
  const resultCount = $("result-count");
  const resultsTitle = $("results-title");
  const resultDescription = $("results-description");
  const tagsBox = $("tag-row");
  const pagination = $("pagination");
  const apiStatus = $("api-status");

  const popularTags = ["动作", "RPG", "射击", "冒险", "模拟", "经营", "休闲", "开放世界"];
  const platformOnlyTags = new Set(["PC", "Windows", "Mobile", "手机游戏", "手机", "安卓游戏", "手游", "Android"]);
  let page = 1;
  let activeTag = new URLSearchParams(location.search).get("tag") || "";
  let debounceTimer = null;
  let activeSearchController = null;
  let searchRequestId = 0;

  function escapeHtml(value) {
    return String(value ?? "").replace(/[&<>"']/g, (c) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    }[c]));
  }

  function originalName(game) {
    const value = game.title_original || game.title_en || "";
    return value && value !== game.title ? value : "";
  }

  function visibleTags(tags) {
    return (Array.isArray(tags) ? tags : [])
      .filter((tag) => !platformOnlyTags.has(String(tag).trim()));
  }

  function renderTags() {
    tagsBox.innerHTML = popularTags.map((tag) =>
      `<button class="tag-chip${activeTag === tag ? " active" : ""}" type="button" data-tag="${escapeHtml(tag)}">${escapeHtml(tag)}</button>`
    ).join("");
    tagsBox.querySelectorAll("[data-tag]").forEach((button) => button.addEventListener("click", () => {
      activeTag = activeTag === button.dataset.tag ? "" : button.dataset.tag;
      page = 1;
      renderTags();
      loadResults();
    }));
  }

  function generatedCover(game) {
    const seedText = String(game.slug || game.title || "game");
    let seed = 0;
    for (let i = 0; i < seedText.length; i++) seed = (seed * 31 + seedText.charCodeAt(i)) >>> 0;
    const palette = seed % 6;
    const category = String(game.category || "游戏");
    const glyph = /赛车|竞速|驾驶|汽车/.test(category) ? "🏁"
      : /射击|动作|格斗/.test(category) ? "⚔️"
      : /益智|解谜|棋牌/.test(category) ? "🧩"
      : /体育|运动/.test(category) ? "🏆"
      : /怀旧|街机|模拟器/.test(category) ? "🕹️" : "🎮";
    return `<div class="cover-fallback generated-cover generated-cover-p${palette}" role="img" aria-label="${escapeHtml(game.title)} 自动生成封面">
      <span class="generated-cover-brand">SGH <i>／</i> GAME LIBRARY</span>
      <span class="generated-cover-orbit" aria-hidden="true"></span>
      <span class="generated-cover-emblem" aria-hidden="true">${glyph}</span>
      <strong class="generated-cover-title">${escapeHtml(game.title)}</strong>
      <span class="generated-cover-meta">${escapeHtml(category)}</span>
      <span class="generated-cover-foot">STEAM GAME HUB</span>
    </div>`;
  }

  function cardHtml(game) {
    const fallback = generatedCover(game);
    const cover = game.cover
      ? `<img loading="lazy" decoding="async" fetchpriority="low" src="${escapeHtml(game.cover)}" alt="${escapeHtml(game.title)}" onerror="this.remove();this.parentElement.querySelector('.cover-fallback').hidden=false">`
      : "";
    const tags = visibleTags(game.tags).map((tag) =>
      `<button class="game-tag" type="button" data-tag="${escapeHtml(tag)}">${escapeHtml(tag)}</button>`
    ).join("");
    const downloadId = Number(game.first_download_id || 0);
    const hasDownload = Number.isInteger(downloadId) && downloadId > 0;
    const detailUrl = `/game.html?slug=${encodeURIComponent(game.slug)}`;
    const actions = hasDownload
      ? `<a class="action-btn primary" href="/api/download/${downloadId}">本站下载</a><a class="action-btn" href="${detailUrl}">游戏介绍</a>`
      : `<a class="action-btn primary" href="${detailUrl}">游戏介绍</a>`;
    const original = originalName(game);

    return `<article class="game-card">
      <div class="cover-wrap">${cover}${fallback.replace('role="img"', game.cover ? 'hidden role="img"' : 'role="img')}</div>
      <div class="game-info">
        <div class="title-row"><h3>${escapeHtml(game.title)}</h3></div>
        ${original ? `<div class="game-en">原名：${escapeHtml(original)}</div>` : ""}
        ${game.description ? `<p class="game-description">${escapeHtml(game.description)}</p>` : ""}
        <div class="tag-list">${tags}</div>
        <div class="card-actions">${actions}</div>
      </div>
    </article>`;
  }

  async function loadResults() {
    const query = input.value.trim();
    const params = new URLSearchParams({ q: query, page: String(page), limit: "24" });
    if (activeTag) params.set("tag", activeTag);
    if (activeSearchController) activeSearchController.abort();
    const controller = new AbortController();
    activeSearchController = controller;
    const requestId = ++searchRequestId;
    grid.innerHTML = '<div class="state-card">正在搜索本站游戏库…</div>';
    try {
      const response = await fetch(`/api/search?${params}`, {
        headers: { Accept: "application/json" },
        signal: controller.signal
      });
      const data = await response.json();
      if (requestId !== searchRequestId) return;
      if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
      const items = Array.isArray(data.items) ? data.items : [];
      const total = Number(data.total || 0);
      resultCount.textContent = `${total} 款游戏`;
      resultsTitle.textContent = query ? `“${query}”的搜索结果` : activeTag ? `标签：${activeTag}` : "精选游戏";
      resultDescription.textContent = "搜索简体中文名称、原名、游戏介绍和标签。Steam 商店为独立入口。";
      apiStatus.textContent = "游戏库已连接";
      grid.innerHTML = items.length
        ? items.map(cardHtml).join("")
        : '<div class="state-card">没有找到匹配的游戏。试试其他名称或标签。</div>';
      const pages = Math.max(1, Math.ceil(total / Number(data.limit || 24)));
      pagination.hidden = pages <= 1;
      $("page-label").textContent = `第 ${page} / ${pages} 页`;
      $("prev-page").disabled = page <= 1;
      $("next-page").disabled = page >= pages;
    } catch (error) {
      if (error.name === "AbortError" || requestId !== searchRequestId) return;
      apiStatus.textContent = "数据库连接失败";
      grid.innerHTML = `<div class="state-card">搜索失败：${escapeHtml(error.message)}<br>请稍后重试。</div>`;
      resultCount.textContent = "暂不可用";
      pagination.hidden = true;
    }
  }

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    clearTimeout(debounceTimer);
    page = 1;
    loadResults();
  });
  input.addEventListener("input", () => {
    if (steamStoreLink) steamStoreLink.href = "/steam.html?q=" + encodeURIComponent(input.value.trim());
    clearTimeout(debounceTimer);
    if (activeSearchController) activeSearchController.abort();
    searchRequestId++;
    debounceTimer = setTimeout(() => {
      page = 1;
      loadResults();
    }, 220);
  });

  $("prev-page").addEventListener("click", () => {
    if (page > 1) {
      page--;
      loadResults();
      window.scrollTo({ top: 420, behavior: "smooth" });
    }
  });
  $("next-page").addEventListener("click", () => {
    page++;
    loadResults();
    window.scrollTo({ top: 420, behavior: "smooth" });
  });
  grid.addEventListener("click", (event) => {
    const tagButton = event.target.closest("[data-tag]");
    if (!tagButton) return;
    activeTag = tagButton.dataset.tag;
    page = 1;
    renderTags();
    loadResults();
  });

  renderTags();
  loadResults();
})();
