(() => {
  const root = document.getElementById("detail");
  const slug = new URLSearchParams(location.search).get("slug");
  const esc = (v) => String(v ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const prettyType = (v) => ({pc:"PC 游戏",mobile:"手机游戏",online:"在线游玩",retro:"怀旧游戏"}[v] || v || "游戏");
  if (!slug) { root.innerHTML = '<div class="state-card">缺少游戏标识。</div>'; return; }
  fetch(`/api/game/${encodeURIComponent(slug)}`).then(async r => { const d = await r.json(); if (!r.ok) throw new Error(d.error || r.status); return d; }).then(g => {
    const sources = g.sources || [];
    const playSources = sources.filter(s => ["online","retro"].includes(s.kind));
    const downloadSources = sources.filter(s => !["online","retro"].includes(s.kind));
    const authorizedDownloads = (g.downloads || []).map(d =>
      `<a class="detail-route authorized" href="/api/download/${Number(d.id)}"><span><b>${esc(d.source_name)}</b><small>${esc(d.file_name)} · 已授权文件</small></span><strong>下载 ↓</strong></a>`).join("");
    const downloadRoutes = downloadSources.map(s =>
      `<div class="detail-route-group"><a class="detail-route" href="/api/source-proxy/${encodeURIComponent(s.slug)}?url=${encodeURIComponent(s.source_url)}"><span><b>${esc(s.name)}</b><small>本站代理访问（实验性）</small></span><strong>代理打开 ↗</strong></a><a class="detail-route" href="${esc(s.source_url)}" target="_blank" rel="noopener noreferrer"><span><b>${esc(s.name)}</b><small>原站直连 / 下载页面</small></span><strong>原站 ↗</strong></a></div>`).join("");
    const playRoutes = playSources.map(s =>
      `<div class="detail-route-group"><a class="detail-route play" href="/api/source-proxy/${encodeURIComponent(s.slug)}?url=${encodeURIComponent(s.source_url)}"><span><b>${esc(s.name)}</b><small>本站代理访问（实验性）</small></span><strong>代理游玩 ↗</strong></a><a class="detail-route" href="${esc(s.source_url)}" target="_blank" rel="noopener noreferrer"><span><b>${esc(s.name)}</b><small>原站直连游玩入口</small></span><strong>原站 ↗</strong></a></div>`).join("");
    const playFallback = !playRoutes && g.play_url ? `<a class="detail-route play" href="${esc(g.play_url)}" target="_blank" rel="noopener noreferrer"><span><b>在线游玩</b><small>游戏官方游玩入口</small></span><strong>开始游玩 ▶</strong></a>` : "";
    const tags = (g.tags || []).map(t => `<span class="detail-tag">${esc(t)}</span>`).join("");
    const cover = g.cover ? `<img src="${esc(g.cover)}" alt="${esc(g.title)}" loading="eager" decoding="async" fetchpriority="high">` : '<div class="detail-cover-fallback">GAME</div>';
    const info = `<section class="detail-main"><div class="detail-cover">${cover}</div><div class="detail-copy"><div class="detail-kicker">GAME INFORMATION</div><h2>${esc(g.title)}</h2>${g.title_en ? `<p class="detail-en">${esc(g.title_en)}</p>` : ""}<p class="detail-description">${esc(g.description || "该游戏的详细介绍正在补充中。可从右侧资源站入口查看原站完整介绍。")}</p><div class="detail-meta"><span>${esc(prettyType(g.game_type))}</span><span>${esc(g.category || "未分类")}</span><span>${sources.length} 个资源站入口</span></div><div class="detail-tags">${tags}</div></div></section>`;
    const routes = `<aside class="detail-sidebar"><section class="route-panel"><h3>下载路线 <small>${downloadSources.length + (g.downloads || []).length}</small></h3>${authorizedDownloads}${downloadRoutes || (!authorizedDownloads ? '<p class="route-empty">暂未采集到可用的下载页面</p>' : "")}</section><section class="route-panel"><h3>在线游玩 <small>${playSources.length || (g.play_url ? 1 : 0)}</small></h3>${playRoutes || playFallback || '<p class="route-empty">这款游戏暂无在线游玩入口</p>'}</section></aside>`;
    const allSources = sources.map(s => `<a href="${esc(s.source_url)}" target="_blank" rel="noopener noreferrer">${esc(s.name)} ↗</a>`).join("");
    root.innerHTML = `<div class="steam-detail">${info}${routes}</div><section class="detail-source-list"><h3>收录来源</h3><div>${allSources || '<span>暂无其他来源</span>'}</div></section>`;
  }).catch(err => { root.innerHTML = `<div class="state-card">加载失败：${esc(err.message)}</div>`; });
})();