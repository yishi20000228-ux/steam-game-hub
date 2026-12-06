(() => {
  const $ = (id) => document.getElementById(id);
  const form = $("search-form"), input = $("search-input"), typeSelect = $("type-select"), sourceSelect = $("source-select");
  const grid = $("game-grid"), resultCount = $("result-count"), resultsTitle = $("results-title");
  const resultDescription = $("results-description"), tagsBox = $("tag-row"), pagination = $("pagination");
  const apiStatus = $("api-status");
  const playDialog = $("play-dialog"), playFrame = $("play-frame");
  const popularTags = ["动作", "RPG", "射击", "冒险", "模拟", "经营", "休闲", "怀旧", "在线小游戏", "开放世界"];
  let page = 1, total = 0, activeTag = "", debounceTimer = null, sourceCatalog = [];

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
  function typeLabel(type) { return type === "online" ? "在线游玩" : type === "retro" ? "怀旧游戏" : "PC 游戏"; }
  function cardHtml(game) {
    const cover = game.cover
      ? `<img loading="lazy" src="${escapeHtml(game.cover)}" alt="${escapeHtml(game.title)}" onerror="this.remove();this.parentElement.querySelector('.cover-fallback').hidden=false">`
      : "";
    const sourceLinks = (game.source_links || []).filter((source) => /^https:\/\//i.test(source.url || ""));
    const sources = sourceLinks.length
      ? sourceLinks.map((source) => `<a class="source-chip" href="${escapeHtml(source.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(source.name)} 原始页面 ↗</a>`).join("")
      : (game.sources || []).map((name) => `<span class="source-chip">${escapeHtml(name)}</span>`).join("");
    const tags = (game.tags || []).map((tag) => `<button class="game-tag" type="button" data-tag="${escapeHtml(tag)}">${escapeHtml(tag)}</button>`).join("");
    let action = sourceLinks.length
      ? `<a class="action-btn primary" href="${escapeHtml(sourceLinks[0].url)}" target="_blank" rel="noopener noreferrer">打开资源站</a>`
      : "<span class='action-btn disabled'>暂无可用下载</span>";
    if (["online", "retro"].includes(game.game_type) && game.play_url) {
      action = game.embed_allowed
        ? `<button class="action-btn primary" type="button" data-embed="${escapeHtml(game.play_url)}" data-title="${escapeHtml(game.title)}">本页游玩</button><a class="action-btn" target="_blank" rel="noopener noreferrer" href="${escapeHtml(game.play_url)}">新窗口打开</a>`
        : `<a class="action-btn primary" target="_blank" rel="noopener noreferrer" href="${escapeHtml(game.play_url)}">开始游玩</a>`;
    } else if (game.first_download_id) {
      action = `<a class="action-btn primary" href="/api/download/${Number(game.first_download_id)}">下载${game.download_count > 1 ? `（${Number(game.download_count)} 个来源）` : ""}</a>`;
    }
    const detailAction = game.external && sourceLinks.length
      ? `<a class="action-btn" href="${escapeHtml(sourceLinks[0].url)}" target="_blank" rel="noopener noreferrer">商店详情</a>`
      : `<a class="action-btn" href="/game.html?slug=${encodeURIComponent(game.slug)}">详情</a>`;
    return `<article class="game-card">
      <div class="cover-wrap">${cover}<div class="cover-fallback" ${game.cover ? "hidden" : ""}>${escapeHtml(game.title)}</div><span class="type-label">${typeLabel(game.game_type)}</span></div>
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
  async function loadResults() {
    const query = input.value.trim();
    const params = new URLSearchParams({ q: query, page: String(page), limit: "24" });
    if (typeSelect.value !== "all") params.set("type", typeSelect.value);
    if (sourceSelect?.value) params.set("source", sourceSelect.value);
    if (activeTag) params.set("tag", activeTag);
    grid.innerHTML = '<div class="state-card">正在搜索数据库…</div>';
    try {
      const response = await fetch(`/api/search?${params}`, { headers: { Accept: "application/json" } });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
      total = Number(data.total || 0);
      resultCount.textContent = `${total} 款游戏`;
      resultsTitle.textContent = query ? `“${query}”的搜索结果` : activeTag ? `标签：${activeTag}` : "精选游戏";
      resultDescription.textContent = data.items.some((item) => item.external) ? "本地目录未命中，以下为 Steam 商店实时搜索结果。" : "覆盖多个游戏资源站；没有本地收录时，可继续跳转到各来源站点搜索。仅在确有授权文件时显示下载按钮。";
      apiStatus.textContent = "搜索数据库已连接";
      if (data.items.length) {
        grid.innerHTML = data.items.map(cardHtml).join("");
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
      grid.querySelectorAll("[data-tag]").forEach((button) => button.addEventListener("click", () => {
        activeTag = button.dataset.tag; page = 1; renderTags(); loadResults();
      }));
      grid.querySelectorAll("[data-embed]").forEach((button) => button.addEventListener("click", () => {
        playFrame.src = button.dataset.embed; $("play-title").textContent = button.dataset.title || "在线游玩"; playDialog.showModal();
      }));
    } catch (error) {
      apiStatus.textContent = "数据库连接失败";
      grid.innerHTML = `<div class="state-card">搜索失败：${escapeHtml(error.message)}<br>请确认 D1 已创建、绑定并执行数据库初始化。</div>`;
      resultCount.textContent = "暂不可用";
      pagination.hidden = true;
    }
  }
  form.addEventListener("submit", (event) => { event.preventDefault(); page = 1; loadResults(); });
  input.addEventListener("input", () => { clearTimeout(debounceTimer); debounceTimer = setTimeout(() => { page = 1; loadResults(); }, 250); });
  typeSelect.addEventListener("change", () => { page = 1; loadResults(); });
  sourceSelect?.addEventListener("change", () => { page = 1; loadResults(); });
  async function loadSources() {
    if (!sourceSelect) return;
    try {
      const response = await fetch("/api/sources", { headers: { Accept: "application/json" } });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
      sourceCatalog = data.items || [];
      sourceSelect.innerHTML = `<option value="">全部来源</option>` + sourceCatalog.map((source) => `<option value="${escapeHtml(source.slug)}">${escapeHtml(source.name)}</option>`).join("");
      const directory = $("source-directory");
      if (directory) directory.innerHTML = (data.items || []).filter((source) => /^https:\/\//i.test(source.homepage || "")).map((source) =>
        `<a class="source-chip" href="${escapeHtml(source.homepage)}" target="_blank" rel="noopener noreferrer">${escapeHtml(source.name)} ↗</a>`
      ).join("");
    } catch (error) { apiStatus.textContent = `来源列表暂不可用：${error.message}`; }
  }
  $("prev-page").addEventListener("click", () => { if (page > 1) { page--; loadResults(); window.scrollTo({ top: 420, behavior: "smooth" }); } });
  $("next-page").addEventListener("click", () => { page++; loadResults(); window.scrollTo({ top: 420, behavior: "smooth" }); });
  $("close-play").addEventListener("click", () => { playDialog.close(); playFrame.src = "about:blank"; });
  playDialog.addEventListener("close", () => { playFrame.src = "about:blank"; });
  renderTags();
  loadSources().finally(() => loadResults());
})();
