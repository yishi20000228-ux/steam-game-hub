(() => {
  const root = document.getElementById("detail");
  const slug = new URLSearchParams(location.search).get("slug");
  const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  }[c]));

  const fileFormat = (download) => {
    const name = String(download?.file_name || "");
    const ext = name.match(/\.([a-z0-9]{1,8})$/i)?.[1];
    if (ext) return ext.toUpperCase();
    const mime = String(download?.mime_type || "").toLowerCase();
    if (mime === "application/vnd.android.package-archive") return "APK";
    if (mime.includes("zip")) return "ZIP";
    if (mime.includes("x-7z")) return "7Z";
    if (mime.includes("rar")) return "RAR";
    return mime && mime !== "application/octet-stream" ? mime.split("/").pop().toUpperCase() : "文件";
  };

  const formatBytes = (value) => {
    const bytes = Number(value);
    if (!Number.isFinite(bytes) || bytes <= 0) return "";
    const units = ["B", "KB", "MB", "GB", "TB"];
    const unitIndex = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
    const amount = bytes / Math.pow(1024, unitIndex);
    return `${amount >= 100 ? amount.toFixed(0) : amount >= 10 ? amount.toFixed(1) : amount.toFixed(2)} ${units[unitIndex]}`;
  };

  const generatedCover = (game) => {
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
    return `<div class="detail-poster-fallback generated-cover generated-cover-p${palette}" role="img" aria-label="${esc(game.title)} 自动生成封面">
      <span class="generated-cover-brand">SGH <i>／</i> GAME LIBRARY</span>
      <span class="generated-cover-orbit" aria-hidden="true"></span>
      <span class="generated-cover-emblem" aria-hidden="true">${glyph}</span>
      <strong class="generated-cover-title">${esc(game.title)}</strong>
      <span class="generated-cover-meta">${esc(category)}</span>
      <span class="generated-cover-foot">STEAM GAME HUB</span>
    </div>`;
  };

  const downloadCard = (download) => {
    const metadata = [
      fileFormat(download),
      formatBytes(download.size_bytes),
      download.version ? `版本 ${download.version}` : ""
    ].filter(Boolean).join(" · ");
    const checksum = /^[a-f0-9]{64}$/i.test(String(download.sha256 || ""))
      ? `<small class="resource-checksum">SHA-256：${esc(download.sha256)}</small>`
      : "";
    return `<article class="source-route-card authorized-card">
      <div class="source-route-mark verified-mark">↓</div>
      <div class="source-route-copy">
        <strong>${esc(download.file_name || "游戏文件")}</strong>
        <span>${esc(metadata || "已验证的本站下载文件")}</span>
        ${checksum}
      </div>
      <div class="source-route-actions">
        <a class="route-action primary" href="/api/download/${Number(download.id)}">本站下载 ↓</a>
      </div>
    </article>`;
  };

  if (!slug) {
    root.innerHTML = '<div class="detail-error">缺少游戏标识。<a href="/">返回游戏库</a></div>';
    return;
  }

  fetch(`/api/game/${encodeURIComponent(slug)}`, { headers: { Accept: "application/json" } })
    .then(async (response) => {
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
      return data;
    })
    .then((game) => {
      const downloads = (Array.isArray(game.downloads) ? game.downloads : [])
        .filter((download) => Number(download.id) > 0 && download.download_type !== "cloud");
      const coverFallback = generatedCover(game);
      const cover = game.cover
        ? `<img class="detail-poster-image" src="${esc(game.cover)}" alt="${esc(game.title)}" fetchpriority="high" decoding="async" onerror="this.remove();this.parentElement.querySelector('.detail-poster-fallback').hidden=false">${coverFallback.replace('class="detail-poster-fallback', 'class="detail-poster-fallback').replace('role="img"', 'hidden="hidden" role="img')}`
        : coverFallback;
      const tags = (game.tags || []).map((tag) =>
        `<a class="detail-tag" href="/?tag=${encodeURIComponent(tag)}">${esc(tag)}</a>`
      ).join("");
      const originalName = game.title_original || game.title_en || "";
      const originalLabel = originalName && originalName !== game.title
        ? `<p class="detail-original-title">原名：${esc(originalName)}</p>`
        : "";
      const description = game.description
        ? `<p>${esc(game.description)}</p>`
        : '<p class="description-missing">暂未采集到完整的简体中文介绍。</p>';
      const instructionText = game.instructions || "";
      const instructions = instructionText
        ? `<div class="detail-instruction-body">${esc(instructionText)}</div>`
        : '<div class="detail-instruction-empty">暂未采集到这款游戏的操作说明。</div>';
      const facts = [game.category || "游戏", `本站可用下载：${downloads.length} 项`].filter(Boolean);
      const heroAction = downloads.length
        ? '<a class="detail-hero-cta" href="#routes">在本站下载 ↓</a>'
        : '<span class="detail-hero-cta muted">暂无可用的本站下载</span>';
      const downloadContent = downloads.length
        ? downloads.map(downloadCard).join("")
        : '<div class="route-empty-state">当前来源尚未提供可由本站安全直连的授权文件。我们不会跳转到外部下载页，也不会代理网盘或 BT 资源。</div>';

      root.innerHTML = `
        <section class="detail-hero">
          <div class="detail-hero-glow"></div>
          <div class="detail-hero-inner">
            <div class="detail-poster">${cover}</div>
            <div class="detail-hero-copy">
              <div class="detail-eyebrow">GAME DATABASE <span>／</span> GAME DETAIL</div>
              <div class="detail-title-row"><div><h1>${esc(game.title)}</h1>${originalLabel}</div></div>
              <div class="detail-facts">${facts.map((fact) => `<span>${esc(fact)}</span>`).join("")}</div>
              <div class="detail-hero-bottom">${heroAction}</div>
            </div>
          </div>
        </section>

        <nav class="detail-section-nav" aria-label="详情页导航">
          <a href="#overview">游戏介绍</a><a href="#instructions">操作说明</a><a href="#routes">本站下载</a>
        </nav>

        <div class="detail-content-grid">
          <div class="detail-main-column">
            <section id="overview" class="detail-content-panel">
              <div class="detail-section-heading"><div><span>ABOUT THIS GAME</span><h2>游戏介绍</h2></div></div>
              <div class="detail-long-description">${description}</div>
              <div class="detail-tag-cloud">${tags || '<span class="detail-no-tags">暂无游戏标签</span>'}</div>
            </section>
            <section id="instructions" class="detail-content-panel">
              <div class="detail-section-heading"><div><span>HOW TO PLAY</span><h2>操作说明</h2></div></div>
              ${instructions}
            </section>
          </div>
          <aside id="routes" class="detail-route-column">
            <section class="detail-route-panel">
              <div class="detail-section-heading"><div><span>DOWNLOAD FROM THIS SITE</span><h2>本站下载</h2></div><b>${downloads.length}</b></div>
              <p class="route-panel-intro">可用文件会通过本站下载接口传输，不再跳转到资源站详情页。本站只提供已授权且通过来源校验的直连文件。</p>
              <div class="route-card-list">${downloadContent}</div>
            </section>
          </aside>
        </div>
      `;
      document.title = `${game.title} · STEAM GAME HUB`;
    })
    .catch((error) => {
      root.innerHTML = `<div class="detail-error">游戏资料加载失败：${esc(error.message)}<br><a href="/">返回游戏库</a></div>`;
    });
})();
