(() => {
  const $ = id => document.getElementById(id);
  const allowed = new Set(["byrut","xkkgame","gamebzk"]);
  const params = new URLSearchParams(location.search);
  const sourceSlug = String(params.get("source") || "").toLowerCase();
  const form = $("source-search-form"), input = $("source-search-input"), type = $("source-type");
  const grid = $("source-game-grid"), status = $("source-status"), count = $("source-count");
  const pagination = $("source-pagination");
  let page = 1, total = 0, source = null, sources = [];
  const esc = value => String(value ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const kindLabel = value => value === "mobile" ? "手机游戏" : "PC 游戏";
  const coverFallback = game => `<div class="cover-fallback generated-cover generated-cover-p${Math.abs(String(game.slug || game.title).split("").reduce((a,c)=>a+c.charCodeAt(0),0))%6}"><span class="generated-cover-brand">SGH ／ GAME LIBRARY</span><span class="generated-cover-emblem">🎮</span><strong class="generated-cover-title">${esc(game.title)}</strong><span class="generated-cover-meta">${kindLabel(game.game_type)} · ${esc(game.category || "游戏")}</span></div>`;
  function card(game) {
    const cover = game.cover
      ? `<img loading="lazy" decoding="async" src="${esc(game.cover)}" alt="${esc(game.title)}" onerror="this.remove();this.parentElement.querySelector('.cover-fallback').hidden=false">`
      : "";
    const fallback = cover
      ? coverFallback(game).replace('class="cover-fallback', 'hidden class="cover-fallback')
      : coverFallback(game);
    const tags = (game.tags || []).map(tag => `<a class="game-tag" href="/?tag=${encodeURIComponent(tag)}">${esc(tag)}</a>`).join("");
    const download = game.first_download_id
      ? `<a class="action-btn primary" href="/api/download/${Number(game.first_download_id)}">本站下载 ↓</a>`
      : `<a class="action-btn primary" href="/game.html?slug=${encodeURIComponent(game.slug)}">查看下载路线</a>`;
    return `<article class="game-card">
      <div class="cover-wrap">${cover}${fallback}<span class="type-label">${kindLabel(game.game_type)}</span></div>
      <div class="game-info">
        <div class="title-row"><h3>${esc(game.title)}</h3></div>
        ${game.title_en ? `<div class="game-en">${esc(game.title_en)}</div>` : ""}
        ${game.description ? `<p class="game-description">${esc(game.description)}</p>` : '<p class="game-description">暂未采集到完整介绍，进入详情页查看来源信息。</p>'}
        <div class="tag-list">${tags}</div>
        <div class="card-actions">${download}<a class="action-btn" href="/game.html?slug=${encodeURIComponent(game.slug)}">完整游戏介绍</a></div>
      </div>
    </article>`;
  }
  function renderSwitcher() {
    $("source-switcher").innerHTML = sources.filter(item => allowed.has(item.slug))
      .map(item => `<a class="${item.slug === sourceSlug ? "active" : ""}" href="/source.html?source=${encodeURIComponent(item.slug)}">${esc(item.name)}</a>`).join("");
  }
  async function loadResults() {
    if (!source) return;
    const q = input.value.trim();
    const query = new URLSearchParams({ source: source.slug, q, page: String(page), limit: "24" });
    if (type.value) query.set("type", type.value);
    grid.innerHTML = '<div class="state-card">正在搜索当前资源站…</div>';
    status.textContent = "正在检索本站索引…";
    try {
      const response = await fetch("/api/search?" + query.toString(), { headers: { Accept: "application/json" } });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "资源站搜索失败");
      const items = Array.isArray(data.items) ? data.items : [];
      total = Number(data.total || 0);
      count.textContent = total + " 款游戏";
      status.textContent = "检索完成 · 当前结果均来自 " + source.name;
      grid.innerHTML = items.length ? items.map(card).join("") : '<div class="state-card">当前资源站还没有匹配的已收录游戏。试试其他关键词，或等待下一轮目录采集。</div>';
      const pages = Math.max(1, Math.ceil(total / Number(data.limit || 24)));
      pagination.hidden = pages <= 1;
      $("source-page-label").textContent = "第 " + page + " / " + pages + " 页";
      $("source-prev").disabled = page <= 1;
      $("source-next").disabled = page >= pages;
    } catch (error) {
      status.textContent = "搜索暂不可用";
      grid.innerHTML = '<div class="state-card">' + esc(error.message) + '</div>';
      count.textContent = "暂不可用";
      pagination.hidden = true;
    }
  }
  async function init() {
    if (!allowed.has(sourceSlug)) {
      location.replace("/");
      return;
    }
    try {
      const response = await fetch("/api/sources", { headers: { Accept: "application/json" } });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "资源站列表暂不可用");
      sources = (data.items || []).filter(item => allowed.has(item.slug));
      source = sources.find(item => item.slug === sourceSlug);
      if (!source) throw new Error("该资源站尚未启用");
      document.title = source.name + " · 资源站搜索";
      $("source-title").textContent = source.name + " · 游戏搜索";
      $("source-description").textContent = "独立检索该资源站已收录的 PC 与安卓游戏，游戏介绍与下载路线在本站内查看。";
      $("source-name").textContent = source.name;
      try { $("source-domain").textContent = new URL(source.homepage).hostname; } catch {}
      renderSwitcher();
      await loadResults();
    } catch (error) {
      status.textContent = "资源站连接失败";
      grid.innerHTML = '<div class="state-card">' + esc(error.message) + '</div>';
    }
  }
  form.addEventListener("submit", event => { event.preventDefault(); page = 1; loadResults(); });
  type.addEventListener("change", () => { page = 1; loadResults(); });
  $("source-prev").addEventListener("click", () => { if (page > 1) { page--; loadResults(); } });
  $("source-next").addEventListener("click", () => { page++; loadResults(); });
  init();
})();
