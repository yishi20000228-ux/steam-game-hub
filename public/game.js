(() => {
  const root = document.getElementById("detail");
  const slug = new URLSearchParams(location.search).get("slug");
  const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  }[c]));

  const generatedCover = (game) => {
    const seedText = String(game.slug || game.title || "game");
    let seed = 0;
    for (let i = 0; i < seedText.length; i++) seed = (seed * 31 + seedText.charCodeAt(i)) >>> 0;
    const palette = seed % 6;
    const glyph = "🎮";
    return `<div class="detail-poster-fallback generated-cover generated-cover-p${palette}" role="img" aria-label="${esc(game.title)} 自动生成封面">
      <span class="generated-cover-brand">SGH <i>／</i> GAME LIBRARY</span>
      <span class="generated-cover-orbit" aria-hidden="true"></span>
      <span class="generated-cover-emblem" aria-hidden="true">${glyph}</span>
      <strong class="generated-cover-title">${esc(game.title)}</strong>
      <span class="generated-cover-foot">STEAM GAME HUB</span>
    </div>`;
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
      const coverFallback = generatedCover(game);
      const cover = game.cover
        ? `<img class="detail-poster-image" src="${esc(game.cover)}" alt="${esc(game.title)}" fetchpriority="high" decoding="async" onerror="this.remove();this.parentElement.querySelector('.detail-poster-fallback').hidden=false">${coverFallback.replace('class="detail-poster-fallback', 'class="detail-poster-fallback').replace('role="img"', 'hidden="hidden" role="img')}`
        : coverFallback;
      const platformTags = new Set(["PC", "PC游戏", "Windows", "Mobile", "手机游戏", "手机", "安卓游戏", "手游", "Android"]);
      const tags = (game.tags || []).filter((tag) => !platformTags.has(String(tag).trim())).map((tag) =>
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
      const originalDescription = game.description_original && game.description_original !== game.description
        ? `<details class="detail-original-text"><summary>查看简介原文</summary><p>${esc(game.description_original)}</p></details>`
        : "";
      const originalInstructions = game.instructions_original && game.instructions_original !== game.instructions
        ? `<details class="detail-original-text"><summary>查看操作说明原文</summary><p>${esc(game.instructions_original)}</p></details>`
        : "";
      const translationNotice = game.translation_status === "pending"
        ? '<p class="detail-translation-pending">简体中文资料仍在补全，部分内容暂时显示原文。</p>'
        : "";
      const downloadTypeLabels = { magnet: "磁力链接", torrent: "种子文件", direct: "直链下载", cloud: "网盘链接" };
      const downloadItems = (Array.isArray(game.downloads) ? game.downloads : []).filter((item) => {
        const value = String(item.url || "");
        if (item.type === "magnet" && /^magnet:\?xt=urn:btih:(?:[a-f0-9]{40}|[a-z2-7]{32})/i.test(value)) return true;
        try { return new URL(value).protocol === "https:"; } catch { return false; }
      });
      const downloadSection = [
        '<section id="downloads" class="detail-content-panel detail-download-panel">',
        '<div class="detail-section-heading"><div><span>DOWNLOAD OPTIONS</span><h2>下载选项</h2></div></div>',
        downloadItems.length ? '<div class="detail-download-list">' + downloadItems.map((item) => {
          const type = downloadTypeLabels[item.type] || "下载链接";
          const magnet = item.type === "magnet";
          const magnetUri = /^magnet:/i.test(String(item.url || ""));
          const size = Number(item.size_bytes) > 0 ? " · " + (Number(item.size_bytes) / 1073741824).toFixed(2) + " GB" : "";
          const version = item.version ? " · " + esc(item.version) : "";
          const action = magnet ? "打开磁力链接" : item.type === "torrent" ? "下载种子" : "打开下载链接";
          const target = magnetUri ? "" : ' target="_blank" rel="noopener noreferrer"';
          return '<article class="detail-download-card"><div class="detail-download-meta"><span class="detail-download-kind">' + type + '</span><strong>' + esc(item.file_name || "游戏文件") + '</strong><small>' + esc(item.platform || "PC") + version + size + '</small></div><a class="detail-download-button" href="' + esc(item.url) + '"' + target + '>' + action + '</a></article>';
        }).join("") + '</div><p class="detail-download-warning">下载链接来自第三方网站，本站未对文件进行安全扫描。请自行核对文件并使用安全软件检查。</p>' : '<p class="detail-download-empty">暂未采集到可用下载链接。采集器会在后续任务中继续检查。</p>',
        '</section>'
      ].join("");
      root.innerHTML = `
        <section class="detail-hero">
          <div class="detail-hero-glow"></div>
          <div class="detail-hero-inner">
            <div class="detail-poster">${cover}</div>
            <div class="detail-hero-copy">
              <div class="detail-eyebrow">GAME DATABASE <span>／</span> GAME DETAIL</div>
              <div class="detail-title-row"><div><h1>${esc(game.title)}</h1>${originalLabel}</div></div>
            </div>
          </div>
        </section>

        <nav class="detail-section-nav" aria-label="详情页导航">
          <a href="#overview">简介</a><a href="#instructions">操作说明</a><a href="#downloads">下载</a>
        </nav>

        <div class="detail-content-grid detail-content-grid-single">
          <div class="detail-main-column">
            <section id="overview" class="detail-content-panel">
              <div class="detail-section-heading"><div><span>ABOUT THIS GAME</span><h2>游戏介绍</h2></div></div>
              ${translationNotice}
              <div class="detail-long-description">${description}</div>
              ${originalDescription}
              <div class="detail-tag-cloud">${tags || '<span class="detail-no-tags">暂无游戏标签</span>'}</div>
            </section>
            <section id="instructions" class="detail-content-panel">
              <div class="detail-section-heading"><div><span>HOW TO PLAY</span><h2>操作说明</h2></div></div>
              ${instructions}
              ${originalInstructions}
            </section>
            ${downloadSection}
          </div>

        </div>
      `;
      document.title = `${game.title} · STEAM GAME HUB`;
    })
    .catch((error) => {
      root.innerHTML = `<div class="detail-error">游戏资料加载失败：${esc(error.message)}<br><a href="/">返回游戏库</a></div>`;
    });
})();
