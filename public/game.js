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
      const sourceEntry = game.source_page_url
        ? `<section class="detail-content-panel detail-source-panel">
            <div class="detail-section-heading"><div><span>ORIGINAL SOURCE</span><h2>来源页面</h2></div></div>
            <a class="detail-source-entry" href="${esc(game.source_page_url)}" target="_blank" rel="noopener noreferrer">查看 BYRUTOR 来源页面 ↗</a>
            <p class="detail-source-warning">第三方页面及其文件由来源网站提供。本站不托管、不验证其文件安全，也不提供未经核实的下载直链。请优先使用游戏发行商的正版渠道。</p>
            <p class="detail-download-empty">暂未找到可验证的授权下载入口。</p>
          </section>`
        : '<section class="detail-content-panel detail-source-panel"><h2>来源页面</h2><p class="detail-download-empty">暂未找到可验证的来源页面或授权下载入口。</p></section>';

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
          <a href="#overview">简介</a><a href="#instructions">操作说明</a>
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
            ${sourceEntry}
          </div>

        </div>
      `;
      document.title = `${game.title} · STEAM GAME HUB`;
    })
    .catch((error) => {
      root.innerHTML = `<div class="detail-error">游戏资料加载失败：${esc(error.message)}<br><a href="/">返回游戏库</a></div>`;
    });
})();
