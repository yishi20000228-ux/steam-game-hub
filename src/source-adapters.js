const COMMON_LISTING_PATH = /\/(?:category|categories|tag|tags|author|search|page|feed|archive|archives)(?:\/|$)/i;
const COMMON_LISTING_QUERY = /^(?:s|search|q|page|paged|pn|cat|category|sort|order|filter|offset|limit)$/i;

const ADAPTERS = Object.freeze({
  byrut: {
    name: "BYRUTOR",
    catalogUrls: ["/lastversion-pcgame/"],
    sitemapUrls: ["/sitemap.xml", "/sitemap_index.xml"],
    listingPaths: [
      /^\/lastversion-pcgame\/?$/i,
      /^\/(?:category|search|page|tag|author)(?:\/|$)/i
    ],
    detailPaths: [/\.html?$/i, /^\/index\.php$/i],
    selectors: {
      card: ".shortstory, .shortstory-item, .short-story, .post-item, .news-item, .item, article",
      title: ".shortstory-title a, .shortstory__title a, .entry-title a, h2 a, h3 a, .title a",
      link: ".shortstory-title a, .shortstory__title a, .entry-title a, h2 a, h3 a, .title a, a[href]",
      image: "img[data-src], img[data-original], img[data-lazy-src], img[src]",
      description: ".shortstory__desc, .shortstory-content, .entry-content, .description, .shortstory__text"
    },
    metadataOnly: true,
    downloadLinksAuthorized: false,
    downloadHosts: [],
    pageSize: 20
  }
});

export function getSourceAdapter(sourceSlug) {
  return ADAPTERS[String(sourceSlug || "").trim().toLowerCase()] || null;
}

