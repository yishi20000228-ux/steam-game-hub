(() => {
  const root = document.getElementById("steam-detail");
  const id = Number(new URLSearchParams(location.search).get("id"));
  const esc = value => String(value ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const list = (items) => Array.isArray(items) && items.length ? items.map(v => `<span>${esc(v)}</span>`).join("") : "";
  const section = (title, body) => body ? `<section class="steam-detail-section"><h2>${title}</h2><div class="steam-detail-description">${body}</div></section>` : "";
  if (!Number.isSafeInteger(id) || id <= 0) {
    root.innerHTML = '<div class="state-card">Steam 游戏编号无效。<a href="/steam.html">返回 Steam 搜索</a></div>';
    return;
  }
  fetch("/api/steam/app?id=" + id, { headers: { Accept: "application/json" } })
    .then(async response => {
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "读取 Steam 游戏资料失败");
      return data;
    })
    .then(game => {
      document.title = game.title + " · Steam 游戏详情";
      const metadata = [
        game.release_date ? "发行日期：" + game.release_date : "",
        game.developers?.length ? "开发商：" + game.developers.join("、") : "",
        game.publishers?.length ? "发行商：" + game.publishers.join("、") : "",
        game.controller_support ? "控制器：" + game.controller_support : ""
      ].filter(Boolean);
      const screenshots = (game.screenshots || []).map(src => `<img loading="lazy" src="${esc(src)}" alt="${esc(game.title)} 游戏截图">`).join("");
      root.innerHTML = `
        <section class="steam-detail-hero">
          <div>${game.header_image ? `<img src="${esc(game.header_image)}" alt="${esc(game.title)} 封面">` : '<div class="state-card">暂无封面</div>'}</div>
          <div class="steam-detail-copy">
            <div class="section-kicker">STEAM PUBLIC CATALOG</div>
            <h1>${esc(game.title)}</h1>
            <p class="steam-detail-description">${esc(game.short_description || "暂无简短介绍。")}</p>
            <div class="steam-detail-meta">${list([game.type,game.price,...(game.platforms || [])])}</div>
            <div class="steam-detail-meta">${list(game.genres || [])}</div>
            <div class="card-actions">
              <a class="action-btn primary" href="/api/steam/page?url=${encodeURIComponent(game.store_url)}">本站查看 Steam 商店</a>
              <a class="action-btn" href="steam://install/${Number(game.id)}">用 Steam 客户端安装</a>
              <a class="action-btn" href="/steam.html?q=${encodeURIComponent(game.title)}">返回搜索</a>
            </div>
            <p class="source-page-note">仅展示 Steam 公开资料。本站不提供 Steam 登录、账号授权或支付入口；安装与游戏下载仍由 Steam 客户端处理。</p>
          </div>
        </section>
        ${section("游戏介绍", `<p>${esc(game.description || game.short_description || "暂无详细介绍。").replace(/\n/g,"</p><p>")}</p>`)}
        ${section("游戏信息", `<p>${metadata.map(esc).join("</p><p>")}</p>`)}
        ${section("游戏类型与支持功能", `<div class="steam-detail-meta">${list([...(game.genres || []),...(game.categories || [])])}</div>`)}
        ${screenshots ? `<section class="steam-detail-section"><h2>游戏截图</h2><div class="steam-screenshots">${screenshots}</div></section>` : ""}
      `;
    })
    .catch(error => {
      root.innerHTML = '<div class="state-card">' + esc(error.message) + '<p><a href="/steam.html">返回 Steam 搜索</a></p></div>';
    });
})();
