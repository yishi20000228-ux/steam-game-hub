(() => {
  const root = document.getElementById("detail");
  const slug = new URLSearchParams(location.search).get("slug");
  const esc = (v) => String(v ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const typeNames = { pc: "PC 游戏", mobile: "手机游戏", online: "在线游玩", retro: "怀旧游戏" };
  const inlinePlaySourceSlugs = new Set(["80joy", "cartoongames", "fruit-ninja-web", "slither", "slowroads", "play-cs", "board-games", "douyin-mini", "yikm"]);
  const hostOf = (value) => { try { return new URL(value).hostname.replace(/^www\./i, ""); } catch { return "资源站"; } };
  const mark = (name) => esc(String(name || "G").trim().slice(0, 2).toUpperCase());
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
  const generatedCover = (item) => {
    const seedText = String(item.slug || item.title || "game");
    let seed = 0;
    for (let i = 0; i < seedText.length; i++) seed = (seed * 31 + seedText.charCodeAt(i)) >>> 0;
    const palette = seed % 6;
    const category = String(item.category || "游戏");
    const glyph = /赛车|竞速|驾驶|汽车/.test(category) ? "🏁" : /射击|动作|格斗/.test(category) ? "⚔️" : /益智|解谜|棋牌/.test(category) ? "🧩" : /体育|运动/.test(category) ? "🏆" : /怀旧|街机|模拟器/.test(category) || item.game_type === "retro" ? "🕹️" : "🎮";
    return `<div class="detail-poster-fallback generated-cover generated-cover-p${palette}" role="img" aria-label="${esc(item.title)} 自动生成封面">
      <span class="generated-cover-brand">SGH <i>／</i> GAME LIBRARY</span><span class="generated-cover-orbit" aria-hidden="true"></span>
      <span class="generated-cover-emblem" aria-hidden="true">${glyph}</span><strong class="generated-cover-title">${esc(item.title)}</strong>
      <span class="generated-cover-meta">${esc(typeNames[item.game_type] || "游戏")} <i>·</i> ${esc(category)}</span><span class="generated-cover-foot">AUTO COVER · STEAM GAME HUB</span>
    </div>`;
  };
  const frameButton = (source, mode, label) => `<button class="route-action primary" type="button" data-frame-url="${esc(source.source_url)}" data-frame-title="${esc(source.name)} · ${esc(mode === "play" ? "在线游玩" : "资源详情")}" data-frame-mode="${mode}">${label}</button>`;
  const routeCard = (source, mode) => {
    const isPlay = mode === "play" || mode === "external";
    const isExternal = mode === "external";
    return `<article class="source-route-card">
      <div class="source-route-mark">${mark(source.name)}</div>
      <div class="source-route-copy"><strong>${esc(source.name)}</strong><span>${esc(hostOf(source.source_url))}</span><small>${isExternal ? "原站游戏本体页面" : isPlay ? "网页游戏入口" : "资源站详情 / 下载页"}</small></div>
      <div class="source-route-actions">
        ${isExternal ? `<a class="route-action primary" href="${esc(source.source_url)}" target="_blank" rel="noopener noreferrer">打开游戏本体 ↗</a>` : frameButton(source, mode, isPlay ? "在本站尝试游玩" : "本站内查看")}
        ${isPlay && !isExternal ? `<a class="route-action secondary" href="${esc(source.source_url)}" target="_blank" rel="noopener noreferrer">直接打开游戏本体 ↗</a>` : (!isPlay ? `<a class="route-action secondary" href="${esc(source.source_url)}" target="_blank" rel="noopener noreferrer">原站备用 ↗</a>` : "")}
      </div>
    </article>`;
  };
  const authorizedCard = (download) => {
    const metadata = [
      fileFormat(download),
      formatBytes(download.size_bytes),
      download.version ? `版本 ${download.version}` : "",
      download.platform || "",
      download.architecture || "",
      download.package_name ? `包名 ${download.package_name}` : ""
    ].filter(Boolean).join(" · ");
    const checksum = /^[a-f0-9]{64}$/i.test(String(download.sha256 || ""))
      ? `<small class="resource-checksum">SHA-256：${esc(download.sha256)}</small>`
      : "";
    return `<article class="source-route-card authorized-card">
      <div class="source-route-mark verified-mark">✓</div>
      <div class="source-route-copy"><strong>${esc(download.source_name)}</strong><span>${esc(download.file_name)}</span><small>已授权文件 · ${esc(metadata || "文件信息由来源提供")}</small>${checksum}</div>
      <div class="source-route-actions"><a class="route-action primary" href="/api/download/${Number(download.id)}">本站下载 ↓</a></div>
    </article>`;
  };
  const empty = (message) => `<div class="route-empty-state">${esc(message)}</div>`;

  if (!slug) {
    root.innerHTML = '<div class="detail-error">缺少游戏标识。<a href="/">返回游戏库</a></div>';
    return;
  }

  fetch(`/api/game/${encodeURIComponent(slug)}`, { headers: { Accept: "application/json" } })
    .then(async (response) => {
      const data = await response.json();
      if (!response.ok && slug.startsWith("arcadia-")) {
        const localResponse = await fetch("/arcade/catalog.json", { headers: { Accept: "application/json" } });
        const localItems = localResponse.ok ? await localResponse.json() : [];
        const localGame = Array.isArray(localItems) ? localItems.find(item => item.slug === slug) : null;
        if (localGame) return { ...localGame, cover: null, platforms: ["browser"], sources: [], downloads: [] };
      }
      if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
      return data;
    })
    .then((game) => {
      const sources = Array.isArray(game.sources) ? game.sources : [];
      const canPlayHere = game.embed_allowed === 1 || game.embed_allowed === true;
      const externalPlayUrl = !canPlayHere && /^https?:\/\//i.test(String(game.play_url || "")) ? String(game.play_url) : "";
      const playSources = canPlayHere ? sources.filter(source => ["online", "retro"].includes(source.kind) && inlinePlaySourceSlugs.has(source.slug)) : [];
      const externalPlaySources = !canPlayHere ? sources.filter(source => ["online", "retro"].includes(source.kind) && /^https?:\/\//i.test(String(source.source_url || ""))) : [];
      const downloadSources = sources.filter(source => !["online", "retro"].includes(source.kind));
      const authorized = Array.isArray(game.downloads) ? game.downloads : [];
      const isOnline = ["online", "retro"].includes(game.game_type) || playSources.length > 0;
      const routesCount = sources.length + authorized.length + (game.play_url && /^\/arcade\/[a-z0-9-]+\/index\.html$/i.test(game.play_url) ? 1 : 0) + (externalPlayUrl ? 1 : 0);
      const fallbackCover = generatedCover(game);
      const cover = game.cover
        ? `<img class="detail-poster-image" src="${esc(game.cover)}" alt="${esc(game.title)}" fetchpriority="high" decoding="async" onerror="this.remove();this.parentElement.querySelector('.detail-poster-fallback').hidden=false">${fallbackCover.replace('class="detail-poster-fallback','class="detail-poster-fallback').replace('role="img"','hidden="hidden" role="img')}`
        : fallbackCover;
      const tags = (game.tags || []).map(tag => `<a class="detail-tag" href="/?tag=${encodeURIComponent(tag)}">${esc(tag)}</a>`).join("");
      const platforms = Array.isArray(game.platforms) ? game.platforms : [];
      const platformLabels = platforms.map(p => ({pc:"PC",mobile:"手机",browser:"浏览器",retro:"怀旧平台",console:"主机"}[p] || p));
      if (!platformLabels.length) platformLabels.push(typeNames[game.game_type] || "游戏");
      const facts = [
        typeNames[game.game_type] || "游戏",
        game.category || "未分类",
        ...platformLabels,
        `${routesCount} 条来源路线`
      ].filter(Boolean);
      const primarySource = isOnline ? (canPlayHere ? playSources[0] : null) : (authorized.length ? null : (downloadSources[0] || sources[0]));
      const localPlayAction = isOnline && canPlayHere && game.play_url && /^\/arcade\/[a-z0-9-]+\/index\.html$/i.test(game.play_url)
        ? `<button type="button" class="detail-hero-cta" data-frame-url="${esc(game.play_url)}" data-frame-title="${esc(game.title)}" data-frame-mode="play">在本站直接游玩 ▶</button>`
        : "";
      const heroAction = localPlayAction || (externalPlayUrl
        ? `<a class="detail-hero-cta" href="${esc(externalPlayUrl)}" target="_blank" rel="noopener noreferrer">打开游戏本体 ↗</a>`
        : (primarySource
        ? `<button type="button" class="detail-hero-cta" data-frame-url="${esc(primarySource.source_url)}" data-frame-title="${esc(game.title)}" data-frame-mode="${isOnline ? "play" : "source"}">${isOnline ? "在本站尝试游玩" : "本站内查看资源"} ↗</button>`
        : (authorized[0]
          ? `<a class="detail-hero-cta" href="/api/download/${Number(authorized[0].id)}">本站下载游戏 ↓</a>`
          : '<a class="detail-hero-cta muted" href="#routes">查看可用路线</a>')));
      const description = game.description
        ? `<p>${esc(game.description)}</p>`
        : '<p class="description-missing">资源站暂未提供可用的文字介绍。可以通过下方资源站页面查看完整介绍。</p>';
      const instructionHints = {
        "Fruit Ninja": "鼠标左键或触屏拖动切开水果；尽量连续切中多个水果；避免切到炸弹。",
        "Slither.io": "移动鼠标控制蛇的方向；按住鼠标左键或空格键加速。加速会消耗体积，注意避开其他蛇。",
        "Slow Roads": "进入游戏后打开 Settings / Controls 查看当前版本的车辆控制键；通常使用方向键或 WASD 操控，具体以游戏内提示为准。",
        "Counter-Strike 1.6": "W/A/S/D 移动；鼠标瞄准和射击；R 换弹；Space 跳跃；1/2 切换武器；E 使用/交互。服务器或游戏模式可能更改按键。",
        "Contra": "方向键移动；模拟器的 A/B 按钮对应游戏内攻击或跳跃；Start 开始/暂停。实际映射以模拟器屏幕上的按键设置为准。",
        "Super Mario": "方向键左右移动；模拟器的 A/B 按钮对应游戏内跳跃或加速；Start 开始/暂停。实际映射以模拟器屏幕上的按键设置为准。"
      };
      const instructionText = game.instructions || instructionHints[game.title_en] || "";
      const instructions = instructionText
        ? `<div class="detail-instruction-body">${esc(instructionText)}</div>`
        : '<div class="detail-instruction-empty">暂未采集到这款游戏专属的操作说明。请查看游戏开始画面或游戏内 Controls / 按键设置；采集到资源站提供的操作信息后会显示在这里。</div>';
      const downloadContent = [
        ...authorized.map(authorizedCard),
        ...downloadSources.map(source => routeCard(source, "source"))
      ].join("");
      const playContent = [
        ...playSources.map(source => routeCard(source, "play")),
        ...externalPlaySources.map(source => routeCard(source, "external"))
      ].join("");
      const fallbackPlayContent = canPlayHere && game.play_url
        ? `<article class="source-route-card"><div class="source-route-mark">▶</div><div class="source-route-copy"><strong>本站内置游戏</strong><span>${esc(hostOf(game.play_url))}</span><small>已允许在本站内嵌运行</small></div><div class="source-route-actions"><button type="button" class="route-action primary" data-frame-url="${esc(game.play_url)}" data-frame-title="${esc(game.title)}" data-frame-mode="play">在本站游玩</button></div></article>`
        : externalPlayUrl
          ? `<article class="source-route-card"><div class="source-route-mark">↗</div><div class="source-route-copy"><strong>原站游戏本体</strong><span>${esc(hostOf(externalPlayUrl))}</span><small>直接打开游戏页面，不经过资源站首页</small></div><div class="source-route-actions"><a class="route-action primary" href="${esc(externalPlayUrl)}" target="_blank" rel="noopener noreferrer">打开游戏本体 ↗</a></div></article>`
          : empty("暂未采集到可用的在线游戏入口。");
      const sourceChips = isOnline ? "" : sources.filter(source => !["online", "retro"].includes(source.kind)).map(source => `<button type="button" data-frame-url="${esc(source.source_url)}" data-frame-title="${esc(source.name)} · ${esc(game.title)}" data-frame-mode="source"><strong>${esc(source.name)}</strong><span>${esc(hostOf(source.source_url))}</span></button>`).join("");

      root.innerHTML = `
        <section class="detail-hero">
          <div class="detail-hero-glow"></div>
          <div class="detail-hero-inner">
            <div class="detail-poster">${cover}</div>
            <div class="detail-hero-copy">
              <div class="detail-eyebrow">GAME DATABASE <span>／</span> GAME DETAIL</div>
              <div class="detail-title-row"><div><h1>${esc(game.title)}</h1>${game.title_en ? `<p class="detail-original-title">${esc(game.title_en)}</p>` : ""}</div></div>
              <div class="detail-facts">${facts.map(fact => `<span>${esc(fact)}</span>`).join("")}</div>
              <div class="detail-hero-description">${description}</div>
              <div class="detail-hero-bottom">${heroAction}<a class="detail-secondary-cta" href="#routes">全部资源路线 ↓</a></div>
            </div>
          </div>
        </section>

        <nav class="detail-section-nav" aria-label="详情页导航">
          <a href="#overview">游戏介绍</a><a href="#instructions">操作说明</a><a href="#routes">下载 / 游玩路线</a><a href="#sources">收录来源</a>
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
            <section id="sources" class="detail-content-panel">
              <div class="detail-section-heading"><div><span>AVAILABLE SOURCES</span><h2>收录来源</h2></div><b>${sources.length}</b></div>
              <div class="detail-source-grid">${sourceChips || empty("还没有采集到其他资源站的详情页。")}</div>
            </section>
          </div>
          <aside id="routes" class="detail-route-column">
            <section class="detail-route-panel">
              <div class="detail-section-heading"><div><span>DOWNLOAD OPTIONS</span><h2>下载路线</h2></div><b>${downloadSources.length + authorized.length}</b></div>
              <p class="route-panel-intro">优先使用本站授权下载；其他资源站详情页会在本站内嵌打开。源站禁止嵌入时可使用备用入口。</p>
              <div class="route-card-list">${downloadContent || empty("暂未采集到可用的 PC / 手机游戏下载页面。")}</div>
            </section>
            <section class="detail-route-panel">
              <div class="detail-section-heading"><div><span>PLAY ONLINE</span><h2>在线游玩</h2></div><b>${playSources.length + externalPlaySources.length || (game.play_url ? 1 : 0)}</b></div>
              <p class="route-panel-intro">支持本站内嵌游玩；如果源站不允许嵌入，也可以直接打开该游戏的原站本体页面。不会把资源站首页冒充游戏入口。</p>
              <div class="route-card-list">${playContent || fallbackPlayContent}</div>
            </section>
          </aside>
        </div>

        <dialog class="source-viewer-dialog" id="source-viewer-dialog">
          <header class="source-viewer-header">
            <div class="source-viewer-heading"><strong id="source-viewer-title">游戏加载中</strong><span id="source-viewer-status">游戏在本站内加载。如果空白或被拒绝，说明资源站可能禁止嵌入。</span></div>
            <div class="source-viewer-toolbar">
              <a id="source-viewer-original" href="#" target="_blank" rel="noopener noreferrer" hidden>原站备用 ↗</a>
              <button type="button" id="source-viewer-fullscreen">全屏</button>
              <button type="button" id="source-viewer-close">关闭 ×</button>
            </div>
          </header>
          <div class="source-viewer-frame-wrap">
            <iframe id="source-viewer-frame" title="本站内游戏 / 资源站页面" loading="eager"
              sandbox="allow-scripts allow-forms allow-pointer-lock allow-fullscreen allow-modals"
              allow="autoplay; fullscreen; gamepad; pointer-lock; clipboard-read; clipboard-write"
              allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe>
          </div>
          <p class="source-viewer-note">如果源站禁止 iframe，可使用详情页提供的“直接打开游戏本体”链接；本站不会移除或绕过源站安全限制。</p>
        </dialog>
      `;

      const viewer = root.querySelector("#source-viewer-dialog");
      const frame = root.querySelector("#source-viewer-frame");
      const viewerTitle = root.querySelector("#source-viewer-title");
      const viewerStatus = root.querySelector("#source-viewer-status");
      const originalLink = root.querySelector("#source-viewer-original");
      root.addEventListener("click", (event) => {
        const trigger = event.target.closest("[data-frame-url]");
        if (!trigger) return;
        try {
          const rawUrl = trigger.dataset.frameUrl || "";
          const localArcade = /^\/arcade\/[a-z0-9-]+\/index\.html$/i.test(rawUrl);
          const target = new URL(rawUrl, location.href);
          if (localArcade) {
            if (target.origin !== location.origin) throw new Error("本站游戏地址无效");
          } else if (!["https:", "http:"].includes(target.protocol) || target.username || target.password) {
            throw new Error("游戏入口地址无效");
          }
          const isPlay = trigger.dataset.frameMode === "play";
          viewerTitle.textContent = trigger.dataset.frameTitle || game.title;
          viewerStatus.textContent = isPlay
            ? "正在本站内加载游戏；若源站拒绝嵌入，将留在本站并显示无法加载，不会跳转。"
            : "正在本站内加载资源站详情页；源站禁止嵌入时不会自动跳转。";
          originalLink.hidden = isPlay;
          originalLink.href = target.href;
          frame.setAttribute("sandbox", localArcade
            ? "allow-scripts allow-pointer-lock allow-fullscreen allow-modals"
            : "allow-scripts allow-same-origin allow-forms allow-pointer-lock allow-fullscreen allow-modals");
          frame.src = target.href;
          viewer.showModal();
        } catch (error) {
          viewerStatus.textContent = error.message || "无法打开这个游戏入口。";
        }
      });
      root.querySelector("#source-viewer-close").addEventListener("click", () => viewer.close());
      root.querySelector("#source-viewer-fullscreen").addEventListener("click", async () => {
        try {
          if (document.fullscreenElement) await document.exitFullscreen();
          else await frame.requestFullscreen();
        } catch {
          viewerStatus.textContent = "浏览器未允许全屏，请使用游戏画面内的全屏按钮。";
        }
      });
      viewer.addEventListener("close", () => { frame.src = "about:blank"; });
      document.title = `${game.title} · STEAM GAME HUB`;
    })
    .catch(error => {
      root.innerHTML = `<div class="detail-error">游戏资料加载失败：${esc(error.message)}<br><a href="/">返回游戏库</a></div>`;
    });
})();