export function buildSourceCatalogUrls(source) {
  const adapter = getSourceAdapter(source?.slug);
  const base = source?.feed_url || source?.homepage;
  const configured = Array.isArray(source?.html_selectors?.catalog_urls)
    ? source.html_selectors.catalog_urls
    : [];
  const candidates = [...(adapter?.catalogUrls || []), ...configured, base].filter(Boolean);
  const urls = [];
  const seen = new Set();
  for (const candidate of candidates) {
    try {
      const url = new URL(candidate, base);
      if (url.protocol !== "https:" || url.username || url.password) continue;
      const key = url.href.replace(/#.*$/, "");
      if (!seen.has(key)) {
        seen.add(key);
        urls.push(key);
      }
    } catch {}
  }
  return urls;
}

export function buildSourceSitemapUrls(source) {
  const adapter = getSourceAdapter(source?.slug);
  const base = source?.homepage || source?.feed_url;
  const configured = Array.isArray(source?.html_selectors?.sitemap_urls)
    ? source.html_selectors.sitemap_urls
    : [];
  const urls = [];
  const seen = new Set();
  for (const candidate of [...(adapter?.sitemapUrls || []), ...configured]) {
    try {
      const url = new URL(candidate, base);
      if (url.protocol !== "https:" || url.username || url.password) continue;
      if (!seen.has(url.href)) {
        seen.add(url.href);
        urls.push(url.href);
      }
    } catch {}
  }
  return urls;
}

export function getSourceAdapterSelectors(sourceSlug) {
  return getSourceAdapter(sourceSlug)?.selectors || null;
}

export function isCatalogListingUrl(sourceSlug, value) {
  let url;
  try { url = new URL(value); } catch { return true; }
  if (url.protocol !== "https:" && url.protocol !== "http:") return true;
  if (/\.(?:apk|xapk|apkm|apks|obb|zip|7z|rar|exe|msi|iso|dmg|pkg|torrent|pdf)(?:$|[?#])/i.test(url.pathname)) return true;
  if (COMMON_LISTING_PATH.test(url.pathname)) return true;
  for (const key of url.searchParams.keys()) {
    if (COMMON_LISTING_QUERY.test(key)) return true;
  }
  const adapter = getSourceAdapter(sourceSlug);
  if (adapter?.listingPaths?.some((pattern) => pattern.test(url.pathname))) return true;
  return false;
}

export function isLikelyDetailUrl(sourceSlug, value, { fromCard = false } = {}) {
  let url;
  try { url = new URL(value); } catch { return false; }
  if (isCatalogListingUrl(sourceSlug, url.href)) return false;
  if (url.pathname === "/" && !url.search) return false;
  if (/\.(?:js|css|png|jpe?g|gif|webp|svg|woff2?|xml|json|pdf|zip|7z|rar|exe|msi|iso|apk|xapk|apkm|apks|obb|torrent)(?:$|[?#])/i.test(url.pathname)) return false;
  if (COMMON_LISTING_PATH.test(url.pathname)) return false;
  if (/(?:^|\/)(?:login|register|signup|signin|logout|faq|about|contact|privacy|terms|disclaimer)(?:\/|$)/i.test(url.pathname)) return false;
  const adapter = getSourceAdapter(sourceSlug);
  if (adapter?.detailPaths?.some((pattern) => pattern.test(url.pathname))) return true;
  if (/(?:^|\/)(?:game|games|detail|item|play|show|article|post|content|resource|download)(?:[\/_-]|$)/i.test(url.pathname)) return true;
  if (/\/20\d{2}\/\d{1,2}\//.test(url.pathname)) return true;
  if (/[?&](?:newsid|id|gid|game_id|post_id)=/i.test(url.search)) return true;
  if (/^\/(?:\d{3,})(?:\/|$)/.test(url.pathname)) return true;
  // Some custom catalogs use a slug-only permalink. Accept it only when it was
  // discovered inside a recognized game/resource card, never from arbitrary nav links.
  if (fromCard) {
    const parts = url.pathname.split("/").filter(Boolean);
    return parts.length >= 1 && parts.length <= 4 && parts.every((part) => /^[\p{L}\p{N}._-]{2,100}$/u.test(part));
  }
  return false;
}

export function downloadPageTitleMatchesGame(pageTitle, gameTitle) {
  const normalize = (value) => String(value || "").normalize("NFKC").toLowerCase()
    .replace(/\.(?:zip|7z|rar|torrent)$/i, "")
    .replace(/[\s\p{P}\p{S}_\-:：'"“”‘’（）()[\]【】]+/gu, "");
  const page = normalize(pageTitle);
  const game = normalize(gameTitle);
  if (page.length < 5 || game.length < 5) return false;
  return page === game || page.includes(game) || game.includes(page);
}

export function sourceIsMetadataOnly(sourceSlug) {
  return Boolean(getSourceAdapter(sourceSlug)?.metadataOnly);
}

const COMMON_CLOUD_HOSTS = Object.freeze([
  "pan.baidu.com",
  "pan.quark.cn",
  "www.alipan.com",
  "www.aliyundrive.com",
  "www.123pan.com",
  "123pan.com",
  "cloud.189.cn",
  "share.weiyun.com",
  "pan.xunlei.com",
  "cowtransfer.com",
  "lanzou.com",
  "lanzoui.com",
  "lanzoux.com",
  "lanzouw.com",
  "lanzouj.com",
  "lanzoub.com",
  "lanzouy.com"
]);

export function sourceAllowsDownloadLinks(sourceSlug, configuredAllowed = false) {
  const adapter = getSourceAdapter(sourceSlug);
  if (adapter?.metadataOnly || String(sourceSlug || "").trim().toLowerCase() === "byrut") return false;
  return Boolean(configuredAllowed || adapter?.downloadLinksAuthorized);
}

export function getSourceDownloadHosts(sourceSlug, feedHosts = [], configuredHosts = []) {
  const adapter = getSourceAdapter(sourceSlug);
  if (adapter?.metadataOnly || String(sourceSlug || "").trim().toLowerCase() === "byrut") return [];
  if (!adapter || !adapter.downloadLinksAuthorized) {
    return [...new Set((configuredHosts || []).map((value) => String(value).toLowerCase().trim()).filter(Boolean))];
  }
  return [...new Set([
    ...(configuredHosts || []),
    ...(feedHosts || []),
    ...(adapter.downloadHosts || [])
  ].map((value) => String(value).toLowerCase().trim()).filter(Boolean))];
}

export function normalizeDownloadTarget(sourceSlug, rawValue, baseUrl, allowedHosts = [], label = "") {
  if (!sourceAllowsDownloadLinks(sourceSlug, false)) return null;
  const raw = String(rawValue || "").trim();
  if (!raw || raw.length > 4096) return null;
  if (/^magnet:/i.test(raw)) {
    try {
      const magnet = new URL(raw);
      const topics = magnet.searchParams.getAll("xt");
      const validTopic = topics.length === 1 &&
        /^urn:btih:(?:[a-f0-9]{40}|[a-z2-7]{32})$/i.test(topics[0]);
      if (magnet.protocol !== "magnet:" || !validTopic || raw.length > 2048) return null;
      return { url: magnet.href, type: "magnet" };
    } catch { return null; }
  }
  let url;
  try { url = new URL(raw, baseUrl); } catch { return null; }
  if (url.protocol !== "https:" || url.username || url.password) return null;
  const host = url.hostname.toLowerCase().replace(/\.$/, "");
  if (!allowedHosts.some((item) => {
    const allowed = String(item || "").toLowerCase().trim();
    return allowed && (host === allowed || host.endsWith("." + allowed));
  })) return null;
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") ||
      host.endsWith(".internal") || host.endsWith(".home.arpa") || host.includes(":") ||
      /^(?:0x[0-9a-f]+|\d+)(?:\.(?:0x[0-9a-f]+|\d+))*$/i.test(host)) return null;
  const path = url.pathname.toLowerCase();
  const text = String(label || "").toLowerCase();
  const directLabel = /无须?种子|不使用种子|without\s*torrent|без\s*торрента/i.test(text);
  const magnetRedirect = url.searchParams.get("magnet") === "1" || /magnet/i.test(text);
  const torrent = /\.torrent$/i.test(path) ||
    (host === "l.utorria.ru" && /\/download\//i.test(path)) ||
    (!directLabel && !magnetRedirect && /磁力|种子|torrent|торрент/i.test(text));
  const direct = /\.(?:zip|7z|rar|001|exe|msi|iso|apk|xapk|apkm|apks|obb|dmg|pkg|tar|gz|bz2|xz)$/i.test(path) || directLabel;
  const route = /(?:^|\/)download(?:\/|$)/i.test(path) ||
    /(?:^|[?&])do=download(?:&|$)/i.test(url.search);
  if (!torrent && !direct && !route) return null;
  return { url: url.href, type: magnetRedirect ? "magnet" : torrent ? "torrent" : "direct" };
}

export function isKnownCloudShareUrl(sourceSlug, value) {
  if (!sourceAllowsDownloadLinks(sourceSlug, false)) return false;
  let url;
  try { url = new URL(value); } catch { return false; }
  if (url.protocol !== "https:") return false;
  const host = url.hostname.toLowerCase();
  const allowedHosts = getSourceDownloadHosts(sourceSlug, [], []);
  if (!allowedHosts.some((allowed) => host === allowed || host.endsWith("." + allowed))) return false;
  const known = COMMON_CLOUD_HOSTS.some((allowed) => host === allowed || host.endsWith("." + allowed));
  if (!known || url.pathname === "/") return false;
  if (/^(?:lanzou|lanzoui|lanzoux|lanzouw|lanzouj|lanzoub|lanzouy)\.com$/i.test(host)) return true;
  return /^\/(?:s|t|share|file|i|u)(?:\/|$)/i.test(url.pathname);
}
