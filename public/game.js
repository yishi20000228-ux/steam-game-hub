(() => {
  const root = document.getElementById("detail");
  const slug = new URLSearchParams(location.search).get("slug");
  const esc = (v) => String(v ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  if (!slug) { root.innerHTML = '<div class="state-card">缺少游戏标识。</div>'; return; }
  fetch(`/api/game/${encodeURIComponent(slug)}`).then(async r => { const d = await r.json(); if (!r.ok) throw new Error(d.error || r.status); return d; }).then(g => {
    const downloads = (g.downloads || []).map(d => `<a class="action-btn primary" href="/api/download/${Number(d.id)}">下载：${esc(d.file_name)} · ${esc(d.source_name)}</a>`).join("");
    const sources = (g.sources || []).map(s => `<a class="source-chip" href="${esc(s.source_url)}" target="_blank" rel="noopener noreferrer">${esc(s.name)} 游戏/下载页 ↗</a>`).join("");
    const sourceActions = (g.sources || []).map(s => `<a class="action-btn primary" href="${esc(s.source_url)}" target="_blank" rel="noopener noreferrer">前往 ${esc(s.name)} 下载页</a>`).join("");
    const play = g.play_url ? `<a class="action-btn primary" href="${esc(g.play_url)}" target="_blank" rel="noopener noreferrer">开始在线游玩</a>` : "";
    root.innerHTML = `<article class="game-card" style="grid-column:1/-1;background:#fff;border-radius:20px;padding:22px;display:grid;grid-template-columns:minmax(240px,38%) 1fr;gap:24px"><div class="cover-wrap" style="height:300px">${g.cover_url ? `<img src="/api/image/${Number(g.id)}" alt="${esc(g.title)}">` : `<div class="cover-fallback">${esc(g.title)}</div>`}</div><div class="game-info" style="padding-top:0"><h2 style="margin:0 0 8px">${esc(g.title)}</h2><p class="game-en">${esc(g.title_en)}</p><p class="game-description" style="display:block">${esc(g.description || "暂无简介")}</p><p>分类：${esc(g.category)} · ${esc(g.game_type)}</p><div class="tag-list">${(g.tags||[]).map(t=>`<span class="game-tag">${esc(t)}</span>`).join("")}</div><div class="card-actions" style="justify-content:flex-start;margin-top:22px">${downloads || sourceActions || (g.game_type === "online" ? "" : '<span class="action-btn disabled">暂无资源站页面</span>')}${play}</div><div class="source-list" style="margin-top:22px">${sources}</div></div></article>`;
  }).catch(err => { root.innerHTML = `<div class="state-card">加载失败：${esc(err.message)}</div>`; });
})();
