(() => {
  const form = document.getElementById("steam-search-form");
  const input = document.getElementById("steam-search-input");
  const grid = document.getElementById("steam-game-grid");
  const status = document.getElementById("steam-status");
  const title = document.getElementById("steam-results-title");
  const count = document.getElementById("steam-result-count");
  const escapeHtml = (value) => String(value ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  async function search(query) {
    const q = query.trim();
    if (!q) { grid.innerHTML = '<div class="state-card">请输入 Steam 游戏名称。</div>'; status.textContent = "输入关键词开始搜索。"; count.textContent = ""; return; }
    title.textContent = "“" + q + "”的 Steam 搜索结果";
    status.textContent = "正在通过本站服务器查询 Steam 商店…";
    grid.innerHTML = '<div class="state-card">正在搜索…</div>';
    try {
      const response = await fetch("/api/steam/search?q=" + encodeURIComponent(q), { headers: { Accept: "application/json" } });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || ("HTTP " + response.status));
      const items = data.items || [];
      count.textContent = items.length + " 个结果";
      status.textContent = "商店页面通过本站代理打开；客户端安装会调用本机 Steam，游戏下载仍由 Steam 客户端连接官方内容网络。";
      if (!items.length) { grid.innerHTML = '<div class="state-card">没有找到匹配游戏。</div>'; return; }
      grid.innerHTML = items.map(game => `<article class="game-card">
        <div class="cover-wrap">${game.cover ? `<img loading="lazy" src="${escapeHtml(game.cover)}" alt="${escapeHtml(game.title)}" onerror="this.remove();this.parentElement.querySelector('.cover-fallback').hidden=false">` : ""}<div class="cover-fallback" ${game.cover ? "hidden" : ""}>${escapeHtml(game.title)}</div><span class="type-label">STEAM</span></div>
        <div class="game-info"><div class="title-row"><h3>${escapeHtml(game.title)}</h3></div>${game.price ? `<p class="game-description">${escapeHtml(game.price)}</p>` : ""}<div class="card-actions"><a class="action-btn primary" href="/steam-game.html?id=${Number(game.id)}">查看完整介绍</a><a class="action-btn" href="/api/steam/page?url=${encodeURIComponent(game.store_url)}">本站打开商店 ↗</a><a class="action-btn" href="steam://install/${Number(game.id)}">用 Steam 客户端安装</a><button class="action-btn" type="button" data-copy="${escapeHtml(game.store_url)}">复制 Steam 原站地址</button></div></div>
      </article>`).join("");
      grid.querySelectorAll("[data-copy]").forEach(button => button.addEventListener("click", async () => {
        try { await navigator.clipboard.writeText(button.dataset.copy); button.textContent = "已复制"; }
        catch { button.textContent = "请手动复制链接"; }
      }));
    } catch (error) {
      count.textContent = "";
      status.textContent = "Steam 搜索暂时不可用";
      grid.innerHTML = '<div class="state-card">' + escapeHtml(error.message) + '</div>';
    }
  }
  form.addEventListener("submit", event => { event.preventDefault(); search(input.value); });
  const initial = new URLSearchParams(location.search).get("q") || "";
  input.value = initial;
  if (initial) search(initial);
})();