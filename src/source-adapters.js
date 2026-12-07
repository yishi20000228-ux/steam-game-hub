const COMMON_LISTING_PATH = /\/(?:category|categories|tag|tags|author|search|page|feed|archive|archives)(?:\/|$)/i;
const COMMON_LISTING_QUERY = /^(?:s|search|q|page|paged|pn|cat|category|sort|order|filter|offset|limit)$/i;

const ADAPTERS = Object.freeze({
  xkkgame: {
    name: "XKKGame",
    catalogUrls: [
      "/category/pcgames",
      "/category/mobile-games",
      "/category/galgame",
      "/category/mods",
      "/category/dlc",
      "/category/trainers-saves"
    ],
    sitemapUrls: ["/sitemap.xml"],
    listingPaths: [/^\/category\//i, /^\/search\/?$/i, /^\/page\/\d+\/?$/i],
    detailPaths: [/^\/(?:game|games|article|post|content|detail|resource)\//i, /\.html?$/i],
    selectors: {
      card: ".game-card, .game-item, .game-list-item, .games-item, .resource-card, .resource-item, .post-item, .post, .item, article, .list-item",
      title: "h2 a, h3 a, h4 a, .game-title a, .post-title a, .entry-title a, .title a",
      link: "h2 a, h3 a, h4 a, .game-title a, .post-title a, .entry-title a, .title a, a[href]",
      image: "img[data-src], img[data-original], img[data-lazy-src], img[data-echo], img[src]",
      description: ".excerpt, .summary, .description, .desc, .intro"
    },
    pageSize: 20,
    downloadLinksAuthorized: true
  },
  gamebzk: {
    name: "GameBZK",
    catalogUrls: ["/new"],
    sitemapUrls: ["/sitemap.xml", "/sitemap_index.xml"],
    listingPaths: [
      /^\/new\/?$/i, /^\/new\/page\/\d+\/?$/i,
      /^\/(?:hot|latest|rank|ranking|category|tag|search)(?:\/|$)/i
    ],
    detailPaths: [/^\/(?:game|games|detail|article|post|resource|item|p)\//i, /\.html?$/i],
    selectors: {
      card: ".game-card, .game-item, .game-list-item, .games-item, .resource-card, .resource-item, .post-item, .post, .new-item, .item, .list-item, article",
      title: "h2 a, h3 a, h4 a, .game-title a, .resource-title a, .post-title a, .entry-title a, .title a",
      link: "h2 a, h3 a, h4 a, .game-title a, .resource-title a, .post-title a, .entry-title a, .title a, a[href]",
      image: "img[data-src], img[data-original], img[data-lazy-src], img[data-echo], img[src]",
      description: ".excerpt, .summary, .description, .desc, .intro"
    },
    pageSize: 20,
    downloadLinksAuthorized: true
  },
  byrut: {
    name: "BYRUTOR",
    catalogUrls: ["/lastversion-pcgame/"],
    sitemapUrls: ["/sitemap.xml"],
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
  if (adapter?.metadataOnly) return false;
  return Boolean(configuredAllowed || adapter?.downloadLinksAuthorized);
}

export function getSourceDownloadHosts(sourceSlug, feedHosts = [], configuredHosts = []) {
  const adapter = getSourceAdapter(sourceSlug);
  if (adapter?.metadataOnly) return [];
  if (!adapter || !adapter.downloadLinksAuthorized) {
    return [...new Set((configuredHosts || []).map((value) => String(value).toLowerCase().trim()).filter(Boolean))];
  }
  return [...new Set([
    ...(configuredHosts || []),
    ...(feedHosts || []),
    ...COMMON_CLOUD_HOSTS
  ].map((value) => String(value).toLowerCase().trim()).filter(Boolean))];
}

export function isKnownCloudShareUrl(sourceSlug, value) {
  if (!sourceAllowsDownloadLinks(sourceSlug, false)) return false;
  let url;
  try { url = new URL(value); } catch { return false; }
  if (url.protocol !== "https:") return false;
  const host = url.hostname.toLowerCase();
  const known = COMMON_CLOUD_HOSTS.some((allowed) => host === allowed || host.endsWith("." + allowed));
  if (!known || url.pathname === "/") return false;
  if (/^(?:lanzou|lanzoui|lanzoux|lanzouw|lanzouj|lanzoub|lanzouy)\.com$/i.test(host)) return true;
  return /^\/(?:s|t|share|file|i|u)(?:\/|$)/i.test(url.pathname);
}
