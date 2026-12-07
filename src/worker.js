import { buildSourceCatalogUrls, buildSourceSitemapUrls, getSourceAdapterSelectors, isCatalogListingUrl, isLikelyDetailUrl, sourceAllowsDownloadLinks, getSourceDownloadHosts, isKnownCloudShareUrl, downloadPageTitleMatchesGame, normalizeDownloadTarget } from "./source-adapters.js";
import { containsCyrillic, needsSimplifiedChinese, parseGameTranslations, localizeGameRow } from "./localization.js";

const JSON_HEADERS = { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" };
const MAX_IMPORT_BYTES = 1_000_000;
const MAX_IMPORT_GAMES = 500;
const ALLOWED_GAME_TYPES = new Set(["pc", "mobile"]);
export function normalizeImportedGameType(gameType, platforms = []) {
  if (Array.isArray(platforms) && platforms.includes("mobile")) return "mobile";
  return ALLOWED_GAME_TYPES.has(gameType) ? gameType : "pc";
}
const SEARCHABLE_GAME_WHERE = "g.status = 'published' AND g.game_type NOT IN ('online','retro') AND EXISTS (SELECT 1 FROM game_sources eligible_gs JOIN sources eligible_s ON eligible_s.slug=eligible_gs.source_slug WHERE eligible_gs.game_id=g.id AND eligible_s.slug='byrut' AND eligible_s.enabled=1)"

function json(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), { status, headers: { ...JSON_HEADERS, ...extraHeaders } });
}
function text(data, status = 200, extraHeaders = {}) {
  return new Response(data, { status, headers: { "content-type": "text/plain; charset=utf-8", ...extraHeaders } });
}
function cleanString(value, max = 5000) {
  return String(value ?? "").replace(/\u0000/g, "").trim().slice(0, max);
}
function parseJsonArray(value) {
  try { const parsed = JSON.parse(value || "[]"); return Array.isArray(parsed) ? parsed : []; }
  catch { return []; }
}
function safeHttpsUrl(value, allowHttp = false) {
  try {
    const u = new URL(String(value));
    if (u.protocol !== "https:" && !(allowHttp && u.protocol === "http:")) return null;
    if (u.username || u.password) return null;
    const host = u.hostname.toLowerCase().replace(/\.$/, "");
    if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal") || host.endsWith(".home.arpa")) return null;
    // Reject IP literals and alternate numeric IP spellings to reduce SSRF exposure.
    if (host.includes(":") || /^(?:0x[0-9a-f]+|\d+)(?:\.(?:0x[0-9a-f]+|\d+))*$/i.test(host)) return null;
    return u;
  } catch { return null; }
}
const INLINE_FRAME_SOURCE_SLUGS = new Set();
function canInlineFrameSource(slug) { return INLINE_FRAME_SOURCE_SLUGS.has(String(slug || "").toLowerCase()); }
function normalizePlayUrl(value) {
  const raw = cleanString(value, 2048);
  if (/^\/arcade\/[a-z0-9-]+\/index\.html$/i.test(raw)) return raw;
  return safeHttpsUrl(raw, true)?.href || null;
}
function hostAllowed(url, hosts) {
  const host = url.hostname.toLowerCase();
  return hosts.some((item) => {
    const allowed = String(item).toLowerCase().trim();
    return allowed && (host === allowed || host.endsWith(`.${allowed}`));
  });
}
function stableSlug(title, titleEn = "") {
  const value = `${titleEn || title}`.toLowerCase();
  let hash = 2166136261;
  for (let i = 0; i < value.length; i++) { hash ^= value.charCodeAt(i); hash = Math.imul(hash, 16777619); }
  const readable = value.replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 38) || "game";
  return `${readable}-${(hash >>> 0).toString(16)}`;
}
function safeFilename(name) {
  return cleanString(name, 180).replace(/[\\/\r\n\0]/g, "_") || "download.bin";
}
function contentDisposition(filename) {
  const fallback = filename.replace(/[^\x20-\x7E]/g, "_").replace(/["\\;]/g, "_");
  return `attachment; filename="${fallback}"; filename*=UTF-8''${encodeURIComponent(filename)}`;
}
function constantTimeEqual(a, b) {
  const aa = new TextEncoder().encode(String(a));
  const bb = new TextEncoder().encode(String(b));
  if (aa.length !== bb.length) return false;
  let diff = 0;
  for (let i = 0; i < aa.length; i++) diff |= aa[i] ^ bb[i];
  return diff === 0;
}
function parseTags(value) {
  const input = Array.isArray(value) ? value : String(value || "").split(/[|,，、]/);
  return [...new Set(input.map((x) => cleanString(x, 32)).filter(Boolean))].slice(0, 30);
}

function inferGamePlatforms(item = {}, sourceSlug = "", catalogUrl = "") {
  const slug = cleanString(sourceSlug || item.source_slug, 50).toLowerCase();
  const urls = [catalogUrl, item.catalog_url, item.source_url, item.url, item.download_url, item.file_url, item.apk_url, item.file_hints,
    ...(Array.isArray(item.downloads) ? item.downloads.flatMap(d => [d.url, d.file_url, d.file_name, d.filename, d.mime_type, d.file_hints]) : []),
    item.file_name, item.filename, item.file_type, item.mime_type].filter(Boolean).map(String);
  const explicitPlatforms = [
    ...(Array.isArray(item.platforms) ? item.platforms : []), item.platform, item.platform_name,
    item.target_platforms, item.system, item.category
  ].filter(Boolean).join(" ").toLowerCase();
  const fileText = [item.file_name,item.filename,item.file_type,item.mime_type,item.download_url,item.file_url,item.apk_url,item.file_hints,
    item.archive_contents,item.inner_files,item.file_list,
    ...(Array.isArray(item.downloads) ? item.downloads.flatMap(d => [d.file_name,d.filename,d.mime_type,d.url,d.file_url,d.file_hints]) : [])
  ].filter(Boolean).join(" ").toLowerCase();
  const directAndroidFile = /\.(?:apk|xapk|apkm|apks|obb)(?:$|[?#\s])/i.test(urls.join(" "));
  const archiveHasAndroidPayload = /\.(?:zip|7z|rar)(?:$|[?#])/i.test(urls.join(" ")) &&
    /(?:\.apk(?:\b|$)|androidmanifest\.xml|lib\/(?:armeabi|arm64|x86)|\bobb\b|\bapks?\b)/i.test(fileText);
  const mobileCategoryUrl = slug === "xkkgame" && /\/(?:category\/)?(?:mobile-games?|android-games?|mobile|android)(?:\/|\?|$)/i.test(urls.join(" "));
  const mobileSignal = directAndroidFile || archiveHasAndroidPayload || mobileCategoryUrl ||
    cleanString(item.source_kind, 20).toLowerCase() === "mobile" ||
    /application\/vnd\.android\.package-archive/i.test(fileText) ||
    Boolean(item.android_package) ||
    /android|安卓|手机游戏|手游|移动端|google play|\bapk\b|\bxapk\b|\bapkm\b|\bapks\b/.test(explicitPlatforms);
  const platforms = new Set();
  if (mobileSignal) platforms.add("mobile");
  const explicitPc = /windows|win32|win64|\bpc\b|电脑游戏|steam deck|linux|macos/.test(explicitPlatforms);
  const generalText = [item.title,item.description,...(Array.isArray(item.tags)?item.tags:[])].filter(Boolean).join(" ").toLowerCase();
  if (explicitPc || (!mobileSignal && /windows|win32|win64|pc游戏|电脑游戏|steam deck|linux|macos/.test(generalText))) platforms.add("pc");
  if (!platforms.size) platforms.add("pc");
  return [...platforms];
}
async function getSource(env, slug) {
  return env.DB.prepare("SELECT * FROM sources WHERE slug = ? AND enabled IN (0,1)").bind(slug).first();
}

async function scheduleLiveCollection(env, ctx, { background = true } = {}) {
  // One source per invocation keeps the crawl inside the Worker background execution window.
  // Oldest/never-crawled source is selected first, so all enabled sources rotate fairly.
  const lease = await env.DB.prepare(`
    INSERT INTO collection_control (id, locked_until, next_allowed_at)
    VALUES (1, datetime('now', '+2 minutes'), CURRENT_TIMESTAMP)
    ON CONFLICT(id) DO UPDATE SET
      locked_until=excluded.locked_until,
      next_allowed_at=CURRENT_TIMESTAMP
    WHERE collection_control.locked_until < CURRENT_TIMESTAMP
    RETURNING id
  `).first();
  if (!lease) return false;
  const runCollection = async () => {
    try {
      const source = await env.DB.prepare(`
        SELECT s.slug FROM sources s
        LEFT JOIN source_collection_stats st ON st.source_slug=s.slug
        WHERE s.enabled=1 AND s.feed_url IS NOT NULL AND s.feed_format IS NOT NULL AND s.kind NOT IN ('online','retro') AND s.slug='byrut'
        ORDER BY COALESCE(st.last_run_at,'1970-01-01 00:00:00') ASC, s.slug ASC
        LIMIT 1
      `).first();
      if (!source?.slug) return;
      // Persist the start before network work so timed-out crawls cannot starve rotation.
      await env.DB.prepare("INSERT INTO source_collection_stats(source_slug,last_run_at,last_status) VALUES (?,CURRENT_TIMESTAMP,'running') ON CONFLICT(source_slug) DO UPDATE SET last_run_at=CURRENT_TIMESTAMP,last_status='running',last_error=NULL").bind(source.slug).run();
      const result = await collectFeeds(env, source.slug);
      console.log("Rotating source collection complete", { source: source.slug, ...result });
    } catch (error) {
      console.error("Rotating source collection failed:", error?.stack || error);
    } finally {
      await env.DB.prepare("UPDATE collection_control SET locked_until=CURRENT_TIMESTAMP WHERE id=1").run();
    }
  };
  if (background) ctx.waitUntil(runCollection());
  else await runCollection();
  return true;
}

async function searchGames(request, env, ctx) {
  const url = new URL(request.url);
  const cacheKey = new Request(url.toString(), { method: "GET" });
  const cached = await caches.default.match(cacheKey);
  if (cached) return cached;
  await ensureCatalogSeed(request, env);
  const q = cleanString(url.searchParams.get("q"), 100);
  const tag = cleanString(url.searchParams.get("tag"), 40);
  const sourceSlug = cleanString(url.searchParams.get("source"), 50).toLowerCase();
  const page = Math.max(1, Math.min(1000, Number(url.searchParams.get("page")) || 1));
  const limit = Math.max(1, Math.min(40, Number(url.searchParams.get("limit")) || 24));
  const offset = (page - 1) * limit;
  const where = [SEARCHABLE_GAME_WHERE];
  const binds = [];
  if (sourceSlug) { where.push("EXISTS (SELECT 1 FROM game_sources gs JOIN sources s ON s.slug=gs.source_slug WHERE gs.game_id=g.id AND s.slug=? AND s.slug='byrut' AND s.enabled=1)"); binds.push(sourceSlug); }
  if (tag) {
    where.push("EXISTS (SELECT 1 FROM game_tags gt JOIN tags t ON t.id = gt.tag_id WHERE gt.game_id = g.id AND lower(t.name) = lower(?))");
    binds.push(tag);
  }
  if (q) {
    // LIKE 同时覆盖中文、英文、短词和部分词匹配，避免 FTS 对中文整句搜索漏结果。
    const like = `%${q}%`;
    where.push("(g.title LIKE ? OR g.title_en LIKE ? OR g.description LIKE ? OR g.instructions LIKE ? OR g.category LIKE ? OR g.localized_json LIKE ? OR EXISTS (SELECT 1 FROM game_tags gt JOIN tags t ON t.id=gt.tag_id WHERE gt.game_id=g.id AND t.name LIKE ?) OR EXISTS (SELECT 1 FROM game_sources qgs JOIN sources qs ON qs.slug=qgs.source_slug WHERE qgs.game_id=g.id AND (qs.name LIKE ? OR qgs.source_url LIKE ?)) OR EXISTS (SELECT 1 FROM downloads qd JOIN game_sources qdgs ON qdgs.id=qd.game_source_id WHERE qdgs.game_id=g.id AND (qd.file_name LIKE ? OR qd.version LIKE ? OR qd.package_name LIKE ?)))");
    binds.push(like, like, like, like, like, like, like, like, like, like, like, like);
  }
  const whereSql = where.join(" AND ");
  const count = await env.DB.prepare(`SELECT COUNT(*) AS total FROM games g WHERE ${whereSql}`).bind(...binds).first();
  const stmt = env.DB.prepare(`
    SELECT g.id, g.slug, g.title, g.title_en, substr(g.description, 1, 240) AS description, g.localized_json, g.cover_url, g.category,
      g.play_url, g.embed_allowed, g.updated_at,
      (SELECT GROUP_CONCAT(t.name, '|') FROM game_tags gt JOIN tags t ON t.id=gt.tag_id WHERE gt.game_id=g.id) AS tags
    FROM games g WHERE ${whereSql}
    ORDER BY g.updated_at DESC, g.id DESC LIMIT ? OFFSET ?
  `).bind(...binds, limit, offset);
  const result = await stmt.all();
  const items = (result.results || []).map((row) => {
    const rawTags = row.tags ? row.tags.split("|").filter(Boolean) : [];
    const localized = localizeGameRow(row, rawTags);
    const { localized_json, ...publicGame } = localized;
    return {
      ...publicGame,
      cover: row.cover_url ? `/api/image/${row.id}` : null,
    };
  });
  let finalItems = items;
  let finalTotal = Number(count?.total || 0);
  // 只有用户明确筛选 Steam 时才调用 Steam 实时搜索；全站搜索必须保留多来源结果与站点搜索入口。
  if (q && !items.length && !tag && sourceSlug === "steam") {
    try {
      const steamUrl = new URL("https://store.steampowered.com/api/storesearch/");
      steamUrl.search = new URLSearchParams({ term: q, l: "schinese", cc: "cn" }).toString();
      const steamResponse = await fetch(steamUrl, { headers: { Accept: "application/json" } });
      if (steamResponse.ok) {
        const steamData = await steamResponse.json();
        finalItems = (steamData.items || []).slice(0, limit).map((game) => ({
          id: `steam-${game.id}`, slug: `steam-${game.id}`, title: game.name, title_en: "",
          description: "来自 Steam 商店的实时搜索结果。点击来源查看游戏详情。",
          cover: game.tiny_image || null, category: "Steam 商店", game_type: "pc",
          play_url: null, embed_allowed: 0, tags: [],
          first_download_id: null, download_count: 0, external: true
        }));
        finalTotal = finalItems.length;
      }
    } catch (error) { console.warn("Steam search fallback failed:", error.message); }
  }
  const response = json({ items: finalItems, page, limit, total: finalTotal, query: q, tag }, 200, { "cache-control": "public, max-age=30, stale-while-revalidate=120" });
  ctx.waitUntil(caches.default.put(cacheKey, response.clone()));
  return response;
}

async function getGame(slug, env, ctx, request) {
  const cacheKey = new Request("https://cache.local/api/game/" + encodeURIComponent(slug));
  const cached = await caches.default.match(cacheKey);
  if (cached) return cached;
  await ensureCatalogSeed(request, env);
  const row = await env.DB.prepare(`
    SELECT g.*,
      (SELECT GROUP_CONCAT(t.name, '|') FROM game_tags gt JOIN tags t ON t.id=gt.tag_id WHERE gt.game_id=g.id) AS tags
    FROM games g WHERE g.slug=? AND g.status='published'
  `).bind(slug).first();
  if (!row) return json({ error: "游戏不存在" }, 404);
  const rawTags = row.tags ? row.tags.split("|").filter(Boolean) : [];
  const localized = localizeGameRow(row, rawTags);
  const { localized_json, ...publicGame } = localized;
  const downloadSource = await env.DB.prepare("SELECT feed_hosts_json,download_hosts_json FROM sources WHERE slug='byrut' AND enabled=1").first();
  const downloadHosts = getSourceDownloadHosts("byrut", parseJsonArray(downloadSource?.feed_hosts_json), parseJsonArray(downloadSource?.download_hosts_json));
  const downloadRows = await env.DB.prepare(`
    SELECT d.upstream_url,d.file_name,d.mime_type,d.size_bytes,d.version,d.platform,d.architecture
    FROM downloads d JOIN game_sources gs ON gs.id=d.game_source_id JOIN sources s ON s.slug=gs.source_slug
    WHERE gs.game_id=? AND gs.source_slug='byrut' AND s.enabled=1 AND d.is_authorized=1 AND d.status='active'
    ORDER BY CASE WHEN lower(d.upstream_url) LIKE 'magnet:%' THEN 0 WHEN lower(d.upstream_url) LIKE '%.torrent%' THEN 1 ELSE 2 END, d.updated_at DESC LIMIT 10
  `).bind(row.id).all();
  const downloads = (downloadRows.results || []).flatMap((item) => {
    const normalized = normalizeDownloadTarget("byrut", item.upstream_url, "https://byrutgame.org/", downloadHosts, item.file_name);
    if (!normalized) return [];
    return [{ url: normalized.url, type: normalized.type, file_name: cleanString(item.file_name, 180) || (normalized.type === "torrent" || normalized.type === "magnet" ? "游戏种子" : "游戏文件"), size_bytes: Number.isFinite(Number(item.size_bytes)) && Number(item.size_bytes) > 0 ? Number(item.size_bytes) : null, version: cleanString(item.version, 64), platform: cleanString(item.platform, 32), architecture: cleanString(item.architecture, 32) }];
  });
  const response = json({
    ...publicGame,
    description: localized.description || "",
    instructions: localized.instructions || "",
    description_original: localized.description_original || "",
    instructions_original: localized.instructions_original || "",
    translation_status: localized.translation_status,
    download_status: downloads.length ? "available_unscanned" : "not_found",
    downloads,
    cover: row.cover_url ? `/api/image/${row.id}` : null,
    tags: localized.tags || []
  }, 200, { "cache-control": "public, max-age=120, stale-while-revalidate=300" });
  ctx.waitUntil(caches.default.put(cacheKey, response.clone()));
  return response;
}
async function fetchAllowlisted(url, hosts, headers, maxRedirects = 4, method = "GET") {
  let current = new URL(url);
  for (let hop = 0; hop <= maxRedirects; hop++) {
    if (!safeHttpsUrl(current.href) || !hostAllowed(current, hosts)) throw new Error("源站地址不在授权主机白名单中");
    let response = null;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        response = await fetch(current.href, { method, headers, redirect: "manual" });
      } catch (error) {
        if (attempt === 2) throw error;
        await new Promise((resolve) => setTimeout(resolve, 250 * (attempt + 1)));
        continue;
      }
      // Retry transient CDN/origin failures, including Cloudflare's 520/521 family; 403 is intentionally not bypassed.
      if (![429, 500, 502, 503, 504, 520, 521, 522, 523, 524].includes(response.status) || attempt === 2) break;
      const retryAfter = Number(response.headers.get("retry-after") || 0);
      try { await response.body?.cancel(); } catch {}
      await new Promise((resolve) => setTimeout(resolve, Math.min(1500, retryAfter > 0 ? retryAfter * 1000 : 250 * (attempt + 1))));
    }
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const location = response.headers.get("location");
      if (!location || hop === maxRedirects) throw new Error("源站重定向次数过多或缺少 Location");
      current = new URL(location, current);
      continue;
    }
    return response;
  }
  throw new Error("无法完成源站请求");
}

async function imageProxy(id, env, ctx) {
  const cacheKey = new Request(`https://cache.local/api/image/${id}`);
  const cached = await caches.default.match(cacheKey);
  if (cached) return cached;
  const row = await env.DB.prepare(`SELECT g.cover_url, s.image_hosts_json, s.image_referer, s.homepage FROM games g LEFT JOIN sources s ON s.slug=g.cover_source_slug WHERE g.id=?`).bind(id).first();
  if (!row?.cover_url) return text("图片不存在", 404);
  const url = safeHttpsUrl(row.cover_url);
  const allowed = parseJsonArray(row.image_hosts_json);
  if (!url || !hostAllowed(url, allowed)) return text("图片源不在白名单中", 403);
  try {
    const imageHeaders = { Accept: "image/avif,image/webp,image/*,*/*;q=0.8" };
    if (row.image_referer) {
      const referer = safeHttpsUrl(row.image_referer);
      if (!referer || !hostAllowed(referer, [new URL(row.homepage).hostname])) return text("图片来源 Referer 配置无效", 500);
      imageHeaders.Referer = referer.href;
    }
    const upstream = await fetchAllowlisted(url.href, allowed, imageHeaders);
    if (!upstream.ok) return text("图片源暂时不可用", 502);
    const type = upstream.headers.get("content-type") || "application/octet-stream";
    if (!type.startsWith("image/")) return text("源站返回的不是图片", 415);
    const response = new Response(upstream.body, { status: 200, headers: { "content-type": type, "cache-control": "public, max-age=86400, stale-while-revalidate=604800", "x-content-type-options": "nosniff" } });
    ctx.waitUntil(caches.default.put(cacheKey, response.clone()));
    return response;
  } catch (error) {
    return text(`图片代理失败：${error.message}`, 502);
  }
}

function proxyRouteFor(slug, targetUrl) {
  const encoded = encodeURIComponent(targetUrl);
  return slug === "steam" ? "/api/steam/page?url=" + encoded : "/api/source-proxy/" + encodeURIComponent(slug) + "?url=" + encoded;
}
function rewriteProxyUrl(raw, baseUrl, slug, hosts) {
  if (!raw) return raw;
  const value = String(raw).trim();
  if (!value || value.startsWith("#") || /^(?:data:|blob:|javascript:|mailto:|tel:|about:)/i.test(value)) return raw;
  try {
    const target = new URL(value, baseUrl);
    if (!["http:", "https:"].includes(target.protocol) || !hostAllowed(target, hosts)) return raw;
    return proxyRouteFor(slug, target.href);
  } catch { return raw; }
}
function rewriteProxySrcset(value, baseUrl, slug, hosts) {
  return String(value || "").split(",").map((candidate) => {
    const parts = candidate.trim().split(/\s+/);
    if (!parts[0]) return candidate;
    parts[0] = rewriteProxyUrl(parts[0], baseUrl, slug, hosts);
    return parts.join(" ");
  }).join(", ");
}
function proxyCookiePrefix(domain) {
  let hash = 2166136261;
  for (const char of String(domain).toLowerCase()) {
    hash ^= char.charCodeAt(0);
    hash = Math.imul(hash, 16777619);
  }
  return "__sgh_" + (hash >>> 0).toString(16) + "__";
}
function cookieDomainScopes(host) {
  const parts = String(host).toLowerCase().split(".").filter(Boolean);
  const scopes = [];
  for (let i = 0; i < parts.length - 1; i++) scopes.push(parts.slice(i).join("."));
  return scopes;
}
function cookiesForUpstream(request, targetHost) {
  const raw = request.headers.get("cookie") || "";
  if (!raw) return "";
  const scopes = cookieDomainScopes(targetHost);
  const output = [];
  for (const part of raw.split(/;\s*/)) {
    const index = part.indexOf("=");
    if (index <= 0) continue;
    const name = part.slice(0, index);
    const scope = scopes.find((domain) => name.startsWith(proxyCookiePrefix(domain)));
    if (!scope) continue;
    output.push(name.slice(proxyCookiePrefix(scope).length) + part.slice(index));
  }
  return output.join("; ");
}
function rewriteProxySetCookie(cookie, responseHost, proxyPath, hosts) {
  const parts = String(cookie).split(";");
  const first = parts.shift() || "";
  const equals = first.indexOf("=");
  if (equals <= 0) return null;
  const originalName = first.slice(0, equals).trim();
  const value = first.slice(equals + 1).trim();
  let domain = responseHost.toLowerCase();
  const attributes = [];
  for (const raw of parts) {
    const attribute = raw.trim();
    if (!attribute) continue;
    const split = attribute.indexOf("=");
    const key = (split < 0 ? attribute : attribute.slice(0, split)).trim().toLowerCase();
    const attributeValue = split < 0 ? "" : attribute.slice(split + 1).trim();
    if (key === "domain") {
      const candidate = attributeValue.replace(/^\./, "").toLowerCase();
      if (!candidate || !(responseHost === candidate || responseHost.endsWith("." + candidate))) return null;
      domain = candidate;
      continue;
    }
    if (key === "path") continue;
    attributes.push(attribute);
  }
  try {
    if (!hostAllowed(new URL("https://" + domain), hosts)) return null;
  } catch { return null; }
  attributes.push("Path=" + proxyPath);
  if (!attributes.some((attribute) => /^secure$/i.test(attribute))) attributes.push("Secure");
  return proxyCookiePrefix(domain) + originalName + "=" + value + "; " + attributes.join("; ");
}
function readProxySetCookies(headers, host) {
  let cookies = [];
  if (typeof headers.getSetCookie === "function") cookies = headers.getSetCookie();
  else {
    const value = headers.get("set-cookie");
    if (value) cookies = [value];
  }
  return cookies.map((cookie) => ({ cookie, host }));
}
function appendProxyCookies(outputHeaders, upstreamHeaders, targetHost, proxyPath, hosts, earlierCookies = []) {
  const cookies = [...earlierCookies, ...readProxySetCookies(upstreamHeaders, targetHost)];
  for (const item of cookies) {
    const rewritten = rewriteProxySetCookie(item.cookie, item.host, proxyPath, hosts);
    if (rewritten) outputHeaders.append("Set-Cookie", rewritten);
  }
}
function originalPageFromReferer(request, requestUrl, proxyPath, hosts, fallbackUrl) {
  try {
    const referer = new URL(request.headers.get("referer") || "");
    let forwardedOrigin = "";
    const forwardedHost = cleanString(request.headers.get("x-forwarded-host"), 255);
    const forwardedProto = cleanString(request.headers.get("x-forwarded-proto"), 10).toLowerCase();
    if (forwardedHost && (forwardedProto === "https" || forwardedProto === "http")) {
      try {
        const parsed = new URL(forwardedProto + "://" + forwardedHost);
        if (!parsed.username && !parsed.password && parsed.pathname === "/" && !parsed.search && !parsed.hash) {
          forwardedOrigin = parsed.origin;
        }
      } catch {}
    }
    const validProxyOrigin = referer.origin === requestUrl.origin || (forwardedOrigin && referer.origin === forwardedOrigin);
    if (validProxyOrigin && referer.pathname === proxyPath) {
      const raw = referer.searchParams.get("url");
      const page = proxyTargetUrl(raw, true);
      if (page && hostAllowed(page, hosts)) return page;
    }
  } catch {}
  return fallbackUrl ? proxyTargetUrl(fallbackUrl, true) : null;
}

async function proxyWebSocket(request, target, hosts, headers) {
  headers.set("Upgrade", "websocket");
  const protocols = request.headers.get("sec-websocket-protocol");
  if (protocols) headers.set("Sec-WebSocket-Protocol", protocols);
  let upstream;
  try {
    upstream = await fetch(target.href, { headers, redirect: "manual" });
  } catch (error) {
    console.warn("WebSocket upstream handshake failed:", error?.message || error);
    return text("游戏服务器 WebSocket 连接失败，请尝试原站入口", 502);
  }
  if (upstream.status !== 101 || !upstream.webSocket) {
    try { await upstream.body?.cancel(); } catch {}
    return text("上游游戏服务器不接受 WebSocket 连接", 502);
  }
  const pair = new WebSocketPair();
  const client = pair[0];
  const server = pair[1];
  const remote = upstream.webSocket;
  server.binaryType = "arraybuffer";
  remote.binaryType = "arraybuffer";
  server.accept({ allowHalfOpen: true });
  remote.accept({ allowHalfOpen: true });
  const forward = (from, to) => {
    from.addEventListener("message", (event) => {
      if (to.readyState !== WebSocket.OPEN) return;
      try { to.send(event.data); } catch { try { to.close(1011, "Proxy forwarding failed"); } catch {} }
    });
    from.addEventListener("close", (event) => {
      if (to.readyState === WebSocket.OPEN || to.readyState === WebSocket.CONNECTING) {
        try {
          const code = event.code >= 1000 && event.code < 5000 && ![1004,1005,1006,1015].includes(event.code) ? event.code : 1000;
          to.close(code);
        } catch { try { to.close(); } catch {} }
      }
    });
    from.addEventListener("error", () => {
      try { if (to.readyState === WebSocket.OPEN) to.close(1011, "Upstream connection error"); } catch {}
    });
  };
  forward(server, remote);
  forward(remote, server);
  const responseHeaders = new Headers();
  const selectedProtocol = upstream.headers.get("sec-websocket-protocol");
  if (selectedProtocol) responseHeaders.set("Sec-WebSocket-Protocol", selectedProtocol);
  return new Response(null, { status: 101, webSocket: client, headers: responseHeaders });
}

function sourceProxyBrowserBootstrap(config) {
  const hosts = config.hosts || [];
  const base = config.base;
  const slug = config.slug;
  const proxyPath = slug === "steam" ? "/api/steam/page" : "/api/source-proxy/" + encodeURIComponent(slug);
  const allowed = (value) => {
    try {
      const target = new URL(value, base);
      return ["http:", "https:", "ws:", "wss:"].includes(target.protocol) &&
        hosts.some((host) => target.hostname === host || target.hostname.endsWith("." + host));
    } catch { return false; }
  };
  const toHttpUrl = (value) => {
    const target = new URL(value, base);
    if (target.protocol === "ws:") target.protocol = "http:";
    if (target.protocol === "wss:") target.protocol = "https:";
    return target.href;
  };
  const route = (value) => proxyPath + "?url=" + encodeURIComponent(toHttpUrl(value));
  const cookiePrefix = (domain) => {
    let hash = 2166136261;
    for (const char of String(domain).toLowerCase()) {
      hash ^= char.charCodeAt(0);
      hash = Math.imul(hash, 16777619);
    }
    return "__sgh_" + (hash >>> 0).toString(16) + "__";
  };
  const hostScopes = (hostname) => {
    const parts = String(hostname).toLowerCase().split(".").filter(Boolean);
    const scopes = [];
    for (let i = 0; i < parts.length - 1; i++) scopes.push(parts.slice(i).join("."));
    return scopes;
  };
  // Keep upstream cookies in the browser, but namespace them by the original host.
  try {
    const descriptor = Object.getOwnPropertyDescriptor(Document.prototype, "cookie");
    if (slug !== "steam" && descriptor && descriptor.get && descriptor.set && !window.__steamGameHubCookieProxy) {
      const scopes = hostScopes(new URL(base).hostname);
      Object.defineProperty(Document.prototype, "cookie", {
        configurable: true,
        enumerable: descriptor.enumerable,
        get() {
          const raw = descriptor.get.call(this);
          return raw.split(/;\s*/).map((part) => {
            const index = part.indexOf("=");
            if (index <= 0) return "";
            const name = part.slice(0, index);
            const scope = scopes.find((domain) => name.startsWith(cookiePrefix(domain)));
            return scope ? name.slice(cookiePrefix(scope).length) + part.slice(index) : "";
          }).filter(Boolean).join("; ");
        },
        set(value) {
          const parts = String(value).split(";");
          const pair = parts.shift() || "";
          const index = pair.indexOf("=");
          if (index <= 0) return descriptor.set.call(this, value);
          let domain = new URL(base).hostname.toLowerCase();
          const attributes = [];
          for (const raw of parts) {
            const item = raw.trim();
            if (!item) continue;
            const split = item.indexOf("=");
            const key = (split < 0 ? item : item.slice(0, split)).trim().toLowerCase();
            const val = split < 0 ? "" : item.slice(split + 1).trim();
            if (key === "domain") {
              const candidate = val.replace(/^\./, "").toLowerCase();
              if (!candidate || !(domain === candidate || domain.endsWith("." + candidate)) || !hosts.some((host) => candidate === host || candidate.endsWith("." + host))) return;
              domain = candidate;
            } else if (key !== "path") attributes.push(item);
          }
          attributes.push("Path=" + proxyPath);
          if (!attributes.some((item) => /^secure$/i.test(item))) attributes.push("Secure");
          descriptor.set.call(this, cookiePrefix(domain) + pair.slice(0, index) + pair.slice(index) + "; " + attributes.join("; "));
        }
      });
      window.__steamGameHubCookieProxy = true;
    }
  } catch {}
  const originalFetch = window.fetch;
  window.fetch = function(input, init) {
    try {
      const raw = input instanceof Request ? input.url : String(input);
      if (allowed(raw)) {
        const mapped = route(raw);
        return input instanceof Request
          ? originalFetch.call(this, new Request(mapped, input), init)
          : originalFetch.call(this, mapped, init);
      }
    } catch {}
    return originalFetch.call(this, input, init);
  };
  const originalOpen = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function(method, url) {
    const args = Array.from(arguments);
    try { if (allowed(url)) args[1] = route(url); } catch {}
    return originalOpen.apply(this, args);
  };
  if (window.EventSource) {
    const NativeEventSource = window.EventSource;
    window.EventSource = function(url, options) {
      try { if (allowed(url)) url = route(url); } catch {}
      return options === undefined ? new NativeEventSource(url) : new NativeEventSource(url, options);
    };
    window.EventSource.prototype = NativeEventSource.prototype;
    Object.setPrototypeOf(window.EventSource, NativeEventSource);
  }
  const NativeWebSocket = window.WebSocket;
  window.WebSocket = function(url, protocols) {
    try {
      const target = new URL(url, base);
      if ((target.protocol === "ws:" || target.protocol === "wss:") && allowed(target.href)) {
        const mapped = new URL(route(target.href), location.href);
        mapped.protocol = location.protocol === "https:" ? "wss:" : "ws:";
        url = mapped.href;
      }
    } catch {}
    return protocols === undefined ? new NativeWebSocket(url) : new NativeWebSocket(url, protocols);
  };
  window.WebSocket.prototype = NativeWebSocket.prototype;
  Object.setPrototypeOf(window.WebSocket, NativeWebSocket);
  for (const key of ["CONNECTING", "OPEN", "CLOSING", "CLOSED"]) window.WebSocket[key] = NativeWebSocket[key];
  const NativeWorker = window.Worker;
  if (NativeWorker) {
    window.Worker = function(url, options) {
      try { if (allowed(url)) url = route(url); } catch {}
      return options === undefined ? new NativeWorker(url) : new NativeWorker(url, options);
    };
    window.Worker.prototype = NativeWorker.prototype;
    Object.setPrototypeOf(window.Worker, NativeWorker);
  }
  if (navigator.sendBeacon) {
    const originalBeacon = navigator.sendBeacon.bind(navigator);
    try {
      navigator.sendBeacon = function(url, data) {
        try { if (allowed(url)) url = route(url); } catch {}
        return originalBeacon(url, data);
      };
    } catch {}
  }
  const originalSetAttribute = Element.prototype.setAttribute;
  Element.prototype.setAttribute = function(name, value) {
    try {
      if (["href", "src", "action", "poster", "data-src", "data-original", "data-lazy-src"].includes(String(name).toLowerCase()) && allowed(value)) {
        value = route(value);
      }
    } catch {}
    return originalSetAttribute.call(this, name, value);
  };
  const patchNode = (node) => {
    if (!node || node.nodeType !== 1) return;
    const attrs = ["href", "src", "action", "poster", "data-src", "data-original", "data-lazy-src"];
    for (const attr of attrs) {
      const value = node.getAttribute(attr);
      if (value && allowed(value)) originalSetAttribute.call(node, attr, route(value));
    }
    if (node.querySelectorAll) for (const child of node.querySelectorAll("*")) patchNode(child);
  };
  try {
    new MutationObserver((records) => {
      for (const record of records) {
        if (record.type === "attributes") patchNode(record.target);
        for (const added of record.addedNodes || []) patchNode(added);
      }
    }).observe(document.documentElement, {
      subtree: true, childList: true, attributes: true,
      attributeFilter: ["href", "src", "action", "poster", "data-src", "data-original", "data-lazy-src"]
    });
  } catch {}
  const originalWindowOpen = window.open;
  window.open = function(url, ...args) {
    try { if (allowed(url)) url = route(url); } catch {}
    return originalWindowOpen.call(this, url, ...args);
  };
}

function proxyTargetUrl(raw, allowHttp = true) {
  try {
    const parsed = new URL(String(raw));
    if (parsed.protocol === "ws:") parsed.protocol = "http:";
    if (parsed.protocol === "wss:") parsed.protocol = "https:";
    return safeHttpsUrl(parsed.href, allowHttp);
  } catch { return null; }
}

async function sourceSiteProxy(request, env, slug, steam = false) {
  const requestUrl = new URL(request.url);
  const raw = requestUrl.searchParams.get("url") || "";
  if (!raw || raw.length > 4096) return text("目标地址无效", 400);
  const target = proxyTargetUrl(raw, true);
  let hosts = [];
  let sourceHomepage = "";
  if (steam) hosts = ["store.steampowered.com", "steamstatic.com"];
  else {
    if (!/^[a-z0-9-]{1,60}$/.test(slug || "")) return text("资源站标识无效", 400);
    const source = await env.DB.prepare("SELECT slug,enabled,homepage,feed_hosts_json,image_hosts_json,download_hosts_json,proxy_hosts_json FROM sources WHERE slug=?").bind(slug).first();
    if (!source || !source.enabled) return text("资源站不存在或已停用", 404);
    sourceHomepage = source.homepage;
    hosts = [...new Set([...parseJsonArray(source.feed_hosts_json), ...parseJsonArray(source.image_hosts_json), ...parseJsonArray(source.download_hosts_json), ...parseJsonArray(source.proxy_hosts_json)])];
  }
  const steamHostAllowed = (url) => url && (
    url.hostname === "store.steampowered.com" ||
    url.hostname === "steamstatic.com" ||
    url.hostname.endsWith(".steamstatic.com")
  );
  const isSteamAuthRoute = (url) => !!url && /(?:^|\/)(?:login|openid|openidlogin|account|join|register|signup|signin|logout|twofactor|mobileconf|auth|password|recover)(?:\/|$)/i.test(url.pathname);
  if (steam && (!steamHostAllowed(target) || isSteamAuthRoute(target))) {
    return text("本站已关闭 Steam 登录与账号授权代理，仅支持公开商店浏览", 403);
  }
  if (!target || !(steam ? steamHostAllowed(target) : hostAllowed(target, hosts))) return text("目标域名不在该来源的代理白名单中", 403);
  if (steam && !["GET", "HEAD"].includes(request.method)) {
    return text("Steam 代理仅支持公开页面 GET/HEAD，不支持登录、提交或账号操作", 405, { Allow: "GET, HEAD" });
  }

  const proxyPath = steam ? "/api/steam/page" : "/api/source-proxy/" + encodeURIComponent(slug);
  const originalPage = originalPageFromReferer(request, requestUrl, proxyPath, hosts, sourceHomepage || target.href);
  const upstreamHeaders = new Headers({
    Accept: request.headers.get("Accept") || "text/html,application/xhtml+xml,application/json,*/*;q=0.8",
    "User-Agent": cleanString(request.headers.get("user-agent"), 300) || "Mozilla/5.0"
  });
  // Keep the browser's client hints so Steam can serve the same page variant it would normally serve.
  for (const key of ["sec-ch-ua", "sec-ch-ua-mobile", "sec-ch-ua-platform", "sec-fetch-dest", "sec-fetch-mode", "sec-fetch-site", "sec-fetch-user"]) {
    const value = request.headers.get(key);
    if (value && value.length <= 512) upstreamHeaders.set(key, value);
  }
  if (originalPage) {
    upstreamHeaders.set("Origin", originalPage.origin);
    upstreamHeaders.set("Referer", originalPage.href);
  }
  const proxyCookie = steam ? "" : cookiesForUpstream(request, target.hostname);
  if (proxyCookie) upstreamHeaders.set("Cookie", proxyCookie);
  const isWebSocket = request.headers.get("upgrade")?.toLowerCase() === "websocket";
  if (isWebSocket) {
    if (steam) return text("Steam 公开商店代理不支持账号会话或 WebSocket 登录功能", 405);
    if (request.method !== "GET") return text("WebSocket 连接必须使用 GET", 405);
    return proxyWebSocket(request, target, hosts, upstreamHeaders);
  }
  if (!["GET", "HEAD", ...(steam ? [] : ["POST"])].includes(request.method)) {
    return text(steam ? "Steam 代理仅支持公开页面 GET/HEAD" : "代理仅支持 GET、HEAD 和 POST", 405, { Allow: steam ? "GET, HEAD" : "GET, HEAD, POST" });
  }

  for (const key of ["content-type", "accept-language", "range", "if-range", "if-none-match", "if-modified-since", "x-requested-with", "x-steam-language"]) {
    const value = request.headers.get(key);
    if (value && value.length <= 2048) upstreamHeaders.set(key, value);
  }
  let method = request.method;
  let finalUrl = target;
  let upstream;
  const redirectCookies = [];
  try {
    for (let hop = 0; hop <= 4; hop++) {
      if (!safeHttpsUrl(finalUrl.href, true) || !(steam ? (steamHostAllowed(finalUrl) && !isSteamAuthRoute(finalUrl)) : hostAllowed(finalUrl, hosts))) return text(steam ? "Steam 跳转目标不属于公开商店，或属于已关闭的登录/账号路径" : "资源站跳转到了未授权域名，已阻止", 403);
      const requestHeaders = new Headers(upstreamHeaders);
      const init = { method, headers: requestHeaders, redirect: "manual" };
      if (!["GET", "HEAD"].includes(method)) {
        init.body = request.clone().body;
        init.duplex = "half";
      }
      upstream = await fetch(finalUrl.href, init);
      if (![301,302,303,307,308].includes(upstream.status)) break;
      if (!steam) redirectCookies.push(...readProxySetCookies(upstream.headers, finalUrl.hostname));
      const location = upstream.headers.get("location");
      if (!location || hop === 4) return text("资源站重定向次数过多", 502);
      const nextUrl = new URL(location, finalUrl);
      if (!safeHttpsUrl(nextUrl.href, true) || !hostAllowed(nextUrl, hosts)) return text("资源站跳转到了未授权域名，已阻止", 403);
      if (upstream.status === 303 || ([301,302].includes(upstream.status) && method === "POST")) {
        method = "GET";
        upstreamHeaders.delete("content-type");
      }
      try { await upstream.body?.cancel(); } catch {}
      finalUrl = nextUrl;
    }
  } catch (error) {
    console.warn("Source site proxy failed:", slug || "steam", error?.message || error);
    return text("上游网站暂时无法连接，请稍后重试或使用原站直连", 502);
  }
  if (!upstream) return text("上游网站没有返回响应", 502);
  const status = upstream.status;
  const contentType = upstream.headers.get("content-type") || "application/octet-stream";
  if (request.method === "HEAD") {
    const headers = new Headers();
    for (const key of ["content-type","content-length","content-range","accept-ranges","etag","last-modified"]) {
      const value = upstream.headers.get(key); if (value) headers.set(key, value);
    }
    headers.set("cache-control", "private, no-store");
    if (!steam) appendProxyCookies(headers, upstream.headers, finalUrl.hostname, proxyPath, hosts, redirectCookies);
    return new Response(null, { status, headers });
  }
  if (/^text\/css/i.test(contentType) && status >= 200 && status < 300) {
    const cssText = await upstream.text();
    if (cssText.length > 2_000_000) return text("CSS 文件过大，已停止重写", 413);
    const proxySlug = steam ? "steam" : slug;
    const rewrittenCss = cssText
      .replace(/url\((['"]?)(.*?)\1\)/gi, (match, quote, value) => 'url("' + rewriteProxyUrl(value, finalUrl.href, proxySlug, hosts) + '")')
      .replace(/@import\s+(['"])(.*?)\1/gi, (match, quote, value) => '@import "' + rewriteProxyUrl(value, finalUrl.href, proxySlug, hosts) + '"');
    const cacheableCss = request.method === "GET" && !request.headers.has("cookie") && !request.headers.has("authorization") && !upstream.headers.has("set-cookie") && redirectCookies.length === 0;
    const cssHeaders = new Headers({ "content-type": contentType, "cache-control": cacheableCss ? "public, max-age=3600, stale-while-revalidate=86400" : "private, no-store", "x-content-type-options": "nosniff" });
    if (!steam) appendProxyCookies(cssHeaders, upstream.headers, finalUrl.hostname, proxyPath, hosts, redirectCookies);
    return new Response(rewrittenCss, { status, headers: cssHeaders });
  }
  if (/^(?:text\/html|application\/xhtml\+xml)/i.test(contentType) && status >= 200 && status < 300) {
    const proxyConfig = { hosts, base: finalUrl.href, slug: steam ? "steam" : slug };
    const proxyScript = "<script>(" + sourceProxyBrowserBootstrap.toString() + ")(" + JSON.stringify(proxyConfig).replace(/</g, "\\u003c") + ");</script>";
    const rewriter = new HTMLRewriter().on("*", {
      element(element) {
        for (const attr of ["href","src","action","poster","data-src","data-original","data-lazy-src"]) {
          const value = element.getAttribute(attr);
          if (value) element.setAttribute(attr, rewriteProxyUrl(value, finalUrl.href, steam ? "steam" : slug, hosts));
        }
        for (const attr of ["srcset","data-srcset"]) {
          const value = element.getAttribute(attr);
          if (value) element.setAttribute(attr, rewriteProxySrcset(value, finalUrl.href, steam ? "steam" : slug, hosts));
        }
        const style = element.getAttribute("style");
        if (style) element.setAttribute("style", style.replace(/url\((['"]?)(.*?)\1\)/gi, (match, quote, value) => 'url("' + rewriteProxyUrl(value, finalUrl.href, steam ? "steam" : slug, hosts) + '")'));
      }
    }).on("head", { element(element) { element.prepend(proxyScript, { html: true }); } });
    const headers = new Headers({ "content-type": contentType, "cache-control": "no-store", "x-content-type-options": "nosniff" });
    if (!steam) appendProxyCookies(headers, upstream.headers, finalUrl.hostname, proxyPath, hosts, redirectCookies);
    return rewriter.transform(new Response(upstream.body, { status, headers }));
  }
  const headers = new Headers();
  for (const key of ["content-type","content-length","content-range","accept-ranges","etag","last-modified","content-disposition"]) {
    const value = upstream.headers.get(key); if (value) headers.set(key, value);
  }
  if (steam && /\/client\/installer\/SteamSetup\.exe$/i.test(finalUrl.pathname) && !headers.has("content-disposition")) {
    headers.set("content-disposition", 'attachment; filename="SteamSetup.exe"');
  }
  const staticAsset = /^(?:image\/|font\/|audio\/|video\/|text\/javascript|application\/(?:javascript|wasm|x-font|font-))/i.test(contentType);
  const cacheableAsset = staticAsset && request.method === "GET" && status === 200 &&
    !request.headers.has("cookie") && !request.headers.has("authorization") &&
    !upstream.headers.has("set-cookie") && redirectCookies.length === 0;
  headers.set("cache-control", cacheableAsset ? "public, max-age=86400, stale-while-revalidate=604800" : "private, no-store");
  headers.set("x-content-type-options", "nosniff");
  if (!steam) appendProxyCookies(headers, upstream.headers, finalUrl.hostname, proxyPath, hosts, redirectCookies);
  return new Response(upstream.body, { status, headers });
}
async function steamImageProxy(request, ctx) {
  const raw = new URL(request.url).searchParams.get("url") || "";
  if (!raw || raw.length > 2048) return text("Steam 图片地址无效", 400);
  const target = safeHttpsUrl(raw);
  const hosts = ["steamstatic.com"];
  if (!target || !hostAllowed(target, hosts) || !/^\/(?:steam|public|store_item_assets)\//i.test(target.pathname)) {
    return text("图片地址不在 Steam CDN 白名单中", 403);
  }
  const cacheKey = new Request(`https://cache.local/api/steam/image?url=${encodeURIComponent(target.href)}`);
  const cached = await caches.default.match(cacheKey);
  if (cached) return cached;
  try {
    const upstream = await fetchAllowlisted(target.href, hosts, { Accept: "image/avif,image/webp,image/*,*/*;q=0.8" });
    if (!upstream.ok) return text("Steam 图片暂时不可用", 502);
    const type = upstream.headers.get("content-type") || "application/octet-stream";
    if (!type.startsWith("image/")) return text("Steam CDN 返回的不是图片", 415);
    const response = new Response(upstream.body, { status: 200, headers: {
      "content-type": type, "cache-control": "public, max-age=86400", "x-content-type-options": "nosniff"
    }});
    ctx.waitUntil(caches.default.put(cacheKey, response.clone()));
    return response;
  } catch (error) {
    return text("Steam 图片代理暂时不可用", 502);
  }
}

async function steamStoreSearch(request, env, ctx) {
  const url = new URL(request.url);
  const query = cleanString(url.searchParams.get("q"), 100);
  if (!query) return json({ items: [], total: 0, query: "" });
  const cacheKey = new Request(`https://cache.local/api/steam/search?q=${encodeURIComponent(query.toLowerCase())}`);
  const cached = await caches.default.match(cacheKey);
  if (cached) return cached;
  const upstreamUrl = new URL("https://store.steampowered.com/api/storesearch/");
  upstreamUrl.search = new URLSearchParams({ term: query, l: "schinese", cc: "cn" }).toString();
  try {
    const upstream = await fetch(upstreamUrl, {
      headers: { Accept: "application/json", "User-Agent": "SteamGameHub/1.0 (+game discovery)" },
      redirect: "follow"
    });
    if (!upstream.ok) return json({ error: `Steam 商店搜索暂不可用（HTTP ${upstream.status}）` }, 502);
    const data = await upstream.json();
    const items = (Array.isArray(data.items) ? data.items : []).slice(0, 30).map((item) => ({
      id: Number(item.id),
      title: cleanString(item.name, 200),
      cover: safeHttpsUrl(item.tiny_image) ? `/api/steam/image?url=${encodeURIComponent(safeHttpsUrl(item.tiny_image).href)}` : null,
      price: cleanString(item.price?.final_formatted || "", 60),
      store_url: `https://store.steampowered.com/app/${Number(item.id)}/`
    })).filter((item) => Number.isSafeInteger(item.id) && item.id > 0 && item.title);
    const response = json({ items, total: Number(data.total || items.length), query }, 200, { "cache-control": "public, max-age=300" });
    ctx.waitUntil(caches.default.put(cacheKey, response.clone()));
    return response;
  } catch (error) {
    console.warn("Steam Store search proxy failed:", error?.message || error);
    return json({ error: "暂时无法从服务器连接 Steam 商店搜索接口，请稍后重试" }, 502);
  }
}

async function upsertSource(env, s) {
  const slug = cleanString(s.slug, 50).toLowerCase();
  if (!/^[a-z0-9][a-z0-9-]*$/.test(slug)) throw new Error(`来源 slug 无效：${slug}`);
  const homepage = safeHttpsUrl(s.homepage);
  if (!homepage) throw new Error(`来源 ${slug} 的 homepage 必须是 HTTPS 公网地址`);
  const imageHosts = [...new Set((s.image_hosts || [homepage.hostname]).map(x => String(x).toLowerCase().trim()).filter(Boolean))];
  const downloadHosts = [...new Set((s.download_hosts || []).map(x => String(x).toLowerCase().trim()).filter(Boolean))];
  const feedHosts = [...new Set((s.feed_hosts || [homepage.hostname]).map(x => String(x).toLowerCase().trim()).filter(Boolean))];
  const proxyHosts = [...new Set((s.proxy_hosts || []).map(x => String(x).toLowerCase().trim()).filter(x => /^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/.test(x)))];
  const feedUrl = s.feed_url ? safeHttpsUrl(s.feed_url) : null;
  if (s.feed_url && (!feedUrl || !hostAllowed(feedUrl, feedHosts))) throw new Error(`来源 ${slug} 的 feed_url 不在 feed_hosts 白名单中`);
  const referer = s.request_referer ? safeHttpsUrl(s.request_referer) : null;
  if (s.request_referer && (!referer || !hostAllowed(referer, [homepage.hostname]))) throw new Error(`来源 ${slug} 的 request_referer 必须属于来源首页域名`);
  const imageReferer = s.image_referer ? safeHttpsUrl(s.image_referer) : null;
  if (s.image_referer && (!imageReferer || !hostAllowed(imageReferer, [homepage.hostname]))) throw new Error(`来源 ${slug} 的 image_referer 必须属于来源首页域名`);
  const format = ["rss", "json", "html"].includes(s.feed_format) ? s.feed_format : null;
  if (feedUrl && !format) throw new Error(`来源 ${slug} 设置 feed_url 时，feed_format 必须是 json、rss 或 html`);
  const htmlSelectors = s.html_selectors && typeof s.html_selectors === "object" ? s.html_selectors : {};
  await env.DB.prepare(`INSERT INTO sources (slug,name,homepage,kind,enabled,feed_url,feed_format,html_selectors_json,download_links_authorized,feed_hosts_json,image_hosts_json,image_referer,download_hosts_json,proxy_hosts_json,request_referer,updated_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,CURRENT_TIMESTAMP)
    ON CONFLICT(slug) DO UPDATE SET name=excluded.name, homepage=excluded.homepage, kind=excluded.kind, enabled=excluded.enabled,
    feed_url=excluded.feed_url, feed_format=excluded.feed_format, html_selectors_json=excluded.html_selectors_json,
    download_links_authorized=excluded.download_links_authorized, feed_hosts_json=excluded.feed_hosts_json,
    image_hosts_json=excluded.image_hosts_json, image_referer=excluded.image_referer, download_hosts_json=excluded.download_hosts_json, proxy_hosts_json=excluded.proxy_hosts_json, request_referer=excluded.request_referer, updated_at=CURRENT_TIMESTAMP`)
    .bind(slug, cleanString(s.name, 100) || slug, homepage.href, cleanString(s.kind, 20) || "pc", s.enabled ? 1 : 0,
      feedUrl?.href || null, format, JSON.stringify(htmlSelectors), s.download_links_authorized ? 1 : 0,
      JSON.stringify(feedHosts), JSON.stringify(imageHosts), imageReferer?.href || null, JSON.stringify(downloadHosts), JSON.stringify(proxyHosts), referer?.href || null).run();
}

async function importGames(env, items) {
  let imported = 0;
  let skippedDownloads = 0;
  for (const item of items) {
    const itemSources = Array.isArray(item.sources) ? item.sources : (item.source_slug ? [{ slug: item.source_slug, source_url: item.source_url || item.play_url || "" }] : []);
    const byrutSourceItem = itemSources.find((sourceItem) => cleanString(sourceItem.slug, 50).toLowerCase() === "byrut");
    const sourceUrl = safeHttpsUrl(item.source_url || byrutSourceItem?.source_url || "", true);
    const byrutSource = await getSource(env, "byrut");
    if (!byrutSource || !byrutSource.enabled || !sourceUrl ||
        !hostAllowed(sourceUrl, parseJsonArray(byrutSource.feed_hosts_json)) ||
        !isLikelyDetailUrl("byrut", sourceUrl.href)) continue;
    const title = cleanString(item.title, 200);
    if (!title) continue;
    const titleEn = cleanString(item.title_en, 200);
    const existingSourceGame = await env.DB.prepare("SELECT g.slug FROM game_sources gs JOIN games g ON g.id=gs.game_id WHERE gs.source_slug='byrut' AND gs.source_url=? LIMIT 1").bind(sourceUrl.href).first();
    const slug = cleanString(existingSourceGame?.slug, 80) || cleanString(item.slug, 80) || stableSlug(title, titleEn);
    const platforms = Array.isArray(item.platforms) && item.platforms.length
      ? item.platforms
      : inferGamePlatforms(item, item.source_slug, item.catalog_url || item.source_url);
    const type = normalizeImportedGameType(item.game_type, platforms);
    const rawCoverUrl = item.cover_url ? safeHttpsUrl(item.cover_url) : null;
    const coverSourceSlug = cleanString(item.cover_source_slug || item.source_slug, 50).toLowerCase() || null;
    const coverSource = coverSourceSlug ? await getSource(env, coverSourceSlug) : null;
    const coverUrl = rawCoverUrl && hostAllowed(rawCoverUrl, parseJsonArray(coverSource?.image_hosts_json)) ? rawCoverUrl : null;
    await env.DB.prepare(`INSERT INTO games (slug,title,title_en,description,instructions,cover_url,cover_source_slug,category,game_type,play_url,embed_allowed,status,updated_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?, 'published',CURRENT_TIMESTAMP)
      ON CONFLICT(slug) DO UPDATE SET title=CASE WHEN excluded.title!='' THEN excluded.title ELSE games.title END,title_en=COALESCE(NULLIF(excluded.title_en,''),games.title_en),description=COALESCE(NULLIF(excluded.description,''),games.description),instructions=COALESCE(NULLIF(excluded.instructions,''),games.instructions),cover_url=COALESCE(excluded.cover_url,games.cover_url),
      cover_source_slug=COALESCE(excluded.cover_source_slug,games.cover_source_slug),category=CASE WHEN excluded.category!='未分类' THEN excluded.category ELSE games.category END,game_type=CASE WHEN games.game_type IN ('online','retro') THEN games.game_type ELSE excluded.game_type END,play_url=COALESCE(excluded.play_url,games.play_url),
      embed_allowed=MAX(games.embed_allowed,excluded.embed_allowed),status='published',updated_at=CURRENT_TIMESTAMP`)
      .bind(slug, title, titleEn, cleanString(item.description, 5000), cleanString(item.instructions, 2000), coverUrl?.href || null, coverSourceSlug,
        (item.game_type === "mobile" ? "手机游戏" : (cleanString(item.category, 60) || "未分类")), type,
        normalizePlayUrl(item.play_url), item.embed_allowed ? 1 : 0).run();
    const game = await env.DB.prepare("SELECT id FROM games WHERE slug=?").bind(slug).first();
    if (!game) continue;
    // Reuse the platform evidence used to classify the game record above.
    const rawTags = Array.isArray(item.tags) ? item.tags : parseTags(item.tags);
    const fileText = [item.file_name,item.filename,item.file_type,item.mime_type,item.download_url,item.file_url,item.apk_url,item.file_hints,item.archive_contents,item.inner_files,item.file_list,
      ...(Array.isArray(item.downloads)?item.downloads.flatMap(d=>[d.file_name,d.filename,d.mime_type,d.url,d.file_url,d.file_hints,d.archive_contents]):[])].filter(Boolean).join(" ").toLowerCase();
    const fileTokens = fileText.split(/\s+/).map(value => value.split(/[?#]/)[0]);
    const formatTags = ["apk","xapk","apkm","apks","obb","zip","7z","rar","iso"].filter(ext => fileTokens.some(value => value.endsWith("." + ext))).map(ext => ext.toUpperCase());
    if (/application\/vnd\.android\.package-archive/i.test(fileText) && !formatTags.includes("APK")) formatTags.push("APK");
    const tags = parseTags(platforms.includes("mobile") ? [...rawTags, "手机游戏", "Android", ...formatTags] : [...rawTags, ...formatTags]);
    if (platforms.includes("mobile") && !platforms.includes("pc")) {
      await env.DB.prepare("DELETE FROM game_platforms WHERE game_id=? AND platform='pc'").bind(game.id).run();
    }
    for (const platform of platforms) {
      await env.DB.prepare("INSERT OR IGNORE INTO game_platforms(game_id,platform,source_slug) VALUES (?,?,?)")
        .bind(game.id, platform, cleanString(item.source_slug, 50).toLowerCase() || null).run();
    }
    for (const tag of tags) {
      await env.DB.prepare("INSERT OR IGNORE INTO tags(name) VALUES (?)").bind(tag).run();
      const tagRow = await env.DB.prepare("SELECT id FROM tags WHERE name=?").bind(tag).first();
      if (tagRow) await env.DB.prepare("INSERT OR IGNORE INTO game_tags(game_id,tag_id) VALUES (?,?)").bind(game.id, tagRow.id).run();
    }

    const sourceItems = itemSources.filter((sourceItem) => cleanString(sourceItem.slug, 50).toLowerCase() === "byrut");
    const gameSourceIds = new Map();
    for (const sourceItem of sourceItems) {
      const sourceSlug = cleanString(sourceItem.slug, 50).toLowerCase();
      if (!sourceSlug) continue;
      const source = await getSource(env, sourceSlug);
      if (!source || !source.enabled || sourceSlug !== "byrut") continue;
      const sourceUrl = safeHttpsUrl(sourceItem.source_url || source.homepage, true);
      if (!sourceUrl) continue;
      await env.DB.prepare(`INSERT INTO game_sources(game_id,source_slug,source_url,source_item_id,updated_at) VALUES (?,?,?,?,CURRENT_TIMESTAMP)
        ON CONFLICT(source_slug,source_url) DO UPDATE SET game_id=excluded.game_id,source_item_id=excluded.source_item_id,updated_at=CURRENT_TIMESTAMP`)
        .bind(game.id, sourceSlug, sourceUrl.href, cleanString(sourceItem.source_item_id, 200) || null).run();
      const gs = await env.DB.prepare("SELECT id FROM game_sources WHERE source_slug=? AND source_url=?").bind(sourceSlug, sourceUrl.href).first();
      if (gs) gameSourceIds.set(sourceSlug, gs.id);
    }
    for (const download of (Array.isArray(item.downloads) ? item.downloads : [])) {
      if (download.authorized !== true) { skippedDownloads++; continue; }
      const sourceSlug = cleanString(download.source_slug || item.source_slug, 50).toLowerCase();
      const source = await getSource(env, sourceSlug);
      const allowedHosts = source ? getSourceDownloadHosts(sourceSlug, parseJsonArray(source.feed_hosts_json), parseJsonArray(source.download_hosts_json)) : [];
      const normalizedDownload = source ? normalizeDownloadTarget(sourceSlug, download.url, source.homepage, allowedHosts, download.label || download.file_name) : null;
      if (!source || !sourceAllowsDownloadLinks(sourceSlug, source.download_links_authorized) || !normalizedDownload) { skippedDownloads++; continue; }
      let gameSourceId = gameSourceIds.get(sourceSlug);
      if (!gameSourceId) {
        await env.DB.prepare(`INSERT INTO game_sources(game_id,source_slug,source_url) VALUES (?,?,?) ON CONFLICT(source_slug,source_url) DO UPDATE SET game_id=excluded.game_id`)
          .bind(game.id, sourceSlug, source.homepage).run();
        const gs = await env.DB.prepare("SELECT id FROM game_sources WHERE source_slug=? AND source_url=?").bind(sourceSlug, source.homepage).first();
        gameSourceId = gs?.id;
      }
      if (!gameSourceId) { skippedDownloads++; continue; }
      const rawHash = cleanString(download.sha256, 64).replace(/^sha256[:\s]*/i, "").toLowerCase();
      const sha256 = /^[a-f0-9]{64}$/.test(rawHash) ? rawHash : null;
      await env.DB.prepare(`INSERT INTO downloads(game_source_id,upstream_url,file_name,mime_type,size_bytes,version,platform,architecture,sha256,package_name,is_authorized,status,updated_at)
        VALUES (?,?,?,?,?,?,?,?,?,?,1,'active',CURRENT_TIMESTAMP)
        ON CONFLICT(game_source_id,upstream_url) DO UPDATE SET file_name=excluded.file_name,mime_type=excluded.mime_type,size_bytes=excluded.size_bytes,version=excluded.version,platform=excluded.platform,architecture=excluded.architecture,sha256=excluded.sha256,package_name=excluded.package_name,is_authorized=1,status='active',updated_at=CURRENT_TIMESTAMP
        WHERE downloads.file_name IS NOT excluded.file_name OR downloads.mime_type IS NOT excluded.mime_type OR downloads.size_bytes IS NOT excluded.size_bytes OR downloads.version IS NOT excluded.version OR downloads.platform IS NOT excluded.platform OR downloads.architecture IS NOT excluded.architecture OR downloads.sha256 IS NOT excluded.sha256 OR downloads.package_name IS NOT excluded.package_name OR downloads.is_authorized<>1 OR downloads.status<>'active'`)
        .bind(gameSourceId, normalizedDownload.url, safeFilename(download.file_name || `${title}.${normalizedDownload.type === "torrent" || normalizedDownload.type === "magnet" ? "torrent" : "zip"}`), cleanString(download.mime_type, 100) || (normalizedDownload.type === "torrent" || normalizedDownload.type === "magnet" ? "application/x-bittorrent" : "application/octet-stream"), Number.isFinite(Number(download.size_bytes)) ? Number(download.size_bytes) : null, cleanString(download.version, 64) || null, cleanString(download.platform, 32) || null, cleanString(download.architecture, 32) || null, sha256, cleanString(download.package_name, 160) || null).run();
    }
    imported++;
  }
  return { imported, skippedDownloads };
}


const STARTER_GAMES = [
  { title:"赛博朋克 2077", title_en:"Cyberpunk 2077", description:"开放世界科幻角色扮演游戏。", cover_url:"https://cdn.akamai.steamstatic.com/steam/apps/1091500/header.jpg", cover_source_slug:"byrut", category:"动作", game_type:"pc", tags:["动作","RPG","开放世界","科幻"], sources:[{slug:"steam",source_url:"https://store.steampowered.com/app/1091500/"}] },
  { title:"艾尔登法环", title_en:"Elden Ring", description:"开放世界动作角色扮演游戏。", cover_url:"https://cdn.akamai.steamstatic.com/steam/apps/1245620/header.jpg", cover_source_slug:"byrut", category:"动作", game_type:"pc", tags:["动作","RPG","开放世界","魂类"], sources:[{slug:"steam",source_url:"https://store.steampowered.com/app/1245620/"}] },
  { title:"星露谷物语", title_en:"Stardew Valley", description:"像素风农场经营与生活模拟游戏。", cover_url:"https://cdn.akamai.steamstatic.com/steam/apps/413150/header.jpg", cover_source_slug:"byrut", category:"模拟经营", game_type:"pc", tags:["模拟","经营","农场","像素"], sources:[{slug:"steam",source_url:"https://store.steampowered.com/app/413150/"}] },
  { title:"空洞骑士", title_en:"Hollow Knight", description:"手绘风格动作冒险与类银河恶魔城游戏。", cover_url:"https://cdn.akamai.steamstatic.com/steam/apps/367520/header.jpg", cover_source_slug:"byrut", category:"冒险", game_type:"pc", tags:["冒险","独立","动作","类银河恶魔城"], sources:[{slug:"steam",source_url:"https://store.steampowered.com/app/367520/"}] },
  { title:"水果忍者", title_en:"Fruit Ninja", description:"切水果休闲网页游戏。", instructions:"鼠标左键或触屏拖动切开水果，尽量连续切中多个水果；避免切到炸弹。具体规则以当前游戏内提示为准。", cover_url:"https://cdn.akamai.steamstatic.com/steam/apps/40300/header.jpg", cover_source_slug:"byrut", category:"休闲", game_type:"online", play_url:"https://fn.heheda.top/", embed_allowed:true, tags:["休闲","动作","在线小游戏"], sources:[{slug:"fruit-ninja-web",source_url:"https://fn.heheda.top/"}] },
  { title:"贪吃蛇", title_en:"Slither.io", description:"多人在线贪吃蛇游戏。", instructions:"移动鼠标控制蛇的方向；按住鼠标左键或空格键加速。加速会消耗体积，注意避开其他蛇。按键以当前版本提示为准。", category:"休闲", game_type:"online", play_url:"https://slither.com/io", embed_allowed:true, tags:["休闲","多人","在线小游戏"], sources:[{slug:"slither",source_url:"https://slither.com/io"}] },
  { title:"慢速公路", title_en:"Slow Roads", description:"轻松驾驶与探索的浏览器游戏。", instructions:"键盘方向键或 WASD 控制车辆；具体加速、制动和转向键以游戏内 Controls 设置为准。", category:"驾驶", game_type:"online", play_url:"https://slowroads.io/#O0-3bce3a51@2", embed_allowed:false, tags:["驾驶","模拟","休闲","在线小游戏"], sources:[{slug:"slowroads",source_url:"https://slowroads.io/#O0-3bce3a51@2"}] },
  { title:"反恐精英 1.6", title_en:"Counter-Strike 1.6", description:"经典第一人称多人射击游戏的浏览器入口。", instructions:"W/A/S/D 移动；鼠标瞄准和射击；R 换弹；Space 跳跃；1/2 切换武器；E 使用/交互。服务器或游戏模式可能更改按键。", cover_url:"https://cdn.akamai.steamstatic.com/steam/apps/10/header.jpg", cover_source_slug:"byrut", category:"射击", game_type:"online", play_url:"https://play-cs.com/", embed_allowed:true, tags:["射击","FPS","多人","在线游戏"], sources:[{slug:"play-cs",source_url:"https://play-cs.com/"}] },
  { title:"魂斗罗", title_en:"Contra", description:"经典 FC 横版动作射击游戏。", instructions:"方向键移动；模拟器的 A/B 按钮分别执行游戏设定的攻击和跳跃操作；Enter 通常用于开始/暂停。实际键位以模拟器屏幕上的按键提示为准。", cover_url:"https://cdn.akamai.steamstatic.com/steam/apps/1018020/header.jpg", cover_source_slug:"byrut", category:"怀旧", game_type:"retro", play_url:"https://www.yikm.net/", embed_allowed:true, tags:["怀旧","街机","动作","射击"], sources:[{slug:"yikm",source_url:"https://www.yikm.net/"},{slug:"emu666",source_url:"https://www.emu666.com/game/contra"}] },
  { title:"超级马里奥", title_en:"Super Mario", description:"经典 FC 平台跳跃游戏。", instructions:"方向键左右移动；模拟器的 A/B 按钮执行游戏设定的跳跃或加速动作；Enter 通常用于开始/暂停。实际键位以模拟器屏幕上的按键提示为准。", category:"怀旧", game_type:"retro", play_url:"https://www.yikm.net/", embed_allowed:true, tags:["怀旧","FC","平台跳跃"], sources:[{slug:"yikm",source_url:"https://www.yikm.net/"},{slug:"emu666",source_url:"https://www.emu666.com/game/super-mario-bros-3"}] },
  { title:"传送门 2", title_en:"Portal 2", description:"以传送门解谜机制为核心的第一人称解谜游戏。", cover_url:"https://cdn.akamai.steamstatic.com/steam/apps/620/header.jpg", cover_source_slug:"byrut", category:"解谜", game_type:"pc", tags:["解谜","单人","合作","科幻"], sources:[{slug:"steam",source_url:"https://store.steampowered.com/app/620/"}] },
  { title:"求生之路 2", title_en:"Left 4 Dead 2", description:"合作对抗感染者的经典第一人称射击游戏。", cover_url:"https://cdn.akamai.steamstatic.com/steam/apps/550/header.jpg", cover_source_slug:"byrut", category:"射击", game_type:"pc", tags:["射击","合作","僵尸","多人"], sources:[{slug:"steam",source_url:"https://store.steampowered.com/app/550/"}] },
  { title:"泰拉瑞亚", title_en:"Terraria", description:"融合探索、建造、战斗与冒险的 2D 沙盒游戏。", cover_url:"https://cdn.akamai.steamstatic.com/steam/apps/105600/header.jpg", cover_source_slug:"byrut", category:"沙盒", game_type:"pc", tags:["沙盒","生存","建造","像素"], sources:[{slug:"steam",source_url:"https://store.steampowered.com/app/105600/"}] },
  { title:"巫师 3：狂猎", title_en:"The Witcher 3: Wild Hunt", description:"以广阔奇幻世界和剧情任务著称的开放世界角色扮演游戏。", cover_url:"https://cdn.akamai.steamstatic.com/steam/apps/292030/header.jpg", cover_source_slug:"byrut", category:"角色扮演", game_type:"pc", tags:["RPG","开放世界","奇幻","剧情"], sources:[{slug:"steam",source_url:"https://store.steampowered.com/app/292030/"}] },
  { title:"哈迪斯", title_en:"Hades", description:"希腊神话题材的动作 roguelike 地牢冒险游戏。", cover_url:"https://cdn.akamai.steamstatic.com/steam/apps/1145360/header.jpg", cover_source_slug:"byrut", category:"动作", game_type:"pc", tags:["动作","Roguelike","地牢","独立"], sources:[{slug:"steam",source_url:"https://store.steampowered.com/app/1145360/"}] },
  { title:"蔚蓝", title_en:"Celeste", description:"以精准操作和登山旅程为主题的平台跳跃游戏。", cover_url:"https://cdn.akamai.steamstatic.com/steam/apps/504230/header.jpg", cover_source_slug:"byrut", category:"平台跳跃", game_type:"pc", tags:["平台跳跃","独立","像素","挑战"], sources:[{slug:"steam",source_url:"https://store.steampowered.com/app/504230/"}] },
  { title:"死亡细胞", title_en:"Dead Cells", description:"融合类银河恶魔城探索与 roguelite 战斗的动作游戏。", cover_url:"https://cdn.akamai.steamstatic.com/steam/apps/588650/header.jpg", cover_source_slug:"byrut", category:"动作", game_type:"pc", tags:["动作","Roguelite","独立","类银河恶魔城"], sources:[{slug:"steam",source_url:"https://store.steampowered.com/app/588650/"}] },
  { title:"深海迷航", title_en:"Subnautica", description:"在外星海洋中探索、建造和生存的冒险游戏。", cover_url:"https://cdn.akamai.steamstatic.com/steam/apps/264710/header.jpg", cover_source_slug:"byrut", category:"生存", game_type:"pc", tags:["生存","探索","建造","海洋"], sources:[{slug:"steam",source_url:"https://store.steampowered.com/app/264710/"}] },
  { title:"欧洲卡车模拟 2", title_en:"Euro Truck Simulator 2", description:"驾驶卡车穿越欧洲公路并经营运输公司的模拟游戏。", cover_url:"https://cdn.akamai.steamstatic.com/steam/apps/227300/header.jpg", cover_source_slug:"byrut", category:"模拟", game_type:"pc", tags:["模拟","驾驶","卡车","经营"], sources:[{slug:"steam",source_url:"https://store.steampowered.com/app/227300/"}] },
  { title:"饥荒", title_en:"Don't Starve", description:"独特美术风格的荒野生存与探索游戏。", cover_url:"https://cdn.akamai.steamstatic.com/steam/apps/219740/header.jpg", cover_source_slug:"byrut", category:"生存", game_type:"pc", tags:["生存","冒险","制作","独立"], sources:[{slug:"steam",source_url:"https://store.steampowered.com/app/219740/"}] },
  { title:"Among Us", title_en:"Among Us", description:"支持多人联机的社交推理与团队合作游戏。", cover_url:"https://cdn.akamai.steamstatic.com/steam/apps/945360/header.jpg", cover_source_slug:"byrut", category:"派对", game_type:"pc", tags:["多人","社交推理","派对","合作"], sources:[{slug:"steam",source_url:"https://store.steampowered.com/app/945360/"}] },
  { title:"传说之下", title_en:"Undertale", description:"以角色互动和选择分支为特色的独立角色扮演游戏。", cover_url:"https://cdn.akamai.steamstatic.com/steam/apps/391540/header.jpg", cover_source_slug:"byrut", category:"角色扮演", game_type:"pc", tags:["RPG","独立","像素","剧情"], sources:[{slug:"steam",source_url:"https://store.steampowered.com/app/391540/"}] },
  { title:"茶杯头", title_en:"Cuphead", description:"复古手绘动画风格的高难度横版动作射击游戏。", cover_url:"https://cdn.akamai.steamstatic.com/steam/apps/268910/header.jpg", cover_source_slug:"byrut", category:"动作", game_type:"pc", tags:["动作","射击","合作","复古"], sources:[{slug:"steam",source_url:"https://store.steampowered.com/app/268910/"}] },
  { title:"雨中冒险 2", title_en:"Risk of Rain 2", description:"支持合作游玩的第三人称 roguelike 动作射击游戏。", cover_url:"https://cdn.akamai.steamstatic.com/steam/apps/632360/header.jpg", cover_source_slug:"byrut", category:"动作", game_type:"pc", tags:["动作","射击","Roguelike","合作"], sources:[{slug:"steam",source_url:"https://store.steampowered.com/app/632360/"}] },
  { title:"城市：天际线", title_en:"Cities: Skylines", description:"以城市规划、道路交通和公共服务为核心的城市建造模拟游戏。", cover_url:"https://cdn.akamai.steamstatic.com/steam/apps/255710/header.jpg", cover_source_slug:"byrut", category:"模拟经营", game_type:"pc", tags:["模拟","经营","建造","城市"], sources:[{slug:"steam",source_url:"https://store.steampowered.com/app/255710/"}] },
  { slug:"arcadia-2048", title:"2048", title_en:"2048", description:"在棋盘上滑动数字方块，合并相同数字，目标是合成 2048。", instructions:"使用方向键或 WASD 移动方块；触屏设备可上下左右滑动。", category:"益智", game_type:"online", source_slug:"sgh-arcade", play_url:"/arcade/2048/index.html", embed_allowed:true, tags:["益智","数字","单人","在线小游戏"], sources:[{slug:"sgh-arcade",source_url:"https://steam-game-hub.yishi20000228.workers.dev/arcade/"}] },
  { slug:"arcadia-snake", title:"贪吃蛇（本站版）", title_en:"Snake", description:"控制小蛇吃食物并不断变长，避免撞到墙壁或自己的身体。", instructions:"使用方向键或 WASD 控制方向；尽量不要撞到墙壁或蛇身。", category:"休闲", game_type:"online", source_slug:"sgh-arcade", play_url:"/arcade/snake/index.html", embed_allowed:true, tags:["休闲","街机","单人","在线小游戏"], sources:[{slug:"sgh-arcade",source_url:"https://steam-game-hub.yishi20000228.workers.dev/arcade/"}] },
  { slug:"arcadia-tetris", title:"俄罗斯方块", title_en:"Tetris", description:"旋转并排列下落方块，填满整行即可消除并获得分数。", instructions:"方向键左右移动；上方向键旋转；下方向键加速下落；空格键快速落下。", category:"益智", game_type:"online", source_slug:"sgh-arcade", play_url:"/arcade/tetris/index.html", embed_allowed:true, tags:["益智","街机","单人","在线小游戏"], sources:[{slug:"sgh-arcade",source_url:"https://steam-game-hub.yishi20000228.workers.dev/arcade/"}] },
  { slug:"arcadia-minesweeper", title:"扫雷", title_en:"Minesweeper", description:"根据数字提示找出地雷位置，在不触雷的情况下打开所有安全格。", instructions:"鼠标左键翻开格子，右键标记地雷；触屏按游戏内说明操作。", category:"益智", game_type:"online", source_slug:"sgh-arcade", play_url:"/arcade/minesweeper/index.html", embed_allowed:true, tags:["益智","经典","单人","在线小游戏"], sources:[{slug:"sgh-arcade",source_url:"https://steam-game-hub.yishi20000228.workers.dev/arcade/"}] },
  { slug:"arcadia-pacman", title:"吃豆人（本站版）", title_en:"Pac-Man", description:"在迷宫中收集豆子，同时躲避追逐你的幽灵。", instructions:"使用方向键移动；收集迷宫内的豆子并避开幽灵。", category:"街机", game_type:"online", source_slug:"sgh-arcade", play_url:"/arcade/pacman/index.html", embed_allowed:true, tags:["街机","迷宫","怀旧风","在线小游戏"], sources:[{slug:"sgh-arcade",source_url:"https://steam-game-hub.yishi20000228.workers.dev/arcade/"}] },
  { slug:"arcadia-breakout", title:"打砖块", title_en:"Breakout", description:"控制挡板反弹小球，击碎屏幕上方的砖块。", instructions:"移动鼠标或使用左右方向键控制挡板；保持小球不掉出底部。", category:"街机", game_type:"online", source_slug:"sgh-arcade", play_url:"/arcade/breakout/index.html", embed_allowed:true, tags:["街机","动作","单人","在线小游戏"], sources:[{slug:"sgh-arcade",source_url:"https://steam-game-hub.yishi20000228.workers.dev/arcade/"}] },
  { slug:"arcadia-flappy", title:"飞翔小鸟", title_en:"Flappy", description:"控制小鸟穿过管道之间的空隙，尽可能飞得更远。", instructions:"点击鼠标、触屏或按空格键让小鸟向上；松开后小鸟会下落。", category:"休闲", game_type:"online", source_slug:"sgh-arcade", play_url:"/arcade/flappy/index.html", embed_allowed:true, tags:["休闲","反应力","单人","在线小游戏"], sources:[{slug:"sgh-arcade",source_url:"https://steam-game-hub.yishi20000228.workers.dev/arcade/"}] },
  { slug:"arcadia-crossyroad", title:"穿越马路（本站版）", title_en:"Crossy Road", description:"控制角色穿越道路和障碍，尽可能走得更远。", instructions:"使用方向键或 WASD 移动；观察车辆与障碍物的移动再前进。", category:"街机", game_type:"online", source_slug:"sgh-arcade", play_url:"/arcade/crossyroad/index.html", embed_allowed:true, tags:["街机","动作","反应力","在线小游戏"], sources:[{slug:"sgh-arcade",source_url:"https://steam-game-hub.yishi20000228.workers.dev/arcade/"}] },
  { slug:"arcadia-doodlejump", title:"涂鸦跳跃", title_en:"Doodle Jump", description:"踩着平台不断向上跳跃，躲开障碍并挑战更高分数。", instructions:"使用左右方向键移动角色；落在平台上自动弹跳。", category:"动作", game_type:"online", source_slug:"sgh-arcade", play_url:"/arcade/doodlejump/index.html", embed_allowed:true, tags:["动作","平台跳跃","单人","在线小游戏"], sources:[{slug:"sgh-arcade",source_url:"https://steam-game-hub.yishi20000228.workers.dev/arcade/"}] },
  { slug:"arcadia-connect4", title:"四子棋", title_en:"Connect Four", description:"轮流投放棋子，率先连成横、竖或斜向四子的一方获胜。", instructions:"点击棋盘列投放棋子；率先连成四子即可获胜。", category:"桌游", game_type:"online", source_slug:"sgh-arcade", play_url:"/arcade/connect4/index.html", embed_allowed:true, tags:["桌游","双人","策略","在线小游戏"], sources:[{slug:"sgh-arcade",source_url:"https://steam-game-hub.yishi20000228.workers.dev/arcade/"}] },
  { slug:"arcadia-memory", title:"记忆翻牌", title_en:"Memory Match", description:"翻开卡片寻找相同图案，配对全部卡片完成挑战。", instructions:"点击两张卡片进行配对；记住图案位置，找到全部相同卡片。", category:"益智", game_type:"online", source_slug:"sgh-arcade", play_url:"/arcade/memory/index.html", embed_allowed:true, tags:["益智","记忆","单人","在线小游戏"], sources:[{slug:"sgh-arcade",source_url:"https://steam-game-hub.yishi20000228.workers.dev/arcade/"}] },
  { slug:"arcadia-pong", title:"乒乓球", title_en:"Pong", description:"控制球拍把球回击到对手一侧，争取先达到目标分数。", instructions:"使用键盘上下方向键或游戏内提示控制球拍。", category:"街机", game_type:"online", source_slug:"sgh-arcade", play_url:"/arcade/pong/index.html", embed_allowed:true, tags:["街机","体育","双人","在线小游戏"], sources:[{slug:"sgh-arcade",source_url:"https://steam-game-hub.yishi20000228.workers.dev/arcade/"}] },
  { slug:"arcadia-tictactoe", title:"井字棋", title_en:"Tic-Tac-Toe", description:"在九宫格中轮流落子，率先连成一条直线即可获胜。", instructions:"点击空格落子；横向、纵向或斜向连成三子获胜。", category:"桌游", game_type:"online", source_slug:"sgh-arcade", play_url:"/arcade/tictactoe/index.html", embed_allowed:true, tags:["桌游","益智","双人","在线小游戏"], sources:[{slug:"sgh-arcade",source_url:"https://steam-game-hub.yishi20000228.workers.dev/arcade/"}] },
  { slug:"arcadia-wordle", title:"猜单词", title_en:"Wordle", description:"在有限次数内猜出目标单词，根据颜色提示调整答案。", instructions:"输入一个符合长度要求的英文单词并提交；根据颜色提示继续猜测。", category:"文字", game_type:"online", source_slug:"sgh-arcade", play_url:"/arcade/wordle/index.html", embed_allowed:true, tags:["文字","单词","益智","在线小游戏"], sources:[{slug:"sgh-arcade",source_url:"https://steam-game-hub.yishi20000228.workers.dev/arcade/"}] },
  { slug:"arcadia-geometrydash", title:"几何跳跃（本站版）", title_en:"Geometry Dash", description:"控制几何方块越过障碍，在节奏中完成关卡挑战。", instructions:"点击、触屏或按空格键跳跃；注意观察前方障碍。", category:"动作", game_type:"online", source_slug:"sgh-arcade", play_url:"/arcade/geometrydash/index.html", embed_allowed:true, tags:["动作","节奏","平台跳跃","在线小游戏"], sources:[{slug:"sgh-arcade",source_url:"https://steam-game-hub.yishi20000228.workers.dev/arcade/"}] },
  { slug:"arcadia-aimtrainer", title:"反应力训练", title_en:"Aim Trainer", description:"练习快速发现目标并准确点击，提升反应和瞄准速度。", instructions:"用鼠标点击出现的目标；尽可能快速且准确地完成挑战。", category:"技巧", game_type:"online", source_slug:"sgh-arcade", play_url:"/arcade/aimtrainer/index.html", embed_allowed:true, tags:["技巧","反应力","训练","在线小游戏"], sources:[{slug:"sgh-arcade",source_url:"https://steam-game-hub.yishi20000228.workers.dev/arcade/"}] },
  { slug:"arcadia-simon", title:"西蒙记忆", title_en:"Simon", description:"记住灯光和声音的出现顺序，并按相同顺序重复操作。", instructions:"观察并记住亮起的颜色顺序，再按相同顺序点击颜色按钮。", category:"益智", game_type:"online", source_slug:"sgh-arcade", play_url:"/arcade/simon/index.html", embed_allowed:true, tags:["益智","记忆","节奏","在线小游戏"], sources:[{slug:"sgh-arcade",source_url:"https://steam-game-hub.yishi20000228.workers.dev/arcade/"}] }
];

// Bump this only when source-config.json or STARTER_GAMES seed data must be re-applied.
const CATALOG_SEED_VERSION = "2026-12-07-byrutor-only-full-crawl-v3";
let catalogInitialization = null;
async function ensureCatalogSeed(request, env) {
  if (catalogInitialization) return catalogInitialization;
  catalogInitialization = (async () => {
    await ensureDatabaseSchema(request, env);
    const state = await env.DB.prepare("SELECT seed_version FROM catalog_seed_state WHERE id=1").first();
    if (state?.seed_version === CATALOG_SEED_VERSION) return;

    // D1-backed lease prevents multiple cold isolates from importing the same seed concurrently.
    const lease = await env.DB.prepare(`
      UPDATE catalog_seed_state
      SET locked_until=datetime('now','+3 minutes'),updated_at=CURRENT_TIMESTAMP
      WHERE id=1 AND locked_until<CURRENT_TIMESTAMP
      RETURNING id
    `).first();
    if (!lease) return;

    try {
      const response = await env.ASSETS.fetch(new Request(new URL("/source-config.json", request.url)));
      if (!response.ok) throw new Error("来源配置文件不可用，无法初始化游戏目录");
      const config = await response.json();
      for (const source of (Array.isArray(config.sources) ? config.sources : [])) await upsertSource(env, source);
      // Retain Steam as a separate entry, but stop every other resource source from being listed or crawled.
      await env.DB.prepare("UPDATE sources SET enabled=0 WHERE slug NOT IN ('byrut','steam')").run();
      await importGames(env, STARTER_GAMES);
      // Backfill platform facts for records collected before the normalized platform table existed.
      await env.DB.prepare(`
        INSERT OR IGNORE INTO game_platforms(game_id, platform, source_slug)
        SELECT DISTINCT g.id, 'mobile', gs.source_slug
        FROM games g JOIN game_sources gs ON gs.game_id=g.id
        WHERE gs.source_slug='vmos'
           OR (gs.source_slug='80joy' AND lower(gs.source_url) LIKE '%/j2me%')
           OR g.category LIKE '%手机%'
           OR EXISTS (SELECT 1 FROM game_tags gt JOIN tags t ON t.id=gt.tag_id
                      WHERE gt.game_id=g.id AND (lower(t.name) LIKE '%mobile%' OR lower(t.name) LIKE '%android%' OR t.name LIKE '%手机%' OR t.name LIKE '%手游%'))
      `).run();
      await env.DB.prepare("UPDATE catalog_seed_state SET seed_version=?,locked_until=CURRENT_TIMESTAMP,updated_at=CURRENT_TIMESTAMP WHERE id=1")
        .bind(CATALOG_SEED_VERSION).run();
    } catch (error) {
      await env.DB.prepare("UPDATE catalog_seed_state SET locked_until=CURRENT_TIMESTAMP,updated_at=CURRENT_TIMESTAMP WHERE id=1").run();
      throw error;
    }
  })();
  try { await catalogInitialization; }
  catch (error) { catalogInitialization = null; throw error; }
}

async function proxyDiagnostics(request, env) {
  await ensureCatalogSeed(request, env);
  const url = new URL(request.url);
  const slug = cleanString(url.searchParams.get("source"), 60).toLowerCase();
  if (!/^[a-z0-9][a-z0-9-]{0,59}$/.test(slug)) return json({ error: "请提供有效的 source 参数" }, 400);

  if (slug === "steam") {
    const targets = [
      { host: "store.steampowered.com", url: "https://store.steampowered.com/" },
      { host: "cdn.fastly.steamstatic.com", url: "https://cdn.fastly.steamstatic.com/client/installer/SteamSetup.exe" }
    ];
    const checks = await Promise.all(targets.map(async ({ host, url: targetUrl }) => {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort("probe timeout"), 5000);
      try {
        const response = await fetch(targetUrl, {
          method: "HEAD",
          redirect: "manual",
          signal: controller.signal,
          headers: { "User-Agent": "SteamGameHub-ProxyDiagnostics/1.0", "Accept": "*/*" }
        });
        try { await response.body?.cancel(); } catch {}
        return { host, reachable: true, http_status: response.status };
      } catch (error) {
        return { host, reachable: false, error: cleanString(error?.message || String(error), 180) };
      } finally {
        clearTimeout(timeout);
      }
    }));
    return json({
      source: { slug: "steam", name: "Steam 公开商店与 Windows 安装程序" },
      checked_at: new Date().toISOString(),
      checks,
      note: "reachable 只表示 Worker 能连接公开 Steam 商店或安装程序主机；本站不提供 Steam 登录/账号授权，游戏下载仍由 Steam 客户端连接官方内容网络。"
    }, 200, { "cache-control": "no-store" });
  }

  const source = await env.DB.prepare("SELECT slug,name,homepage,feed_hosts_json,image_hosts_json,download_hosts_json,proxy_hosts_json FROM sources WHERE slug=? AND enabled=1").bind(slug).first();
  if (!source) return json({ error: "资源站不存在或已停用" }, 404);
  const homepage = safeHttpsUrl(source.homepage);
  const configured = [
    ...(homepage ? [homepage.hostname] : []),
    ...parseJsonArray(source.feed_hosts_json),
    ...parseJsonArray(source.image_hosts_json),
    ...parseJsonArray(source.download_hosts_json),
    ...parseJsonArray(source.proxy_hosts_json)
  ];
  const hosts = [...new Set(configured.map((host) => String(host).toLowerCase().trim()).filter((host) => /^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/.test(host)))].slice(0, 12);
  const checks = await Promise.all(hosts.map(async (host) => {
    const target = safeHttpsUrl("https://" + host + "/");
    if (!target) return { host, reachable: false, error: "invalid or private host" };
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort("probe timeout"), 5000);
    try {
      const response = await fetch(target.href, {
        method: "HEAD",
        redirect: "manual",
        signal: controller.signal,
        headers: { "User-Agent": "SteamGameHub-ProxyDiagnostics/1.0", "Accept": "*/*" }
      });
      try { await response.body?.cancel(); } catch {}
      return { host, reachable: true, http_status: response.status };
    } catch (error) {
      return { host, reachable: false, error: cleanString(error?.message || String(error), 180) };
    } finally {
      clearTimeout(timeout);
    }
  }));
  return json({
    source: { slug: source.slug, name: source.name },
    checked_at: new Date().toISOString(),
    proxy_hosts: parseJsonArray(source.proxy_hosts_json),
    checks,
    note: "reachable 表示 Worker 能收到该域名的 HTTP 响应，不等于游戏已成功启动；游戏帧、API、WebSocket 和下载仍需在浏览器中逐项验证。"
  }, 200, { "cache-control": "no-store" });
}
async function adminCollect(request, env) {
  if (!env.ADMIN_TOKEN) return json({ error: "尚未配置 ADMIN_TOKEN 密钥" }, 503);
  const auth = request.headers.get("authorization") || "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7) : "";
  if (!constantTimeEqual(token, env.ADMIN_TOKEN)) return json({ error: "管理员令牌无效" }, 401);
  const result = await collectFeeds(env);
  return json({ ok: true, ...result });
}

async function ensureLocalizedJsonColumn(env) {
  try {
    await env.DB.prepare("SELECT localized_json FROM games LIMIT 0").run();
  } catch {
    await env.DB.prepare("ALTER TABLE games ADD COLUMN localized_json TEXT NOT NULL DEFAULT '{}'").run();
  }
}

async function ensureDatabaseSchema(request, env) {
  if (!env.ASSETS || !env.DB?.exec) throw new Error("数据库初始化能力不可用：请检查 DB 和 ASSETS 绑定");
  // Once the versioned migration is complete, normal API requests must stay read-only.
  // The old path replayed CREATE TABLE/INDEX and INSERT OR IGNORE on every cold isolate,
  // exhausting D1 free-tier row-write quota even for ordinary searches.
  try {
    const migration = await env.DB.prepare("SELECT indexes_version FROM catalog_seed_state WHERE id=1").first();
    if (migration?.indexes_version === "resource-manifest-v2") {
      await ensureLocalizedJsonColumn(env);
      return;
    }
  } catch {
    // First-time or legacy database: continue through the one-time schema migration below.
  }
  // Fast path: existing databases already have the runtime columns and core tables.
  // Avoid replaying every CREATE/INSERT statement from schema.sql on each cold Worker isolate.
  let schemaReady = false;
  try {
    await env.DB.prepare("SELECT proxy_hosts_json FROM sources LIMIT 0").run();
    await env.DB.prepare("SELECT id FROM games LIMIT 0").run();
    await env.DB.prepare("SELECT id FROM game_sources LIMIT 0").run();
    schemaReady = true;
  } catch {}

  if (!schemaReady) {
    const schemaResponse = await env.ASSETS.fetch(new Request(new URL("/schema.sql", request.url)));
    if (!schemaResponse.ok) throw new Error("数据库结构文件未部署，请重新部署 Worker");
    const schemaSql = await schemaResponse.text();
    if (!schemaSql.trim()) throw new Error("数据库结构文件为空");
    // D1 的 exec 对完整 schema 脚本处理不稳定；逐条 prepare/run，确保每条 SQL 都完整执行。
    const statements = schemaSql.split(";").map((statement) => statement.trim()).filter(Boolean);
    for (const statement of statements) await env.DB.prepare(statement).run();
    // Existing D1 databases receive the per-source game runtime allowlist.
    try { await env.DB.prepare("ALTER TABLE sources ADD COLUMN proxy_hosts_json TEXT NOT NULL DEFAULT '[]'").run(); }
    catch (error) { if (!/duplicate column name/i.test(String(error?.message || error))) throw error; }
  }

  // Idempotent migration: older D1 databases may have the core catalogue tables
  // but predate normalized platform facts. Both /api/sources initialization and
  // /api/search depend on this table, so ensure it even when the schema fast-path passes.
  await env.DB.prepare(`CREATE TABLE IF NOT EXISTS game_platforms (
    game_id INTEGER NOT NULL REFERENCES games(id) ON DELETE CASCADE,
    platform TEXT NOT NULL CHECK (platform IN ('pc','mobile','browser','retro','console')),
    source_slug TEXT REFERENCES sources(slug),
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (game_id, platform, source_slug)
  )`).run();
  await env.DB.prepare("CREATE INDEX IF NOT EXISTS idx_game_platforms_platform_game ON game_platforms(platform, game_id)").run();

  await env.DB.prepare(`CREATE TABLE IF NOT EXISTS catalog_seed_state (
    id INTEGER PRIMARY KEY CHECK (id=1),
    seed_version TEXT NOT NULL DEFAULT '',
    indexes_version TEXT NOT NULL DEFAULT '',
    locked_until TEXT NOT NULL DEFAULT '1970-01-01 00:00:00',
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`).run();
  await env.DB.prepare("INSERT OR IGNORE INTO catalog_seed_state(id) VALUES (1)").run();

  await ensureLocalizedJsonColumn(env);

  const state = await env.DB.prepare("SELECT indexes_version FROM catalog_seed_state WHERE id=1").first();
  if (state?.indexes_version !== "resource-manifest-v1") {
    await env.DB.prepare("CREATE INDEX IF NOT EXISTS idx_games_status_updated_id ON games(status, updated_at DESC, id DESC)").run();
    try { await env.DB.prepare("ALTER TABLE games ADD COLUMN instructions TEXT NOT NULL DEFAULT ''").run(); }
    catch (error) { if (!/duplicate column name/i.test(String(error?.message || error))) throw error; }
    for (const column of [
      "version TEXT",
      "platform TEXT",
      "architecture TEXT",
      "sha256 TEXT",
      "package_name TEXT"
    ]) {
      try { await env.DB.prepare(`ALTER TABLE downloads ADD COLUMN ${column}`).run(); }
      catch (error) {
        if (!/duplicate column name/i.test(String(error?.message || error))) throw error;
      }
    }
    await env.DB.prepare("UPDATE catalog_seed_state SET indexes_version='resource-manifest-v2',updated_at=CURRENT_TIMESTAMP WHERE id=1").run();
  }
}

async function adminImport(request, env) {
  if (!env.ADMIN_TOKEN) return json({ error: "尚未配置 ADMIN_TOKEN 密钥" }, 503);
  const auth = request.headers.get("authorization") || "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7) : "";
  if (!constantTimeEqual(token, env.ADMIN_TOKEN)) return json({ error: "管理员令牌无效" }, 401);
  const length = Number(request.headers.get("content-length") || 0);
  if (length > MAX_IMPORT_BYTES) return json({ error: "导入内容超过 1 MB 限制" }, 413);
  let rawBody;
  try { rawBody = await request.text(); } catch { return json({ error: "无法读取导入内容" }, 400); }
  if (new TextEncoder().encode(rawBody).byteLength > MAX_IMPORT_BYTES) return json({ error: "导入内容超过 1 MB 限制" }, 413);
  let payload;
  try { payload = JSON.parse(rawBody); } catch { return json({ error: "JSON 格式无效" }, 400); }
  const sources = Array.isArray(payload.sources) ? payload.sources : [];
  const games = Array.isArray(payload.games) ? payload.games : [];
  if (games.length > MAX_IMPORT_GAMES) return json({ error: `单次最多导入 ${MAX_IMPORT_GAMES} 个游戏` }, 413);
  try {
    await ensureDatabaseSchema(request, env);
    for (const source of sources) await upsertSource(env, source);
    const result = await importGames(env, games);
    return json({ ok: true, sources_saved: sources.length, ...result });
  } catch (error) {
    return json({ error: error.message || "导入失败" }, 400);
  }
}

function decodeXml(value) {
  return String(value || "").replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1").replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/\s+/g, " ").trim();
}
function parseRss(xml, sourceSlug) {
  const items = [];
  for (const match of xml.matchAll(/<item\b[^>]*>([\s\S]*?)<\/item>/gi)) {
    const block = match[1];
    const field = (name) => block.match(new RegExp(`<${name}[^>]*>([\\s\\S]*?)<\\/${name}>`, "i"))?.[1] || "";
    const enclosure = block.match(/<enclosure[^>]*url=["']([^"']+)["'][^>]*>/i)?.[1];
    const image = block.match(/<media:content[^>]*url=["']([^"']+)["']/i)?.[1] || block.match(/<itunes:image[^>]*href=["']([^"']+)["']/i)?.[1];
    const link = decodeXml(field("link"));
    const title = decodeXml(field("title"));
    if (!title || !link) continue;
    items.push({ title, description: decodeXml(field("description")), source_slug: sourceSlug, source_url: link, cover_url: image || null,
      downloads: enclosure ? [{ source_slug: sourceSlug, url: enclosure, file_name: `${title}.bin`, authorized: false }] : [] });
  }
  return items;
}
function absoluteUrl(raw, base) {
  try { return new URL(raw, base).href; } catch { return ""; }
}

function parseJsonCatalog(body, source, base) {
  const hosts = parseJsonArray(source.feed_hosts_json), payloads = [];
  const add = value => { try { payloads.push(JSON.parse(value)); } catch {} };
  add(body);
  for (const match of String(body).matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
    if (/application\/(?:ld\+)?json/i.test(match[1] || "") || /__NEXT_DATA__|__NUXT__|__APOLLO_STATE__|INITIAL_STATE/i.test(match[1] || "")) add((match[2] || "").trim());
  }
  const found=[], visited=new Set();
  const titleKeys=["title","name","game_name","gameName","app_name","appName","displayName","post_title"];
  const urlKeys=["url","link","href","source_url","sourceUrl","detail","detail_url","detailUrl","permalink","canonical_url","canonicalUrl","game_url","gameUrl"];
  const imageKeys=["cover","cover_url","coverUrl","image","image_url","imageUrl","thumbnail","thumbnail_url","thumbnailUrl","thumb","icon","poster"];
  const descKeys=["description","summary","excerpt","intro","desc"];
  const instructionKeys=["instructions","controls","control","how_to_play","howToPlay","gameplay","操作说明","操作方法","玩法","操作"];
  const downloadKeys=["download_url","downloadUrl","apk_url","apkUrl","file_url","fileUrl","download_link","downloadLink","download"];
  const fileNameKeys=["file_name","fileName","filename","file"];
  const mimeKeys=["mime_type","mimeType","content_type","contentType"];
  const sizeKeys=["size_bytes","sizeBytes","file_size","fileSize","filesize","size"];
  const versionKeys=["version","game_version","gameVersion","app_version","appVersion","release"];
  const platformKeys=["platform","platform_name","target_platform","targetPlatform","system"];
  const architectureKeys=["architecture","arch","cpu_arch","cpuArch","abi"];
  const hashKeys=["sha256","sha_256","checksum_sha256","checksum","hash"];
  const packageKeys=["package_name","packageName","android_package","application_id","applicationId"];
  const archiveKeys=["archive_contents","archiveContents","inner_files","innerFiles","file_list","fileList","contents"];
  const get=(o,keys)=>{
    for(const k of keys){
      const value=o?.[k];
      if(typeof value==="string"&&value.trim())return value.trim();
      if(value&&typeof value==="object"){
        for(const nested of ["rendered","url","source_url","src","href","name","label","description"]){
          if(typeof value[nested]==="string"&&value[nested].trim())return value[nested].trim();
        }
      }
    }
    return "";
  };
  const walk=(v,d=0)=>{
    if(!v||typeof v!=="object"||d>12)return;
    if(Array.isArray(v)){for(const x of v)walk(x,d+1);return;}
    if(visited.has(v))return; visited.add(v);
    const title=cleanString(get(v,titleKeys),180), raw=get(v,urlKeys);
    const embeddedImage = v?._embedded?.["wp:featuredmedia"]?.[0]?.source_url ||
      v?._embedded?.["wp:featuredmedia"]?.[0]?.media_details?.sizes?.large?.source_url ||
      v?.featured_image || v?.featuredImage || "";
    const renderedExcerpt = v?.excerpt?.rendered || v?.content?.rendered || "";
    const embeddedTerms = Array.isArray(v?._embedded?.["wp:term"]) ? v._embedded["wp:term"].flat() : [];
    const rawTagValues = [v.tags,v.genres,v.categories,v.keywords,v.genre,...embeddedTerms].flatMap((value) => Array.isArray(value) ? value : (value ? [value] : []));
    const itemTags = rawTagValues.map((value) => typeof value === "string" ? value : (value?.name || value?.label || value?.title || value?.description || "")).filter(Boolean);
    const itemCategory = get(v,["category_name","categoryName","category","genre_name","genreName"]) || embeddedTerms.find((term) => term?.taxonomy === "category")?.name || (Array.isArray(v.categories) ? (v.categories[0]?.name || "") : "");
    const rawPath = String(raw || "").split(/[?#]/)[0];
    const isDownloadAsset = /\.(?:apk|xapk|apkm|apks|obb|zip|7z|rar|iso|exe|msi|dmg|pkg)(?:$|\.)/i.test(rawPath);
    if(title.length>=2&&raw&&!isDownloadAsset){
      const u=safeHttpsUrl(absoluteUrl(raw,base),true);
      if(u&&hostAllowed(u,hosts)&&u.pathname!=="/"&&!isCatalogListingUrl(source.slug,u.href)&&isLikelyDetailUrl(source.slug,u.href)&&!/(首页|home|登录|注册|更多|搜索|分类|游戏大全|下载|播放|下一页|上一页)/i.test(title)){
        const img=get(v,imageKeys) || embeddedImage;
        const description = get(v,descKeys) || String(renderedExcerpt).replace(/<[^>]*>/g," ");
        const instructions = get(v,instructionKeys).replace(/<[^>]*>/g, " ").trim();
        const rawDownload = get(v,downloadKeys);
        const downloadUrl = rawDownload ? absoluteUrl(rawDownload,base) : "";
        const fileName = get(v,fileNameKeys);
        const mimeType = get(v,mimeKeys);
        const packageName = get(v,packageKeys);
        const archiveContents = get(v,archiveKeys);
        const version = get(v,versionKeys);
        const assetPlatform = get(v,platformKeys);
        const architecture = get(v,architectureKeys);
        const hashValue = get(v,hashKeys).replace(/^sha256[:\s]*/i, "").trim();
        const sha256 = /^[a-f0-9]{64}$/i.test(hashValue) ? hashValue.toLowerCase() : "";
        const downloadHosts = getSourceDownloadHosts(source.slug, hosts, parseJsonArray(source.download_hosts_json));
        const downloadEntries = [
          ...(Array.isArray(v.downloads) ? v.downloads : (v.downloads ? [v.downloads] : [])),
          ...(Array.isArray(v.files) ? v.files : (v.files ? [v.files] : [])),
          ...(Array.isArray(v.assets) ? v.assets : (v.assets ? [v.assets] : [])),
          ...(Array.isArray(v.attachments) ? v.attachments : (v.attachments ? [v.attachments] : [])),
          ...(Array.isArray(v.download_urls) ? v.download_urls : []),
          ...(Array.isArray(v.downloadUrls) ? v.downloadUrls : []),
          ...(Array.isArray(v.download_links) ? v.download_links : []),
          ...(Array.isArray(v.downloadLinks) ? v.downloadLinks : []),
          ...(Array.isArray(v.apk_urls) ? v.apk_urls : []),
          ...(Array.isArray(v.apkUrls) ? v.apkUrls : []),
          ...(Array.isArray(v.mirrors) ? v.mirrors : []),
          v.download, v.download_url, v.downloadUrl, v.apk_url, v.apkUrl, v.file_url, v.fileUrl
        ].filter(Boolean);
        const sizeBytes = (raw) => {
          if (raw === null || raw === undefined || raw === "") return null;
          const direct = Number(raw);
          if (Number.isFinite(direct) && direct > 0) return Math.round(direct);
          const match = String(raw).replace(/,/g, "").match(/([0-9]+(?:\.[0-9]+)?)\s*(bytes?|B|KB|MB|GB|TB)?/i);
          if (!match) return null;
          const unit = (match[2] || "B").toLowerCase();
          const multiplier = ({b:1,byte:1,bytes:1,kb:1024,mb:1048576,gb:1073741824,tb:1099511627776})[unit] || 1;
          return Math.round(Number(match[1]) * multiplier);
        };
        const fileHints = downloadEntries.map((entry) => {
          if (typeof entry === "string") return entry;
          return [get(entry, ["url","download_url","downloadUrl","file_url","fileUrl","apk_url","apkUrl","href","link"]), get(entry, fileNameKeys), get(entry, mimeKeys)].filter(Boolean).join(" ");
        }).filter(Boolean).join(" ");
        const downloads = [];
        for (const entry of downloadEntries.slice(0, 12)) {
          const rawUrl = typeof entry === "string" ? entry : get(entry, ["url","download_url","downloadUrl","file_url","fileUrl","apk_url","apkUrl","href","link"]);
          if (!rawUrl) continue;
          const fileUrl = safeHttpsUrl(absoluteUrl(rawUrl, base));
          if (!fileUrl || !sourceAllowsDownloadLinks(source.slug, source.download_links_authorized) || !hostAllowed(fileUrl, downloadHosts)) continue;
          let inferredName = fileUrl.pathname.split("/").filter(Boolean).pop() || (title + ".zip");
          try { inferredName = decodeURIComponent(inferredName); } catch {}
          const isCloudShare = isKnownCloudShareUrl(source.slug, fileUrl.href);
          const entryName = (typeof entry === "object" ? get(entry, fileNameKeys) : "") || fileName || (isCloudShare ? "网盘分享链接" : "");
          const entryMime = (typeof entry === "object" ? get(entry, mimeKeys) : "") || mimeType;
          const entrySize = typeof entry === "object" ? sizeBytes(get(entry, sizeKeys)) : null;
          const entryVersion = typeof entry === "object" ? get(entry, versionKeys) : "";
          const entryPlatform = typeof entry === "object" ? get(entry, platformKeys) : "";
          const entryArchitecture = typeof entry === "object" ? get(entry, architectureKeys) : "";
          const entryHash = typeof entry === "object" ? get(entry, hashKeys).replace(/^sha256[:\s]*/i, "").trim() : "";
          const entryPackageName = typeof entry === "object" ? get(entry, packageKeys) : "";
          downloads.push({
            source_slug: source.slug,
            url: fileUrl.href,
            file_name: safeFilename(entryName || inferredName),
            mime_type: isCloudShare ? "text/html" : (cleanString(entryMime || mimeType, 100) || "application/octet-stream"),
            size_bytes: entrySize || sizeBytes(get(v, sizeKeys)),
            version: cleanString(entryVersion || version, 64),
            platform: cleanString(entryPlatform || assetPlatform, 32),
            architecture: cleanString(entryArchitecture || architecture, 32),
            sha256: /^[a-f0-9]{64}$/i.test(entryHash) ? entryHash.toLowerCase() : sha256,
            package_name: cleanString(entryPackageName || packageName, 160),
            authorized: true
          });
        }
        found.push({title,description:cleanString(description,4000),instructions:cleanString(instructions,2000),cover_url:img?absoluteUrl(img,base):null,category:cleanString(itemCategory,60)||(source.kind==="online"?"在线游戏":source.kind==="retro"?"怀旧游戏":source.kind==="mobile"?"手机游戏":"未分类"),game_type:source.kind==="mobile"?"mobile":(source.kind==="online"||source.kind==="retro"?source.kind:"pc"),source_slug:source.slug,source_url:u.href,download_url:downloadUrl,file_name:fileName,mime_type:mimeType,size_bytes:sizeBytes(get(v,sizeKeys)),version,platform:assetPlatform,architecture,sha256,package_name:packageName,archive_contents:archiveContents,file_hints:fileHints,downloads,tags:parseTags(itemTags)});
      }
    }
    for(const x of Object.values(v))if(x&&typeof x==="object")walk(x,d+1);
  };
  for(const p of payloads)walk(p);
  const seen=new Set();return found.filter(x=>!seen.has(x.source_url)&&seen.add(x.source_url)).slice(0,100);
}


// Discover GET-style JSON APIs referenced by page markup and first-party JS bundles.
async function discoverJsonApiUrls(html, base, hosts) {
  const candidates = new Set();
  const add = (raw) => {
    const value = String(raw || "").replace(/\u002F/gi, "/").replace(/\\\//g, "/").replace(/&amp;/g, "&");
    if (!value || value.length > 500) return;
    const url = safeHttpsUrl(absoluteUrl(value, base));
    if (!url || !hostAllowed(url, hosts)) return;
    if (/[.](?:js|css|png|jpe?g|webp|svg|woff2?)(?:$|[?])/i.test(url.pathname)) return;
    if (/[/]api[/]|[/]graphql(?:[/]|$)|[/]wp-json[/]|[/]ajax[/]|[.]json(?:$|[?])/i.test(url.pathname) ||
        /[.]php$/i.test(url.pathname) && /(?:action|act|do|route|module|api|type|task|op)=/i.test(url.search) ||
        /(?:action|act|do|route|module|api|task|op)=/i.test(url.search)) candidates.add(url.href);
  };
  let scriptsRead = 0;
  for (const match of String(html).matchAll(/<script\b[^>]*\bsrc=["']([^"']+)["'][^>]*>/gi)) {
    if (scriptsRead >= 5 || candidates.size >= 10) break;
    const scriptUrl = safeHttpsUrl(absoluteUrl(match[1], base));
    if (!scriptUrl || !hostAllowed(scriptUrl, hosts)) continue;
    scriptsRead++;
    try {
      const response = await fetchAllowlisted(scriptUrl.href, hosts, { Accept: "application/javascript,text/javascript,*/*;q=0.5" });
      if (response.ok) {
        const js = await response.text();
        if (js.length <= 1_000_000) {
          for (const m of js.matchAll(/["']((?:https?:)?[/][/][^"'\s]+|[/][^"'\s]{1,240})["']/g)) add(m[1]);
        }
      }
    } catch {}
  }
  for (const m of String(html).matchAll(/["']((?:https?:)?[/][/][^"'\s]+|[/][^"'\s]{1,240})["']/g)) add(m[1]);
  return [...candidates].slice(0, 10);
}
// Discover WordPress REST post types without assuming the site's theme or HTML card markup.
async function discoverWordPressApiUrls(source, base, hosts) {
  const root = new URL("/wp-json/wp/v2/types", base);
  if (!hostAllowed(root, hosts)) return [];
  try {
    const response = await fetchAllowlisted(root.href, hosts, { Accept: "application/json,*/*;q=0.8" });
    if (!response.ok) return [];
    const types = await response.json();
    const urls = new Set();
    const add = (restBase) => {
      const value = cleanString(restBase, 100).replace(/^\/+|\/+$/g, "");
      if (!value || !/^[a-z0-9_/-]+$/i.test(value)) return;
      const endpoint = new URL("/wp-json/wp/v2/" + value, base);
      endpoint.search = new URLSearchParams({ per_page: "100", page: "1", _embed: "1" }).toString();
      if (hostAllowed(endpoint, hosts)) urls.add(endpoint.href);
    };
    add("posts");
    for (const type of Object.values(types || {})) {
      if (!type || type.rest_base === "attachments" || type.rest_base === "pages") continue;
      if (type.rest_base && type.show_in_rest !== false) add(type.rest_base);
    }
    return [...urls].slice(0, 8);
  } catch (error) {
    console.warn("WordPress REST discovery failed:", source.slug, error?.message || error);
    return [];
  }
}

async function parseAdapterCardCatalog(response, source, base) {
  const selectors = getSourceAdapterSelectors(source.slug);
  if (!selectors?.card) return [];
  const hosts = parseJsonArray(source.feed_hosts_json);
  const imageHosts = parseJsonArray(source.image_hosts_json);
  const records = [];
  const cardStack = [];
  const headingStack = [];
  const descriptionStack = [];
  let activeAnchor = null;
  const currentCard = () => cardStack[cardStack.length - 1] || null;
  const ignoredTitle = /^(首页|home|登录|注册|搜索|更多|下一页|上一页|下载|播放|分类|游戏大全|最新|热门|全部|cover|thumbnail|poster|logo|封面|缩略图|图标|查看详情)$/i;
  const readImage = (element) => element.getAttribute("data-src") ||
    element.getAttribute("data-original") || element.getAttribute("data-lazy-src") ||
    element.getAttribute("data-echo") || element.getAttribute("src") || "";
  const rewriter = new HTMLRewriter()
    .on(selectors.card, {
      element(element) {
        const record = { title: "", description: "", cover_url: "", source_url: "", tags: [] };
        cardStack.push(record);
        element.onEndTag(() => {
          const index = cardStack.lastIndexOf(record);
          if (index >= 0) cardStack.splice(index, 1);
          const title = cleanString(record.title, 200);
          const url = safeHttpsUrl(record.source_url, true);
          if (title.length < 2 || ignoredTitle.test(title) || !url ||
              !hostAllowed(url, hosts) ||
              !isLikelyDetailUrl(source.slug, url.href, { fromCard: true })) return;
          records.push({
            title,
            description: cleanString(record.description, 1200),
            cover_url: record.cover_url || null,
            category: source.kind === "mobile" ? "手机游戏" : "未分类",
            game_type: source.kind === "mobile" ? "mobile" : "pc",
            source_slug: source.slug,
            source_url: url.href,
            tags: [],
            downloads: []
          });
        });
      }
    })
    .on("a[href],a[data-href]", {
      element(element) {
        const card = currentCard();
        if (!card) return;
        const rawHref = element.getAttribute("href") || element.getAttribute("data-href") ||
          element.getAttribute("data-url") || "";
        const anchor = {
          card,
          href: absoluteUrl(rawHref, base),
          title: cleanString(element.getAttribute("title") || element.getAttribute("aria-label") ||
            element.getAttribute("data-title") || "", 200),
          text: ""
        };
        activeAnchor = anchor;
        element.onEndTag(() => {
          if (activeAnchor === anchor) activeAnchor = null;
          const url = safeHttpsUrl(anchor.href, true);
          if (!url || !hostAllowed(url, hosts) ||
              !isLikelyDetailUrl(source.slug, url.href, { fromCard: true })) return;
          if (!anchor.card.source_url) anchor.card.source_url = url.href;
          const candidateTitle = cleanString(anchor.title || anchor.text, 200);
          if (!anchor.card.title && candidateTitle && !ignoredTitle.test(candidateTitle)) anchor.card.title = candidateTitle;
        });
      },
      text(chunk) { if (activeAnchor) activeAnchor.text += chunk.text; }
    })
    .on("img", {
      element(element) {
        const card = currentCard();
        if (!card) return;
        const raw = readImage(element);
        const image = raw ? safeHttpsUrl(absoluteUrl(raw, base), true) : null;
        if (image && hostAllowed(image, imageHosts) && !card.cover_url) card.cover_url = image.href;
        const altTitle = cleanString(element.getAttribute("alt") || "", 200);
        if (!card.title && altTitle && !ignoredTitle.test(altTitle)) card.title = altTitle;
      }
    })
    .on("h1,h2,h3,h4", {
      element(element) {
        const card = currentCard();
        if (!card) return;
        const state = { card, text: "" };
        headingStack.push(state);
        element.onEndTag(() => {
          const index = headingStack.lastIndexOf(state);
          if (index >= 0) headingStack.splice(index, 1);
          if (!state.card.title && state.text) state.card.title = cleanString(state.text, 200);
        });
      },
      text(chunk) {
        const state = headingStack[headingStack.length - 1];
        if (state) state.text += chunk.text;
      }
    });
  if (selectors.description) {
    rewriter.on(selectors.description, {
      element(element) {
        const card = currentCard();
        if (!card) return;
        const state = { card, text: "" };
        descriptionStack.push(state);
        element.onEndTag(() => {
          const index = descriptionStack.lastIndexOf(state);
          if (index >= 0) descriptionStack.splice(index, 1);
          if (!state.card.description && state.text) state.card.description = cleanString(state.text, 1200);
        });
      },
      text(chunk) {
        const state = descriptionStack[descriptionStack.length - 1];
        if (state) state.text += chunk.text;
      }
    });
  }
  await rewriter.transform(response).text();
  const seen = new Set();
  return records.filter((record) => {
    if (seen.has(record.source_url)) return false;
    seen.add(record.source_url);
    return true;
  }).slice(0, 100);
}

async function parseHtmlCatalog(response, source, baseOverride) {
  let selectors;
  try { selectors = JSON.parse(source.html_selectors_json || "{}"); } catch { selectors = {}; }
  const base = baseOverride || source.feed_url;
  const cardSelector = cleanString(selectors.card, 180);
  const titleSelector = cleanString(selectors.title, 180);

  // 80Joy game cards place the image link before a sibling heading.
  // The generic parser only sees text inside <a>, so it misses most titles.
  if (source.slug === "80joy") {
    const records = [];
    const hosts = parseJsonArray(source.feed_hosts_json);
    let activeAnchor = null;
    let pendingHeading = null;
    let headingState = null;
    const addRecord = (record, titleValue) => {
      const title = cleanString(titleValue, 200);
      const url = safeHttpsUrl(record?.source_url, true);
      if (!record || title.length < 2 || !url || !hostAllowed(url, hosts)) return;
      if (!/^\/(?:windows|dos|arcade|ps|j2me)\/[^/]+\/?$/i.test(url.pathname)) return;
      if (/^(首页|登录|注册|搜索|更多|下一页|上一页|在线|Windows|DOS|街机|主机|掌机)$/i.test(title)) return;
      records.push({
        title,
        description: "",
        cover_url: record.cover_url || null,
        category: /\/j2me\//i.test(url.pathname) ? "J2ME 手机游戏" : "怀旧游戏",
        game_type: /\/j2me\//i.test(url.pathname) ? "mobile" : "online",
        source_slug: source.slug,
        source_url: url.href,
        tags: /\/j2me\//i.test(url.pathname) ? ["手机游戏"] : ["怀旧游戏"],
        downloads: []
      });
    };
    const rewriter = new HTMLRewriter()
      .on("a[href]", {
        element(element) {
          const href = absoluteUrl(element.getAttribute("href") || "", base);
          const url = safeHttpsUrl(href, true);
          const isGameDetail = !!url && hostAllowed(url, hosts) &&
            /^\/(?:windows|dos|arcade|ps|j2me)\/[^/]+\/?$/i.test(url.pathname);
          const record = isGameDetail ? { title: "", description: "", cover_url: "", source_url: url.href } : null;
          activeAnchor = record;
          element.onEndTag(() => {
            if (activeAnchor !== record) return;
            activeAnchor = null;
            if (!record) return;
            if (cleanString(record.title, 200).length >= 2) addRecord(record, record.title);
            else pendingHeading = record;
          });
        },
        text(chunk) { if (activeAnchor) activeAnchor.title += chunk.text; }
      })
      .on("a img", {
        element(element) {
          if (!activeAnchor) return;
          const raw = element.getAttribute("data-src") || element.getAttribute("data-original") ||
            element.getAttribute("data-lazy-src") || element.getAttribute("src") || "";
          if (raw && !activeAnchor.cover_url) activeAnchor.cover_url = absoluteUrl(raw, base);
          if (!activeAnchor.title && element.getAttribute("alt")) activeAnchor.title = element.getAttribute("alt");
        }
      })
      .on("h2,h3,h4,h5", {
        element(element) {
          if (!pendingHeading) return;
          const candidate = pendingHeading;
          const state = { record: candidate, title: "" };
          headingState = state;
          element.onEndTag(() => {
            if (headingState !== state) return;
            addRecord(candidate, state.title);
            if (pendingHeading === candidate) pendingHeading = null;
            headingState = null;
          });
        },
        text(chunk) { if (headingState) headingState.title += chunk.text; }
      });
    await rewriter.transform(response).text();
    const seen = new Set();
    return records.filter((record) => {
      if (seen.has(record.source_url)) return false;
      seen.add(record.source_url);
      return true;
    }).slice(0, 100);
  }

  const adapterItems = await parseAdapterCardCatalog(response.clone(), source, base);
  if (adapterItems.length) return adapterItems;

  // 通用模式：不需要每个站先手写 CSS 选择器。抽取目录中带封面图的游戏链接，
  // 或者具有明确标题和详情路径的链接；绝不把普通链接猜成下载直链。
  if (!cardSelector || !titleSelector) {
    const records = [];
    let current = null;
    const hosts = parseJsonArray(source.feed_hosts_json);
    const rewriter = new HTMLRewriter()
      .on("a[href]", {
        element(element) {
          const href = absoluteUrl(element.getAttribute("href") || "", base);
          current = { title: "", description: "", cover_url: "", source_url: href, tags: [] };
          element.onEndTag(() => {
            if (!current) return;
            const title = cleanString(current.title, 200);
            const url = safeHttpsUrl(current.source_url, true);
            const path = url ? url.pathname : "/";
            const ignored = /^(登录|注册|首页|更多|下一页|上一页|下载|播放|搜索)$/i.test(title);
            const isVerifiedPlayCsDetail = source.slug === "play-cs" &&
              /^\/download\/en\/(?:cs-1-6|zombie-mod|half-life)\/?$/i.test(path);
            const isLikelyDetail = !!url && isLikelyDetailUrl(source.slug, url.href, {
              fromCard: Boolean(current.cover_url)
            });
            if (title.length >= 2 && title.length <= 180 && !ignored && url &&
                hostAllowed(url, hosts) && path !== "/" &&
                !isCatalogListingUrl(source.slug, url.href) &&
                (isVerifiedPlayCsDetail || isLikelyDetail)) {
              records.push({ ...current, title });
            }
            current = null;
          });
        },
        text(chunk) { if (current) current.title += chunk.text; }
      })
      .on("a img", {
        element(element) {
          if (!current) return;
          const raw = element.getAttribute("data-src") || element.getAttribute("data-original") ||
            element.getAttribute("data-lazy-src") || element.getAttribute("src") || "";
          if (raw && !current.cover_url) current.cover_url = absoluteUrl(raw, base);
          if (!current.title && element.getAttribute("alt")) current.title = element.getAttribute("alt");
        }
      });
    await rewriter.transform(response).text();
    const seen = new Set();
    return records.filter((r) => {
      const key = r.source_url;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    }).slice(0, 100).map((record) => ({
      title: record.title,
      description: "",
      cover_url: record.cover_url || null,
      category: source.kind === "online" ? "在线游戏" : (source.kind === "retro" ? "怀旧游戏" : (source.kind === "mobile" ? "手机游戏" : "未分类")),
      game_type: source.kind === "mobile" ? "mobile" : (source.kind === "online" || source.kind === "retro" ? source.kind : "pc"),
      source_slug: source.slug,
      source_url: record.source_url,
      tags: [],
      downloads: []
    }));
  }

  const records = [];
  let current = null;
  let currentTag = "";
  const attr = (element, key, fallback) => element.getAttribute(selectors[key] || fallback || "");
  const rewriter = new HTMLRewriter()
    .on(cardSelector, {
      element(element) {
        const record = { title: "", description: "", cover_url: "", source_url: "", tags: [] };
        current = record;
        element.onEndTag(() => {
          if (record.title.trim()) records.push(record);
          current = null;
        });
      }
    })
    .on(titleSelector, {
      element(element) { if (current && selectors.title_attr) current.title = attr(element, "title_attr", ""); },
      text(chunk) { if (current && !selectors.title_attr) current.title += chunk.text; }
    });
  const descriptionSelector = cleanString(selectors.description, 180);
  const imageSelector = cleanString(selectors.image, 180);
  const linkSelector = cleanString(selectors.link, 180);
  const tagSelector = cleanString(selectors.tag, 180);
  if (descriptionSelector) rewriter.on(descriptionSelector, {
    element(element) { if (current && selectors.description_attr) current.description = attr(element, "description_attr", ""); },
    text(chunk) { if (current && !selectors.description_attr) current.description += chunk.text; }
  });
  if (imageSelector) rewriter.on(imageSelector, { element(element) {
    if (current) current.cover_url = absoluteUrl(attr(element, "image_attr", "src"), base);
  } });
  if (linkSelector) rewriter.on(linkSelector, { element(element) {
    if (current && !current.source_url) current.source_url = absoluteUrl(attr(element, "link_attr", "href"), base);
  } });
  if (tagSelector) rewriter.on(tagSelector, {
    element(element) {
      currentTag = "";
      const parentRecord = current;
      element.onEndTag(() => {
        const value = cleanString(currentTag, 32);
        if (parentRecord && value) parentRecord.tags.push(value);
        currentTag = "";
      });
    },
    text(chunk) { if (current) currentTag += chunk.text; }
  });
  await rewriter.transform(response).text();
  return records.slice(0, 100).map((record) => ({
    title: cleanString(record.title, 200),
    description: cleanString(record.description, 4000),
    cover_url: record.cover_url || null,
    category: source.kind === "online" ? "在线游戏" : (source.kind === "retro" ? "怀旧游戏" : (source.kind === "mobile" ? "手机游戏" : "未分类")),
    game_type: source.kind === "mobile" ? "mobile" : (source.kind === "online" || source.kind === "retro" ? source.kind : "pc"),
    source_slug: source.slug,
    source_url: record.source_url || base,
    tags: record.tags,
    downloads: []
  }));
}

async function parseHtmlMetadata(response, base) {
  const meta = { title: "", description: "", cover_url: "", instructions: "", tags: [] };
  const cleanMeta = (value) => cleanString(value, 4000);
  const rewriter = new HTMLRewriter()
    .on("title", { text(chunk) { if (!meta.title) meta.title = cleanString(chunk.text, 200); } })
    .on('meta[property="og:title"]', { element(element) { const value = cleanString(element.getAttribute("content") || "", 200); if (value) meta.title = value; } })
    .on('meta[name="description"]', { element(element) {
      if (!meta.description) meta.description = cleanMeta(element.getAttribute("content") || "");
    } })
    .on('meta[property="og:description"]', { element(element) {
      if (!meta.description) meta.description = cleanMeta(element.getAttribute("content") || "");
    } })
    .on('meta[property="og:image"]', { element(element) {
      if (!meta.cover_url) meta.cover_url = absoluteUrl(element.getAttribute("content") || "", base);
    } })
    .on('meta[name="twitter:image"]', { element(element) {
      if (!meta.cover_url) meta.cover_url = absoluteUrl(element.getAttribute("content") || "", base);
    } })
    .on('meta[name="keywords"]', { element(element) {
      const value = cleanString(element.getAttribute("content") || "", 1000);
      if (value) meta.tags = parseTags(value);
    } })
    .on('meta[name="instructions"],meta[name="controls"],meta[property="game:instructions"],meta[property="game:controls"]', {
      element(element) {
        const value = cleanString(element.getAttribute("content") || "", 2000);
        if (value && !meta.instructions) meta.instructions = value;
      }
    })
    .on('[itemprop="gameplay"]', {
      text(chunk) { if (!meta.instructions) meta.instructions = cleanString(chunk.text, 2000); }
    });
  await rewriter.transform(response).text();
  return meta;
}

async function parseHtmlDownloads(response, base, source) {
  const hosts = getSourceDownloadHosts(source.slug, parseJsonArray(source.feed_hosts_json), parseJsonArray(source.download_hosts_json));
  if (!hosts.length || !sourceAllowsDownloadLinks(source.slug, source.download_links_authorized)) return [];
  const found = [];
  let current = null;
  const rewriter = new HTMLRewriter().on("a[href],a[data-href],a[data-url]", {
    element(element) {
      current = {
        href: element.getAttribute("href") || element.getAttribute("data-href") || element.getAttribute("data-url") || "",
        label: cleanString(element.getAttribute("aria-label") || element.getAttribute("title") || "", 300),
        file_name: cleanString(element.getAttribute("download") || element.getAttribute("data-filename") || "", 180),
        size_bytes: element.getAttribute("data-size") || element.getAttribute("data-filesize") || "",
        version: cleanString(element.getAttribute("data-version") || "", 64),
        platform: cleanString(element.getAttribute("data-platform") || "", 32),
        architecture: cleanString(element.getAttribute("data-architecture") || element.getAttribute("data-arch") || "", 32),
        sha256: cleanString(element.getAttribute("data-sha256") || "", 64),
        package_name: cleanString(element.getAttribute("data-package-name") || element.getAttribute("data-package") || "", 160)
      };
      element.onEndTag(() => {
        if (!current) return;
        const label = cleanString(current.label, 300);
        const normalized = normalizeDownloadTarget(source.slug, current.href, base, hosts, label);
        if (normalized) {
          let filename = current.file_name || (normalized.type === "torrent" || normalized.type === "magnet" ? "游戏种子.torrent" : (new URL(normalized.url).pathname.split("/").filter(Boolean).pop() || "游戏文件"));
          try { filename = decodeURIComponent(filename); } catch {}
          const rawSize = String(current.size_bytes || "").replace(/,/g, "").trim();
          const directSize = Number(rawSize);
          const sizeMatch = rawSize.match(/^([0-9]+(?:\.[0-9]+)?)\s*(B|KB|MB|GB|TB)?$/i);
          const sizeUnit = (sizeMatch?.[2] || "B").toUpperCase();
          const sizeMultiplier = ({B:1,KB:1024,MB:1048576,GB:1073741824,TB:1099511627776})[sizeUnit] || 1;
          const parsedSize = Number.isFinite(directSize) && directSize > 0 ? Math.round(directSize) : (sizeMatch ? Math.round(Number(sizeMatch[1]) * sizeMultiplier) : null);
          found.push({ url: normalized.url, type: normalized.type, label, file_name: safeFilename(filename),
            mime_type: normalized.type === "torrent" || normalized.type === "magnet" ? "application/x-bittorrent" : "application/octet-stream",
            size_bytes: Number.isFinite(parsedSize) && parsedSize > 0 ? Math.round(parsedSize) : null,
            version: current.version, platform: current.platform, architecture: current.architecture,
            sha256: /^[a-f0-9]{64}$/i.test(current.sha256) ? current.sha256.toLowerCase() : "",
            package_name: current.package_name, authorized: true, source_slug: source.slug });
        }
        current = null;
      });
    },
    text(chunk) { if (current) current.label += chunk.text; }
  });
  await rewriter.transform(response).text();
  const seen = new Set();
  return found.filter((item) => !seen.has(item.url) && seen.add(item.url)).slice(0, 5);
}

async function enrichCatalogItemsWithDownloads(items, source, limit = 8) {
  if (!sourceAllowsDownloadLinks(source.slug, source.download_links_authorized)) return { checked: 0, matched: 0, links: 0 };
  const hosts = parseJsonArray(source.feed_hosts_json);
  let checked = 0;
  let matched = 0;
  let links = 0;
  for (const item of items) {
    if (checked >= limit) break;
    if (Array.isArray(item.downloads) && item.downloads.length) continue;
    const pageUrl = safeHttpsUrl(item.source_url || "", true);
    if (!pageUrl || !hostAllowed(pageUrl, hosts) || !isLikelyDetailUrl(source.slug, pageUrl.href)) continue;
    checked++;
    try {
      const response = await fetchAllowlisted(pageUrl.href, hosts, { Accept: "text/html,application/xhtml+xml" });
      if (!response.ok || !/html/i.test(response.headers.get("content-type") || "text/html")) continue;
      const length = Number(response.headers.get("content-length") || 0);
      if (length > 2_000_000) continue;
      const body = await response.text();
      if (!body || body.length > 2_000_000 || !/<(?:html|head|body)\b/i.test(body)) continue;
      const detail = new Response(body, { headers: { "content-type": "text/html; charset=utf-8" } });
      const metadata = await parseHtmlMetadata(detail.clone(), pageUrl.href);
      if (!downloadPageTitleMatchesGame(metadata.title, item.title)) continue;
      matched++;
      const downloads = await parseHtmlDownloads(detail.clone(), pageUrl.href, source);
      if (downloads.length) {
        item.downloads = downloads;
        links += downloads.length;
      }
    } catch (error) {
      console.warn("BYRUTOR detail download extraction failed:", pageUrl.href, cleanString(error?.message || error, 180));
    }
  }
  return { checked, matched, links };
}

async function findNextCatalogPage(body, source, currentUrl) {
  let current = null;
  let nextUrl = "";
  const hosts = parseJsonArray(source.feed_hosts_json);
  const response = new Response(body, { headers: { "content-type": "text/html; charset=utf-8" } });
  const rewriter = new HTMLRewriter()
    .on("a[href],a[data-href],button[data-href],button[data-url]", {
      element(element) {
        current = {
          href: absoluteUrl(element.getAttribute("href") || element.getAttribute("data-href") ||
            element.getAttribute("data-url") || "", currentUrl),
          rel: (element.getAttribute("rel") || "").toLowerCase(),
          cls: (element.getAttribute("class") || "").toLowerCase(),
          label: ""
        };
        element.onEndTag(() => {
          if (!current || nextUrl) { current = null; return; }
          const url = safeHttpsUrl(current.href);
          const base = new URL(currentUrl);
          const pageKeys = ["page", "paged", "pn", "pageNo", "pageNum", "currentPage", "current_page"];
          const isSequentialQueryPage = !!url && pageKeys.some((key) => {
            const pageParam = base.searchParams.get(key);
            const candidateParam = url.searchParams.get(key);
            const currentNumber = pageParam === null ? 1 : Number(pageParam);
            return candidateParam !== null && Number.isFinite(currentNumber) &&
              Number.isFinite(Number(candidateParam)) && Number(candidateParam) === currentNumber + 1;
          });
          const currentPathMatch = base.pathname.match(/^(.*)\/page\/(\d+)\/?$/i);
          const candidatePathMatch = url?.pathname.match(/^(.*)\/page\/(\d+)\/?$/i);
          const currentPathBase = currentPathMatch ? currentPathMatch[1] : base.pathname.replace(/\/$/, "");
          const candidatePathBase = candidatePathMatch ? candidatePathMatch[1] : "";
          const currentPathNumber = currentPathMatch ? Number(currentPathMatch[2]) : 1;
          const candidatePathNumber = candidatePathMatch ? Number(candidatePathMatch[2]) : 0;
          const isSequentialWordpressPage = !!candidatePathMatch &&
            currentPathBase === candidatePathBase && candidatePathNumber === currentPathNumber + 1;
          const currentNumberedPath = base.pathname.match(/^(.*\/)(\d+)\/?$/);
          const numberedPrefix = currentNumberedPath ? currentNumberedPath[1] : base.pathname.replace(/\/$/, "") + "/";
          const currentNumber = currentNumberedPath ? Number(currentNumberedPath[2]) : 1;
          const candidateNumberedPath = url?.pathname.startsWith(numberedPrefix)
            ? url.pathname.slice(numberedPrefix.length).match(/^(\d+)\/?$/) : null;
          const isSequentialNumberedPath = !!candidateNumberedPath &&
            Number(candidateNumberedPath[1]) === currentNumber + 1;
          const isNext = isSequentialQueryPage || isSequentialWordpressPage || isSequentialNumberedPath ||
            current.rel.split(/\s+/).includes("next") ||
            /(^|\s)(next|next-page|pagination-next|older|page-next)(\s|$)/.test(current.cls) ||
            /下一页|下页|next|older posts/i.test(current.label);
          if (isNext && url && hostAllowed(url, hosts) && url.href !== currentUrl) {
            nextUrl = url.href;
          }
          current = null;
        });
      },
      text(chunk) { if (current) current.label += chunk.text; }
    })
    .on('link[rel="next"][href]', {
      element(element) {
        if (nextUrl) return;
        const candidate = safeHttpsUrl(absoluteUrl(element.getAttribute("href") || "", currentUrl));
        if (candidate && hostAllowed(candidate, hosts)) nextUrl = candidate.href;
      }
    });
  await rewriter.transform(response).text();
  return nextUrl;
}

async function discoverSitemapUrls(source) {
  const hosts = parseJsonArray(source.feed_hosts_json);
  const base = safeHttpsUrl(source.homepage);
  if (!base) return [];
  const adapterSitemaps = buildSourceSitemapUrls({
    slug: source.slug, homepage: source.homepage, feed_url: source.feed_url,
    html_selectors: (() => { try { return JSON.parse(source.html_selectors_json || "{}"); } catch { return {}; } })()
  });
  const candidates = [...new Set([
    new URL("/robots.txt", base).href, new URL("/sitemap.xml", base).href,
    new URL("/sitemap_index.xml", base).href, new URL("/sitemap-index.xml", base).href,
    new URL("/sitemap/games?crawl=true", base).href, ...adapterSitemaps
  ])];
  const found = [];
  for (const candidate of candidates) {
    try {
      const url = safeHttpsUrl(candidate);
      if (!url || !hostAllowed(url, hosts)) continue;
      const response = await fetchAllowlisted(url.href, hosts, { Accept: "text/plain,application/xml,text/xml,*/*;q=0.8" });
      if (!response.ok) throw new Error("Sitemap 发现请求失败 HTTP " + response.status + ": " + url.href);
      const body = await response.text();
      if (body.length > 2_000_000) continue;
      if (url.pathname.endsWith("robots.txt")) {
        for (const match of body.matchAll(/^\s*Sitemap:\s*(\S+)/gim)) {
          const sitemap = safeHttpsUrl(match[1]);
          if (sitemap && hostAllowed(sitemap, hosts)) found.push(sitemap.href);
        }
      } else found.push(url.href);
    } catch (error) { console.warn("Sitemap discovery failed:", source.slug, error.message); }
  }
  return [...new Set(found)].slice(0, 8);
}

function extractSitemapLocations(xml, base, hosts) {
  const urls = [];
  for (const match of xml.matchAll(/<loc[^>]*>\s*([\s\S]*?)\s*<\/loc>/gi)) {
    const url = safeHttpsUrl(absoluteUrl(decodeXml(match[1]), base));
    if (url && hostAllowed(url, hosts)) urls.push(url.href);
  }
  return [...new Set(urls)];
}

async function collectSitemapBatch(env, source) {
  const hosts = parseJsonArray(source.feed_hosts_json);
  const state = await env.DB.prepare("SELECT sitemap_urls_json,next_index,updated_at FROM source_sitemap_state WHERE source_slug=?").bind(source.slug).first();
  let savedSitemapState = {};
  try { savedSitemapState = JSON.parse(state?.sitemap_urls_json || "{}"); } catch {}
  let sitemapUrls = Array.isArray(savedSitemapState) ? savedSitemapState
    : (Array.isArray(savedSitemapState.urls) ? savedSitemapState.urls : []);
  const discoveredAt = !Array.isArray(savedSitemapState) && savedSitemapState.discovered_at
    ? Date.parse(savedSitemapState.discovered_at)
    : (state?.updated_at ? Date.parse(state.updated_at.replace(" ", "T") + "Z") : 0);
  const sitemapAge = discoveredAt ? Date.now() - discoveredAt : Infinity;
  if (!Number.isFinite(sitemapAge) || sitemapAge > 86400000) {
    sitemapUrls = [];
    for (const sitemapUrl of await discoverSitemapUrls(source)) {
      try {
        const response = await fetchAllowlisted(sitemapUrl, hosts, { Accept: "application/xml,text/xml,*/*;q=0.8" });
        if (!response.ok) continue;
        const body = await response.text();
        if (body.length > 2_000_000) continue;
        const locations = extractSitemapLocations(body, sitemapUrl, hosts);
        if (/<sitemapindex\b/i.test(body)) {
          // 大型站点会把游戏目录拆成很多子 sitemap，递归读取而非只抓前几个。
          for (const child of locations.slice(0, 30)) {
            try {
              const childResponse = await fetchAllowlisted(child, hosts, { Accept: "application/xml,text/xml,*/*;q=0.8" });
              if (!childResponse.ok) continue;
              const childBody = await childResponse.text();
              if (childBody.length > 2_000_000) continue;
              const childLocations = extractSitemapLocations(childBody, child, hosts);
              if (/<sitemapindex\b/i.test(childBody)) {
                for (const grandchild of childLocations.slice(0, 10)) {
                  const grandResponse = await fetchAllowlisted(grandchild, hosts, { Accept: "application/xml,text/xml,*/*;q=0.8" });
                  if (!grandResponse.ok) continue;
                  const grandBody = await grandResponse.text();
                  if (grandBody.length <= 2_000_000) sitemapUrls.push(...extractSitemapLocations(grandBody, grandchild, hosts));
                }
              } else sitemapUrls.push(...childLocations);
            } catch (error) { console.warn("Sitemap child failed:", source.slug, error.message); }
            if (sitemapUrls.length >= 10000) break;
          }
        } else sitemapUrls.push(...locations);
      } catch (error) { console.warn("Sitemap read failed:", source.slug, error.message); }
      if (sitemapUrls.length >= 1000) break;
    }
    sitemapUrls = [...new Set(sitemapUrls)].filter((value) => {
      const url = safeHttpsUrl(value);
      return url && !isCatalogListingUrl(source.slug, url.href) && isLikelyDetailUrl(source.slug, url.href) &&
        !/\.(?:jpg|jpeg|png|gif|webp|svg|css|js|xml|pdf|zip|rar|7z|exe|msi|apk|torrent)(?:$|\?)/i.test(url.pathname);
    });
  }
  if (!sitemapUrls.length) {
    await env.DB.prepare("INSERT INTO source_sitemap_state(source_slug,sitemap_urls_json,next_index,updated_at) VALUES (?,?,0,CURRENT_TIMESTAMP) ON CONFLICT(source_slug) DO UPDATE SET sitemap_urls_json=excluded.sitemap_urls_json,next_index=0,updated_at=CURRENT_TIMESTAMP")
      .bind(source.slug, JSON.stringify({ urls: [], discovered_at: new Date().toISOString() })).run();
    return { items: [], nextIndex: 0, discovered: 0 };
  }
  const start = Number(state?.next_index || 0) % sitemapUrls.length;
  const batch = sitemapUrls.slice(start, start + 24);
  const items = [];
  for (const pageUrl of batch) {
    try {
      const response = await fetchAllowlisted(pageUrl, hosts, { Accept: "text/html,application/xhtml+xml" });
      if (!response.ok) continue;
      const length = Number(response.headers.get("content-length") || 0);
      if (length > 2_000_000) continue;
      const body = await response.text();
      if (body.length > 2_000_000 || !/html/i.test(response.headers.get("content-type") || "text/html")) continue;
      const detailResponse = new Response(body, { headers: { "content-type": "text/html; charset=utf-8" } });
      const [metadata, downloads] = await Promise.all([
        parseHtmlMetadata(detailResponse.clone(), pageUrl),
        parseHtmlDownloads(detailResponse.clone(), pageUrl, source)
      ]);
      const title = cleanString(metadata.title, 200).replace(/\s*[|｜–—-]\s*[^|｜–—-]{1,80}$/, "").trim();
      if (!title || /^(首页|home|登录|注册|搜索|分类|游戏大全|404|not found)$/i.test(title)) continue;
      items.push({
        title, description: cleanString(metadata.description, 4000), cover_url: metadata.cover_url || null,
        category: source.kind || "未分类",
        game_type: source.kind === "mobile" ? "mobile" : (source.kind === "online" || source.kind === "retro" ? source.kind : "pc"),
        instructions: metadata.instructions || "", source_slug: source.slug, source_url: pageUrl, tags: metadata.tags || [], downloads,
        play_url: (source.kind === "online" || source.kind === "retro") ? pageUrl : null, embed_allowed: (source.kind === "online" || source.kind === "retro") && canInlineFrameSource(source.slug)
      });
    } catch (error) { console.warn("Sitemap detail failed:", source.slug, error.message); }
  }
  const nextIndex = start + batch.length >= sitemapUrls.length ? 0 : start + batch.length;
  await env.DB.prepare("INSERT INTO source_sitemap_state(source_slug,sitemap_urls_json,next_index,updated_at) VALUES (?,?,?,CURRENT_TIMESTAMP) ON CONFLICT(source_slug) DO UPDATE SET sitemap_urls_json=excluded.sitemap_urls_json,next_index=excluded.next_index,updated_at=CURRENT_TIMESTAMP")
    .bind(source.slug, JSON.stringify({ urls: sitemapUrls, discovered_at: discoveredAt && Number.isFinite(discoveredAt) && sitemapAge <= 86400000 ? new Date(discoveredAt).toISOString() : new Date().toISOString() }), nextIndex).run();
  return { items, nextIndex, discovered: sitemapUrls.length };
}


function normalizeMetadataTitle(value) {
  return String(value || "").normalize("NFKC").toLowerCase()
    .replace(/\.(exe|zip|rar|7z)$/i, "")
    .replace(/[\s\p{P}\p{S}_\-:：'"“”‘’（）()[\]【】]+/gu, "");
}
function inferMetadataTags(game, values = [], platforms = []) {
  const tags = new Set(parseTags(values));
  const category = cleanString(game.category, 40);
  if (category && category !== "未分类" && !["pc","online","retro","mobile"].includes(category.toLowerCase())) tags.add(category);
  const platformSet = new Set(platforms);
  if (platformSet.has("mobile")) tags.add("手机游戏");
  if (platformSet.has("browser") || game.game_type === "online") tags.add("在线游戏");
  if (platformSet.has("retro") || game.game_type === "retro") tags.add("怀旧游戏");
  if (platformSet.has("pc") || game.game_type === "pc") tags.add("PC游戏");
  const text = [game.title, game.title_en, game.description, category, ...values].join(" ").toLowerCase();
  const rules = [
    ["动作", /动作|action|hack.?and.?slash/], ["冒险", /冒险|adventure/],
    ["角色扮演", /\brpg\b|角色扮演|role.?playing/], ["策略", /策略|strategy|tactical/],
    ["模拟经营", /模拟|经营|simulation|management|tycoon/], ["射击", /射击|shooter|fps|战术射击/],
    ["竞速", /竞速|赛车|racing|driving/], ["体育", /体育|运动|sports?/],
    ["益智", /益智|解谜|puzzle|brain.?teaser/], ["休闲", /休闲|casual/],
    ["恐怖", /恐怖|惊悚|horror/], ["生存", /生存|survival/],
    ["多人", /多人|multiplayer|co.?op|pvp/], ["独立游戏", /独立|indie/],
    ["平台跳跃", /平台跳跃|platformer/], ["格斗", /格斗|fighting/],
    ["音乐节奏", /音乐|节奏|rhythm|music game/], ["开放世界", /开放世界|open.?world/],
    ["沙盒", /沙盒|sandbox/], ["卡牌", /卡牌|card game|deck.?builder/]
  ];
  for (const [tag, pattern] of rules) if (pattern.test(text)) tags.add(tag);
  return [...tags].filter(Boolean).slice(0, 30);
}

let igdbTokenCache = null;
async function getIgdbToken(env) {
  const clientId = env.IGDB_CLIENT_ID;
  const clientSecret = env.IGDB_CLIENT_SECRET;
  if (!clientId || !clientSecret) return null;
  if (igdbTokenCache && igdbTokenCache.expiresAt > Date.now() + 60000) return igdbTokenCache.token;
  const tokenUrl = new URL("https://id.twitch.tv/oauth2/token");
  tokenUrl.search = new URLSearchParams({ client_id:clientId, client_secret:clientSecret, grant_type:"client_credentials" }).toString();
  const response = await fetch(tokenUrl, { method:"POST" });
  if (!response.ok) return null;
  const data = await response.json();
  if (!data.access_token) return null;
  igdbTokenCache = { token:data.access_token, expiresAt:Date.now() + Number(data.expires_in || 3600) * 1000 };
  return igdbTokenCache.token;
}
async function enrichIgdbMetadata(game, env) {
  const clientId = env.IGDB_CLIENT_ID;
  const token = await getIgdbToken(env);
  if (!clientId || !token) return null;
  const query = cleanString(game.title_en || game.title, 100).replace(/[\r\n]/g," ").replace(/\\/g,"\\\\").replace(/"/g,'\\"');
  if (!query) return null;
  const response = await fetch("https://api.igdb.com/v4/games", {
    method:"POST",
    headers:{ "Client-ID":clientId, Authorization:"Bearer "+token, "Content-Type":"text/plain" },
    body:'search "'+query+'"; fields name,summary,genres.name,platforms.name,cover.url; limit 10;'
  });
  if (!response.ok) return null;
  const results = await response.json();
  const wanted = new Set([normalizeMetadataTitle(game.title),normalizeMetadataTitle(game.title_en)].filter(Boolean));
  const exact = (Array.isArray(results) ? results : []).filter((item) => wanted.has(normalizeMetadataTitle(item.name)));
  if (exact.length !== 1) return null;
  const item = exact[0];
  const steamSource = await getSource(env,"steam");
  const coverHosts = steamSource ? parseJsonArray(steamSource.image_hosts_json) : ["images.igdb.com"];
  let cover = null;
  const rawCover = item.cover?.url ? "https:" + String(item.cover.url).replace(/^https?:/,"").replace("/t_thumb/","/t_cover_big/") : "";
  const coverUrl = safeHttpsUrl(rawCover);
  if (coverUrl && hostAllowed(coverUrl,coverHosts)) cover=coverUrl.href;
  const genres = Array.isArray(item.genres) ? item.genres.map((entry)=>entry.name).filter(Boolean) : [];
  const platforms = Array.isArray(item.platforms) ? item.platforms.map((entry)=>entry.name).filter(Boolean) : [];
  return { description:cleanString(item.summary || "",5000), cover_url:cover, tags:[...genres,...platforms].slice(0,30), category:genres[0] || "", provider:"igdb" };
}

async function enrichSteamMetadata(game, env) {
  if (game.game_type !== "pc") return null;
  const query = cleanString(game.title_en || game.title, 100);
  if (!query) return null;
  const searchUrl = new URL("https://store.steampowered.com/api/storesearch/");
  // Match the source-language title first; request Simplified Chinese only from appdetails.
  const searchLanguage = containsCyrillic(query) ? "ru" : "english";
  searchUrl.search = new URLSearchParams({ term: query, l: searchLanguage, cc: "cn" }).toString();
  const searchResponse = await fetch(searchUrl, { headers: { Accept: "application/json", "User-Agent": "SteamGameHub/1.0" } });
  if (!searchResponse.ok) return null;
  const searchData = await searchResponse.json();
  const wanted = new Set([normalizeMetadataTitle(game.title), normalizeMetadataTitle(game.title_en)].filter(Boolean));
  const exact = (Array.isArray(searchData.items) ? searchData.items : []).filter((item) => wanted.has(normalizeMetadataTitle(item.name)));
  if (exact.length !== 1) return null;
  const appId = Number(exact[0].id);
  if (!Number.isSafeInteger(appId) || appId <= 0) return null;
  const detailUrl = new URL("https://store.steampowered.com/api/appdetails");
  detailUrl.search = new URLSearchParams({ appids: String(appId), l: "schinese", cc: "cn" }).toString();
  const detailResponse = await fetch(detailUrl, { headers: { Accept: "application/json", "User-Agent": "SteamGameHub/1.0" } });
  if (!detailResponse.ok) return null;
  const detailJson = await detailResponse.json();
  const entry = detailJson[String(appId)];
  if (!entry?.success || !entry.data) return null;
  const data = entry.data;
  const steamSource = await getSource(env, "steam");
  const image = safeHttpsUrl(data.header_image || "");
  const imageHosts = steamSource ? parseJsonArray(steamSource.image_hosts_json) : ["cdn.akamai.steamstatic.com","cdn.cloudflare.steamstatic.com","shared.akamai.steamstatic.com"];
  const cover = image && hostAllowed(image, imageHosts) ? image.href : null;
  const genres = Array.isArray(data.genres) ? data.genres.map((item) => item.description).filter(Boolean) : [];
  const categories = Array.isArray(data.categories) ? data.categories.map((item) => item.description).filter(Boolean) : [];
  return { title: cleanString(data.name || "", 200), description: cleanString(data.short_description || data.detailed_description || "", 5000), cover_url: cover, tags: [...genres, ...categories].slice(0,30), category: genres[0] || "", provider: "steam" };
}

async function enrichSteamGridArtwork(game, env) {
  const apiKey = env.STEAMGRIDDB_API_KEY;
  if (!apiKey) return null;
  const query = cleanString(game.title_en || game.title, 100);
  if (!query) return null;
  const headers = { Accept: "application/json", Authorization: "Bearer " + apiKey };
  const searchUrl = "https://www.steamgriddb.com/api/v2/search/autocomplete/" + encodeURIComponent(query);
  const searchResponse = await fetch(searchUrl, { headers });
  if (!searchResponse.ok) return null;
  const searchData = await searchResponse.json();
  const wanted = new Set([normalizeMetadataTitle(game.title),normalizeMetadataTitle(game.title_en)].filter(Boolean));
  const exact = (Array.isArray(searchData.data) ? searchData.data : []).filter((item) => wanted.has(normalizeMetadataTitle(item.name)));
  if (exact.length !== 1) return null;
  const gridsUrl = new URL("https://www.steamgriddb.com/api/v2/grids/game/" + Number(exact[0].id));
  gridsUrl.search = new URLSearchParams({ dimensions:"600x900", types:"static", nsfw:"false", humor:"false" }).toString();
  const gridsResponse = await fetch(gridsUrl, { headers });
  if (!gridsResponse.ok) return null;
  const gridsData = await gridsResponse.json();
  const artwork = (Array.isArray(gridsData.data) ? gridsData.data : []).find((item) => {
    const url = safeHttpsUrl(item.url || "");
    return url && hostAllowed(url,["cdn2.steamgriddb.com","cdn.steamgriddb.com"]);
  });
  return artwork ? { cover_url: artwork.url, provider:"steamgriddb" } : null;
}


const TRANSLATION_ENDPOINTS = [
  "https://translate.fedilab.app/translate",
  "https://translate.cutie.dating/translate",
  "https://translate.argosopentech.com/translate",
  "https://libretranslate.de/translate"
];

async function translateToSimplifiedChinese(value) {
  const input = cleanString(value, 3000);
  if (!input || !needsSimplifiedChinese(input)) return "";
  for (const endpoint of TRANSLATION_ENDPOINTS) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 2500);
    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "content-type": "application/json", "accept": "application/json" },
        body: JSON.stringify({ q: input, source: "auto", target: "zh", format: "text" }),
        signal: controller.signal
      });
      if (!response.ok) continue;
      const data = await response.json();
      const translated = cleanString(data.translatedText || "", 5000);
      if (translated && translated !== input) return translated;
    } catch (error) {
      console.warn("Public translation mirror unavailable:", endpoint, error.message);
    } finally {
      clearTimeout(timeout);
    }
  }
  return "";
}

async function enrichMissingGameTranslations(env, limit = 3) {
  if (!env.DB) return { translated: 0, examined: 0 };
  const rows = await env.DB.prepare(`
    SELECT g.id, g.title, g.title_en, g.game_type, g.description, g.instructions, g.category,
      COALESCE(g.localized_json,'{}') AS localized_json,
      (SELECT GROUP_CONCAT(t.name, '|') FROM game_tags gt JOIN tags t ON t.id=gt.tag_id WHERE gt.game_id=g.id) AS tags
    FROM games g
    WHERE g.status='published'
      AND EXISTS (SELECT 1 FROM game_sources gs JOIN sources s ON s.slug=gs.source_slug
        WHERE gs.game_id=g.id AND gs.source_slug='byrut' AND s.enabled=1)
      AND (
        COALESCE(json_extract(g.localized_json,'$.done'),0) != 1
        OR COALESCE(json_extract(g.localized_json,'$.version'),0) != 3
      )
      AND (
        g.title GLOB '*[A-Za-z]*' OR g.title GLOB '*[А-Яа-яЁё]*'
        OR g.description GLOB '*[A-Za-z]*' OR g.description GLOB '*[А-Яа-яЁё]*'
        OR g.instructions GLOB '*[A-Za-z]*' OR g.instructions GLOB '*[А-Яа-яЁё]*'
        OR g.category GLOB '*[A-Za-z]*' OR g.category GLOB '*[А-Яа-яЁё]*'
        OR EXISTS (SELECT 1 FROM game_tags pending_gt JOIN tags pending_t ON pending_t.id=pending_gt.tag_id
          WHERE pending_gt.game_id=g.id AND (pending_t.name GLOB '*[A-Za-z]*' OR pending_t.name GLOB '*[А-Яа-яЁё]*'))
      )
      AND (json_extract(g.localized_json,'$.retry_at') IS NULL OR datetime(json_extract(g.localized_json,'$.retry_at')) <= CURRENT_TIMESTAMP)
    ORDER BY g.id ASC
    LIMIT ?
  `).bind(Math.max(1, Math.min(3, limit))).all();
  let translatedCount = 0;
  let failedCount = 0;
  for (const row of (rows.results || [])) {
    const localized = parseGameTranslations(row.localized_json);
    const fields = [
      ["title", row.title, "original_title"],
      ["description", row.description, "original_description"],
      ["instructions", row.instructions, "original_instructions"],
      ["category", row.category, "original_category"]
    ];
    // One translation request per game per cron tick keeps the batch bounded.
    const candidate = fields.find(([key, value]) => needsSimplifiedChinese(value) && !localized[key]);
    const rawTags = row.tags ? row.tags.split("|").filter(Boolean).slice(0, 8) : [];
    const translatedTags = Array.isArray(localized.tags) ? localized.tags.slice(0, 8) : [...rawTags];
    let failed = false;
    if (candidate) {
      const [key, value, originalKey] = candidate;
      let preferredTranslation = "";
      if (row.game_type === "pc" && (key === "title" || key === "description")) {
        const checkedAt = Date.parse(localized.steam_metadata_checked_at || "");
        if (!localized.steam_metadata || !Number.isFinite(checkedAt) || Date.now() - checkedAt > 86400000) {
          try {
            const steamMetadata = await enrichSteamMetadata(row, env);
            localized.steam_metadata = {
              title: cleanString(steamMetadata?.title || "", 200),
              description: cleanString(steamMetadata?.description || "", 5000)
            };
          } catch (error) {
            console.warn("Steam Chinese localization lookup failed:", row.title, error?.message || error);
            localized.steam_metadata = { title: "", description: "" };
          }
          localized.steam_metadata_checked_at = new Date().toISOString();
        }
        preferredTranslation = key === "title"
          ? localized.steam_metadata?.title || ""
          : localized.steam_metadata?.description || "";
      }
      const result = preferredTranslation && !needsSimplifiedChinese(preferredTranslation)
        ? preferredTranslation
        : await translateToSimplifiedChinese(value);
      if (result) {
        localized[key] = result;
        localized[originalKey] = value;
        translatedCount++;
      } else {
        failed = true;
        failedCount++;
      }
    } else {
      const tagIndex = rawTags.findIndex((tag, index) =>
        needsSimplifiedChinese(tag) && (!translatedTags[index] || translatedTags[index] === tag));
      if (tagIndex >= 0) {
        const result = await translateToSimplifiedChinese(rawTags[tagIndex]);
        if (result) {
          translatedTags[tagIndex] = result;
          localized.tags = translatedTags.concat(rawTags.slice(8));
          translatedCount++;
        } else {
          failed = true;
          failedCount++;
        }
      }
    }
    localized.version = 3;
    if (failed) {
      localized.done = false;
      localized.retry_at = new Date(Date.now() + 6 * 60 * 60 * 1000).toISOString();
    } else {
      delete localized.retry_at;
      const stillNeedsTranslation = fields.some(([key, value]) => needsSimplifiedChinese(value) && !localized[key]);
      const stillNeedsTagTranslation = rawTags.some((tag, index) =>
        needsSimplifiedChinese(tag) && (!translatedTags[index] || translatedTags[index] === tag));
      localized.done = !stillNeedsTranslation && !stillNeedsTagTranslation;
      if (rawTags.length) localized.tags = translatedTags.concat(rawTags.slice(8));
    }
    await env.DB.prepare("UPDATE games SET localized_json=? WHERE id=?")
      .bind(JSON.stringify(localized), row.id).run();
  }
  return { translated: translatedCount, failed: failedCount, examined: (rows.results || []).length };
}

async function enrichMissingGameMetadata(env, limit = 2) {
  const due = await env.DB.prepare("SELECT g.id,g.title,g.title_en,g.description,g.cover_url,g.category,g.game_type,(SELECT COUNT(*) FROM game_tags gt WHERE gt.game_id=g.id) AS tag_count FROM games g LEFT JOIN game_metadata_state ms ON ms.game_id=g.id WHERE g.status='published' AND (g.description='' OR g.cover_url IS NULL OR NOT EXISTS (SELECT 1 FROM game_tags gx WHERE gx.game_id=g.id)) AND (ms.game_id IS NULL OR (ms.status IN ('pending','partial','error','running') AND ms.attempts<6 AND ms.next_retry_at<=CURRENT_TIMESTAMP)) ORDER BY CASE WHEN g.description='' THEN 0 ELSE 1 END,g.id LIMIT ?").bind(Math.max(1,Math.min(5,limit))).all();
  let processed = 0;
  for (const game of due.results || []) {
    const previous = await env.DB.prepare("SELECT attempts FROM game_metadata_state WHERE game_id=?").bind(game.id).first();
    const nextAttempt = Number(previous?.attempts || 0) + 1;
    await env.DB.prepare("INSERT INTO game_metadata_state(game_id,attempts,status,next_retry_at,updated_at) VALUES (?,?,'running',datetime('now','+15 minutes'),CURRENT_TIMESTAMP) ON CONFLICT(game_id) DO UPDATE SET attempts=excluded.attempts,status='running',next_retry_at=excluded.next_retry_at,updated_at=CURRENT_TIMESTAMP,last_error=NULL").bind(game.id,nextAttempt).run();
    try {
      let description = game.description || "";
      let coverUrl = game.cover_url || null;
      let coverSource = null;
      let provider = null;
      let category = "";
      const collectedTags = [];
      const platformRows = await env.DB.prepare("SELECT platform FROM game_platforms WHERE game_id=?").bind(game.id).all();
      const platforms = (platformRows.results || []).map((row) => row.platform);
      const sourceRows = await env.DB.prepare("SELECT s.slug,s.feed_hosts_json,s.image_hosts_json,gs.source_url FROM game_sources gs JOIN sources s ON s.slug=gs.source_slug WHERE gs.game_id=? AND s.enabled=1 AND gs.source_url!=s.homepage ORDER BY s.slug LIMIT 3").bind(game.id).all();
      for (const source of sourceRows.results || []) {
        if (description && coverUrl && collectedTags.length) break;
        try {
          const page = safeHttpsUrl(source.source_url);
          const feedHosts = parseJsonArray(source.feed_hosts_json);
          if (!page || !hostAllowed(page,feedHosts)) continue;
          const response = await fetchAllowlisted(page.href,feedHosts,{Accept:"text/html,application/xhtml+xml"});
          if (!response.ok) continue;
          const size = Number(response.headers.get("content-length") || 0);
          if (size > 1500000) continue;
          const body = await response.text();
          if (body.length > 1500000) continue;
          const meta = await parseHtmlMetadata(new Response(body,{headers:{"content-type":"text/html; charset=utf-8"}}),page.href);
          if (!description && meta.description) { description=meta.description; provider=source.slug; }
          if (!coverUrl && meta.cover_url) {
            const image=safeHttpsUrl(meta.cover_url);
            if (image && hostAllowed(image,parseJsonArray(source.image_hosts_json))) { coverUrl=image.href; coverSource=source.slug; provider ||= source.slug; }
          }
          collectedTags.push(...(meta.tags || []));
        } catch(error) { console.warn("Metadata source detail failed",source.slug,error?.message || error); }
      }
      if (!description || !coverUrl || !collectedTags.length) {
        try {
          const igdb=await enrichIgdbMetadata(game,env);
          if (igdb) {
            if (!description && igdb.description) description=igdb.description;
            if (!coverUrl && igdb.cover_url) { coverUrl=igdb.cover_url; coverSource="steam"; }
            collectedTags.push(...igdb.tags);
            category ||= igdb.category;
            provider ||= igdb.provider;
          }
        } catch(error) { console.warn("IGDB metadata enrichment failed",game.title,error?.message || error); }
      }
      if ((!description || !coverUrl || !collectedTags.length) && game.game_type==="pc") {
        try {
          const steam=await enrichSteamMetadata(game,env);
          if (steam) {
            if (!description && steam.description) description=steam.description;
            if (!coverUrl && steam.cover_url) { coverUrl=steam.cover_url; coverSource="steam"; }
            collectedTags.push(...steam.tags);
            category ||= steam.category;
            provider ||= steam.provider;
          }
        } catch(error) { console.warn("Steam metadata enrichment failed",game.title,error?.message || error); }
      }
      if (!coverUrl) {
        try {
          const artwork=await enrichSteamGridArtwork(game,env);
          if (artwork?.cover_url) { coverUrl=artwork.cover_url; coverSource="steam"; provider ||= artwork.provider; }
        } catch(error) { console.warn("SteamGridDB artwork enrichment failed",game.title,error?.message || error); }
      }
      const tags=inferMetadataTags({...game,description,category:category || game.category},collectedTags,platforms);
      for (const tag of tags) {
        await env.DB.prepare("INSERT OR IGNORE INTO tags(name) VALUES (?)").bind(tag).run();
        const tagRow=await env.DB.prepare("SELECT id FROM tags WHERE name=?").bind(tag).first();
        if (tagRow) await env.DB.prepare("INSERT OR IGNORE INTO game_tags(game_id,tag_id) VALUES (?,?)").bind(game.id,tagRow.id).run();
      }
      await env.DB.prepare("UPDATE games SET description=CASE WHEN description='' AND ?!='' THEN ? ELSE description END,cover_url=COALESCE(cover_url,?),cover_source_slug=CASE WHEN cover_url IS NULL AND ? IS NOT NULL THEN ? ELSE cover_source_slug END,category=CASE WHEN category='未分类' AND ?!='' THEN ? ELSE category END,updated_at=CURRENT_TIMESTAMP WHERE id=?").bind(description,description,coverUrl,coverSource,coverSource,category,category,game.id).run();
      const refreshed=await env.DB.prepare("SELECT description,cover_url,(SELECT COUNT(*) FROM game_tags WHERE game_id=?) AS tag_count FROM games WHERE id=?").bind(game.id,game.id).first();
      const complete=Boolean(refreshed?.description && refreshed?.cover_url && Number(refreshed?.tag_count || 0)>0);
      await env.DB.prepare("UPDATE game_metadata_state SET status=?,provider=?,match_confidence=?,next_retry_at=CASE WHEN ?='complete' THEN '9999-12-31 23:59:59' ELSE datetime('now','+7 days') END,last_error=NULL,updated_at=CURRENT_TIMESTAMP WHERE game_id=?").bind(complete?"complete":"partial",provider,provider==="steam"?1:null,complete?"complete":"partial",game.id).run();
      processed++;
    } catch(error) {
      await env.DB.prepare("UPDATE game_metadata_state SET status='error',next_retry_at=datetime('now',?),last_error=?,updated_at=CURRENT_TIMESTAMP WHERE game_id=?").bind(nextAttempt>=5?"+30 days":"+1 day",cleanString(error?.message || String(error),300),game.id).run();
      console.warn("Game metadata enrichment failed",game.id,error?.message || error);
    }
  }
  return {processed};
}

function extractJsonNextPageUrl(body, headers, currentUrl) {
  const linkHeader = headers?.get?.("link") || "";
  const headerNext = linkHeader.match(/<([^>]+)>\s*;\s*rel=["']?next["']?/i)?.[1];
  if (headerNext) {
    const candidate = absoluteUrl(headerNext, currentUrl);
    if (candidate && candidate !== currentUrl) return candidate;
  }
  let payload;
  try { payload = JSON.parse(body); } catch { return ""; }
  const queue = [{ value: payload, depth: 0 }];
  const visited = new Set();
  const objects = [];
  while (queue.length && objects.length < 100) {
    const item = queue.shift();
    const value = item.value;
    if (!value || typeof value !== "object" || visited.has(value) || item.depth > 6) continue;
    visited.add(value);
    if (!Array.isArray(value)) objects.push(value);
    for (const child of Object.values(value)) {
      if (child && typeof child === "object") queue.push({ value: child, depth: item.depth + 1 });
    }
  }
  const nextKeys = ["next_url", "nextUrl", "next_page_url", "nextPageUrl", "next_page_link", "nextPageLink", "next"];
  for (const object of objects) {
    for (const key of nextKeys) {
      let value = object[key];
      if (value && typeof value === "object") value = value.href || value.url || value.link || "";
      if (typeof value !== "string" || !value.trim() || !/^(?:https?:\/\/|\/|\?)/i.test(value.trim())) continue;
      const candidate = absoluteUrl(value.trim(), currentUrl);
      if (candidate && candidate !== currentUrl) return candidate;
    }
  }
  const numberValue = (keys) => {
    for (const object of objects) {
      for (const key of keys) {
        const value = Number(object[key]);
        if (Number.isFinite(value) && value > 0) return value;
      }
    }
    return 0;
  };
  const totalPages = Number(headers?.get?.("x-wp-totalpages") || headers?.get?.("x-total-pages") || 0) ||
    numberValue(["total_pages", "totalPages", "last_page", "lastPage", "pages"]);
  const currentPageFromBody = numberValue(["current_page", "currentPage", "page_number", "pageNumber", "page"]);
  const url = new URL(currentUrl);
  const pageKeys = ["page", "paged", "pn", "pageNo", "pageNum", "currentPage", "current_page"];
  const pageKey = pageKeys.find((key) => url.searchParams.has(key)) || "page";
  const pageFromUrl = Number(url.searchParams.get(pageKey) || 1);
  const currentPage = currentPageFromBody || (Number.isFinite(pageFromUrl) && pageFromUrl > 0 ? pageFromUrl : 1);
  const hasMore = objects.some((object) =>
    ["has_more", "hasMore", "has_next", "hasNext", "has_next_page", "hasNextPage"].some((key) =>
      object[key] === true || object[key] === 1 || object[key] === "true"
    )
  );
  if (hasMore || (totalPages && currentPage < totalPages)) {
    url.searchParams.set(pageKey, String(currentPage + 1));
    return url.href;
  }
  return "";
}

async function collectFeeds(env, onlySourceSlug = null) {
  if (!env.DB) return { collected: 0 };
  const sources = onlySourceSlug
    ? await env.DB.prepare("SELECT * FROM sources WHERE enabled=1 AND feed_url IS NOT NULL AND feed_format IS NOT NULL AND kind NOT IN ('online','retro') AND slug='byrut' AND slug=? ORDER BY slug").bind(onlySourceSlug).all()
    : await env.DB.prepare("SELECT * FROM sources WHERE enabled=1 AND feed_url IS NOT NULL AND feed_format IS NOT NULL AND kind NOT IN ('online','retro') AND slug='byrut' ORDER BY slug").all();
  let collected = 0;
  const sourceResults = [];
  for (const source of (sources.results || [])) {
    const feedUrl = safeHttpsUrl(source.feed_url);
    const feedHosts = parseJsonArray(source.feed_hosts_json);
    if (!feedUrl || !hostAllowed(feedUrl, feedHosts)) {
      const reason = !feedUrl ? "采集地址不是可用的 HTTPS 地址" : "采集地址不在来源主机白名单中";
      sourceResults.push({ slug: source.slug, status: "blocked", error: reason });
      try {
        await env.DB.prepare("INSERT INTO source_collection_stats(source_slug,last_run_at,last_status,last_error) VALUES (?,CURRENT_TIMESTAMP,'blocked',?) ON CONFLICT(source_slug) DO UPDATE SET last_run_at=CURRENT_TIMESTAMP,last_status='blocked',last_error=excluded.last_error")
          .bind(source.slug, reason).run();
      } catch {}
      continue;
    }
    try {
      let items = [];
      if (source.feed_format === "html") {
        let selectors = {};
        try { selectors = JSON.parse(source.html_selectors_json || "{}"); } catch {}
        const configuredJsonUrls = Array.isArray(selectors.json_urls) ? selectors.json_urls : [];
        const feedUrls = buildSourceCatalogUrls({
          slug: source.slug, feed_url: source.feed_url, homepage: source.homepage, html_selectors: selectors
        }).filter((value) => {
          const parsed = safeHttpsUrl(value);
          return parsed && hostAllowed(parsed, feedHosts);
        });
        const crawlState = await env.DB.prepare("SELECT next_page_url FROM source_crawl_state WHERE source_slug=?").bind(source.slug).first();
        let savedState = {};
        try { savedState = JSON.parse(crawlState?.next_page_url || "{}"); } catch {}
        // Backward compatible with the earlier flat { catalogUrl: nextPageUrl } cursor format.
        const cursors = savedState.pages && typeof savedState.pages === "object" && !Array.isArray(savedState.pages)
          ? savedState.pages : (savedState && typeof savedState === "object" && !Array.isArray(savedState) ? savedState : {});
        const apiCursors = savedState.api_pages && typeof savedState.api_pages === "object" ? savedState.api_pages : {};
        let catalogIndex = Math.max(0, Number(savedState.catalog_index) || 0) % Math.max(1, feedUrls.length);
        const sourceBatchLimit = source.slug === "xkkgame" ? 360 : 100;
        // Reserve room for sitemap detail pages; otherwise a full catalog batch starves sitemap URLs forever.
        const catalogBatchLimit = source.slug === "xkkgame" ? 180 : 120;
        let discoveredApiUrls = [];
        let apiDiscoveryAttempted = false;
        let processedCatalogs = 0;
        while (processedCatalogs < feedUrls.length && items.length < catalogBatchLimit) {
          const catalogUrl = feedUrls[catalogIndex];
          let pageUrl = cursors[catalogUrl] || catalogUrl;
          const visitedPages = new Set();
          for (let pageIndex = 0; pageIndex < 3 && pageUrl && !visitedPages.has(pageUrl); pageIndex++) {
            visitedPages.add(pageUrl);
            const response = await fetchAllowlisted(pageUrl, feedHosts, { Accept: "text/html,application/xhtml+xml,application/json,application/rss+xml,application/xml,text/xml;q=0.9" });
            if (!response.ok) throw new Error("目录请求失败 HTTP " + response.status + ": " + pageUrl);
            const feedLength = Number(response.headers.get("content-length") || 0);
            if (feedLength > 5_000_000) break;
            const body = await response.text();
            if (body.length > 5_000_000) break;
            if (!apiDiscoveryAttempted) {
              discoveredApiUrls = await discoverJsonApiUrls(body, pageUrl, feedHosts);
              discoveredApiUrls.push(...await discoverWordPressApiUrls(source, pageUrl, feedHosts));
              discoveredApiUrls = [...new Set(discoveredApiUrls)].slice(0, 8);
              apiDiscoveryAttempted = true;
            }
            const jsonItems = parseJsonCatalog(body, source, pageUrl);
            const pageItems = jsonItems.length ? jsonItems : await parseHtmlCatalog(new Response(body, { headers: { "content-type": "text/html; charset=utf-8" } }), source, pageUrl);
            items.push(...pageItems.map((item) => ({ ...item, catalog_url: catalogUrl, game_type: inferGamePlatforms(item, source.slug, catalogUrl).includes("mobile") ? "mobile" : item.game_type, cover_source_slug: source.slug,
              // A catalog/detail URL is not automatically a playable game URL.
              // Only an explicitly extracted play_url/game_url/embed_url can enter the online-play field.
              play_url: (source.kind === "online" || source.kind === "retro")
                ? (normalizePlayUrl(item.play_url || item.game_url || item.embed_url || null))
                : null,
              embed_allowed: Boolean(item.play_url || item.game_url || item.embed_url) &&
                (source.kind === "online" || source.kind === "retro") && canInlineFrameSource(source.slug), downloads: (Array.isArray(item.downloads) ? item.downloads : []) })));
            const nextPage = await findNextCatalogPage(body, source, pageUrl);
            if (!nextPage || nextPage === pageUrl) {
              pageUrl = catalogUrl;
              break;
            }
            pageUrl = nextPage;
            if (items.length >= catalogBatchLimit) break;
          }
          cursors[catalogUrl] = pageUrl || catalogUrl;
          processedCatalogs++;
          // If this catalog still has a next page, resume it next time; otherwise rotate categories.
          if (items.length >= catalogBatchLimit && pageUrl !== catalogUrl) break;
          catalogIndex = (catalogIndex + 1) % feedUrls.length;
        }
        await env.DB.prepare(`INSERT INTO source_crawl_state(source_slug,next_page_url,updated_at) VALUES (?,?,CURRENT_TIMESTAMP)
          ON CONFLICT(source_slug) DO UPDATE SET next_page_url=excluded.next_page_url,updated_at=CURRENT_TIMESTAMP`)
          .bind(source.slug, JSON.stringify({ pages: cursors, api_pages: apiCursors, catalog_index: catalogIndex })).run();
        for (const apiUrl of discoveredApiUrls.slice(0, source.slug === "xkkgame" ? 8 : 5)) {
          try {
            const apiBase = safeHttpsUrl(apiUrl);
            if (!apiBase || !hostAllowed(apiBase, feedHosts)) continue;
            const isWordPressCollection = /\/wp-json\/wp\/v2\//i.test(apiBase.pathname);
            let requestUrl = typeof apiCursors[apiUrl] === "string" && /^https:\/\//i.test(apiCursors[apiUrl])
              ? apiCursors[apiUrl]
              : apiBase.href;
            const savedApiUrl = typeof apiCursors[apiUrl] === "string"
              ? safeHttpsUrl(apiCursors[apiUrl])
              : null;
            let pageNumber = Math.max(1,
              Number(apiCursors[apiUrl]) || Number(savedApiUrl?.searchParams.get("page")) ||
              Number(savedApiUrl?.searchParams.get("paged")) || Number(apiBase.searchParams.get("page")) || 1
            );
            for (let apiPageIndex = 0; apiPageIndex < 3; apiPageIndex++) {
              if (items.length >= sourceBatchLimit) break;
              if (isWordPressCollection && sourceBatchLimit - items.length < 100) break;
              const pageUrl = new URL(requestUrl);
              if (isWordPressCollection) {
                pageUrl.searchParams.set("per_page", "100");
                pageUrl.searchParams.set("page", String(pageNumber));
                pageUrl.searchParams.set("_embed", "1");
              }
              const apiResponse = await fetchAllowlisted(pageUrl.href, feedHosts, {
                Accept: "application/json,text/plain,*/*;q=0.8"
              });
              if (!apiResponse.ok) {
                if (apiPageIndex === 0) console.warn("Discovered JSON API returned HTTP", apiResponse.status, source.slug, pageUrl.href);
                delete apiCursors[apiUrl];
                break;
              }
              const apiBody = await apiResponse.text();
              if (apiBody.length > 5_000_000) {
                delete apiCursors[apiUrl];
                break;
              }
              const apiItems = parseJsonCatalog(apiBody, source, pageUrl.href);
              if (apiItems.length) items.push(...apiItems.map((item) => ({
                ...item, catalog_url: apiUrl, cover_source_slug: source.slug,
                play_url: (source.kind === "online" || source.kind === "retro")
                  ? (item.play_url || item.source_url || null) : (item.play_url || null),
                embed_allowed: (source.kind === "online" || source.kind === "retro") && canInlineFrameSource(source.slug)
              })));
              let nextApiUrl = extractJsonNextPageUrl(apiBody, apiResponse.headers, pageUrl.href);
              if (isWordPressCollection && !nextApiUrl) {
                const totalPages = Number(apiResponse.headers.get("x-wp-totalpages") || 0);
                if (totalPages && pageNumber < totalPages) {
                  const next = new URL(pageUrl.href);
                  next.searchParams.set("page", String(pageNumber + 1));
                  nextApiUrl = next.href;
                }
              }
              const next = nextApiUrl ? safeHttpsUrl(nextApiUrl) : null;
              if (!next || !hostAllowed(next, feedHosts) || next.href === pageUrl.href) {
                delete apiCursors[apiUrl];
                break;
              }
              requestUrl = next.href;
              apiCursors[apiUrl] = requestUrl;
              const nextPageNumber = Number(next.searchParams.get("page") || next.searchParams.get("paged") || next.searchParams.get("pn") || 0);
              if (nextPageNumber) pageNumber = nextPageNumber;
              if (apiPageIndex === 2 || items.length >= sourceBatchLimit) break;
            }
          } catch (error) {
            console.warn("Discovered JSON API failed:", source.slug, apiUrl, error.message);
          }
        }
                await env.DB.prepare(`INSERT INTO source_crawl_state(source_slug,next_page_url,updated_at) VALUES (?,?,CURRENT_TIMESTAMP)
          ON CONFLICT(source_slug) DO UPDATE SET next_page_url=excluded.next_page_url,updated_at=CURRENT_TIMESTAMP`)
          .bind(source.slug, JSON.stringify({ pages: cursors, api_pages: apiCursors, catalog_index: catalogIndex })).run();
        for (const rawJsonUrl of configuredJsonUrls) {
          const jsonUrl = safeHttpsUrl(rawJsonUrl);
          if (!jsonUrl || !hostAllowed(jsonUrl, feedHosts)) continue;
          const jsonResponse = await fetchAllowlisted(jsonUrl.href, feedHosts, { Accept: "application/json,text/plain,*/*;q=0.8" });
          if (!jsonResponse.ok) throw new Error("JSON 接口请求失败 HTTP " + jsonResponse.status + ": " + jsonUrl.href); const jsonBody = await jsonResponse.text(); if (jsonBody.length <= 5000000) items.push(...parseJsonCatalog(jsonBody, source, jsonUrl.href));
        }
      } else {
        const response = await fetchAllowlisted(feedUrl.href, feedHosts, { Accept: "text/html,application/xhtml+xml,application/json,application/rss+xml,application/xml,text/xml;q=0.9" });
        if (!response.ok) throw new Error("Feed 请求失败 HTTP " + response.status + ": " + feedUrl.href);
        const feedLength = Number(response.headers.get("content-length") || 0);
        if (feedLength > 5_000_000) continue;
        const body = await response.text();
        if (body.length > 5_000_000) continue;
        if (source.feed_format === "json") {
          items = parseJsonCatalog(body, source, feedUrl.href);
        } else if (source.feed_format === "rss") {
          items = parseRss(body, source.slug);
        }
      }
      if (source.feed_format === "html") {
        const sitemapBatch = await collectSitemapBatch(env, source);
        items.push(...sitemapBatch.items);
        sourceResults.push({ slug: source.slug, sitemap_discovered: sitemapBatch.discovered, sitemap_next_index: sitemapBatch.nextIndex });
        const downloadEnrichment = await enrichCatalogItemsWithDownloads(items, source, 8);
        sourceResults.push({ slug: source.slug, download_pages_checked: downloadEnrichment.checked, download_pages_matched: downloadEnrichment.matched, download_links_found: downloadEnrichment.links });
      }
      const seenItemUrls = new Set();
      const sourceImportLimit = source.slug === "xkkgame" ? 360 : 100;
      items = items.map((item) => ({ ...item, platforms: inferGamePlatforms(item, source.slug, item.catalog_url || item.source_url || feedUrl.href) }));
      items = items.filter((item) => {
        const url = item.source_url || item.url || "";
        if (!url || seenItemUrls.has(url)) return false;
        seenItemUrls.add(url);
        return true;
      }).slice(0, sourceImportLimit);
      const normalized = items.slice(0, sourceImportLimit).map((item) => ({ ...item, source_slug: item.source_slug || source.slug, source_kind: source.kind,
        sources: item.sources || [{ slug: source.slug, source_url: item.source_url || item.url || source.homepage }] }));
      const result = await importGames(env, normalized);
      collected += result.imported;
      const discoveredCount = Number(sourceResults.find((entry) => entry.slug === source.slug)?.sitemap_discovered || 0);
      await env.DB.prepare("INSERT INTO source_collection_stats(source_slug,last_run_at,last_status,last_found,last_imported,last_discovered,last_error) VALUES (?,CURRENT_TIMESTAMP,'ok',?,?,?,NULL) ON CONFLICT(source_slug) DO UPDATE SET last_run_at=CURRENT_TIMESTAMP,last_status='ok',last_found=excluded.last_found,last_imported=excluded.last_imported,last_discovered=excluded.last_discovered,last_error=NULL").bind(source.slug,items.length,result.imported,discoveredCount).run();
      sourceResults.push({ slug: source.slug, status: "ok", found: items.length, imported: result.imported, skipped_downloads: result.skippedDownloads });
    } catch (error) {
      sourceResults.push({ slug: source.slug, status: "error", error: cleanString(error.message, 300) });
      try { await env.DB.prepare("INSERT INTO source_collection_stats(source_slug,last_run_at,last_status,last_error) VALUES (?,CURRENT_TIMESTAMP,'error',?) ON CONFLICT(source_slug) DO UPDATE SET last_run_at=CURRENT_TIMESTAMP,last_status='error',last_error=excluded.last_error").bind(source.slug,cleanString(error.message,300)).run(); } catch {}
      console.error("Feed " + source.slug + " failed:", error.message);
    }
  }
  const configured = await env.DB.prepare("SELECT COUNT(*) AS total FROM sources WHERE enabled=1").first();
  const crawled = await env.DB.prepare("SELECT COUNT(*) AS total FROM sources WHERE enabled=1 AND feed_url IS NOT NULL AND feed_format IS NOT NULL").first();
  return { collected, enabled_sources: Number(configured?.total || 0), crawlable_sources: Number(crawled?.total || 0), sources: sourceResults };
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith("/api/")) {
      const asset = await env.ASSETS.fetch(request);
      if (request.method !== "GET" || !asset.ok) return asset;
      const headers = new Headers(asset.headers);
      if (url.pathname === "/admin.html") {
        headers.set("cache-control", "no-store");
      } else if (/\.(?:css|js)$/i.test(url.pathname) && url.searchParams.has("v")) {
        headers.set("cache-control", "public, max-age=31536000, immutable");
      } else if (/\.(?:css|js)$/i.test(url.pathname)) {
        headers.set("cache-control", "public, max-age=300, stale-while-revalidate=600");
      } else if (/\.(?:html)$/i.test(url.pathname) || url.pathname === "/") {
        headers.set("cache-control", "public, max-age=60, stale-while-revalidate=300");
      } else {
        headers.set("cache-control", "public, max-age=86400, stale-while-revalidate=604800");
      }
      return new Response(asset.body, { status: asset.status, statusText: asset.statusText, headers });
    }
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: { "access-control-allow-origin": url.origin, "access-control-allow-methods": "GET,POST,HEAD,OPTIONS", "access-control-allow-headers": "content-type,authorization,range,if-range" } });
    try {
      if (!env.DB && url.pathname !== "/api/health") return json({ error: "D1 数据库尚未绑定，请先完成数据库配置" }, 503);
      if (url.pathname === "/api/health") {
        if (!env.DB) return json({ ok: false, database: false, schema: false, error: "D1 binding DB missing" }, 503);
        try {
          await ensureCatalogSeed(request, env);
          const counts = await env.DB.prepare(`
            SELECT
              (SELECT COUNT(*) FROM games) AS database_games,
              (SELECT COUNT(*) FROM games WHERE status='published') AS published_games,
              (SELECT COUNT(*) FROM games g WHERE ${SEARCHABLE_GAME_WHERE}) AS searchable_games,
              (SELECT COUNT(*) FROM games WHERE status='published' AND game_type='pc') AS published_pc,
              (SELECT COUNT(*) FROM games WHERE status='published' AND game_type='mobile') AS published_mobile,
              (SELECT COUNT(*) FROM games WHERE status='published' AND game_type='online') AS published_online,
              (SELECT COUNT(*) FROM games WHERE status='published' AND game_type='retro') AS published_retro,
              (SELECT COUNT(DISTINCT gs.game_id) FROM game_sources gs JOIN sources s ON s.slug=gs.source_slug WHERE gs.source_slug='byrut' AND s.enabled=1) AS byrut_linked_games,
              (SELECT COUNT(*) FROM games g WHERE g.status='published' AND g.game_type NOT IN ('online','retro') AND NOT EXISTS (SELECT 1 FROM game_sources gs JOIN sources s ON s.slug=gs.source_slug WHERE gs.game_id=g.id AND gs.source_slug='byrut' AND s.enabled=1)) AS published_without_byrut_source,
              (SELECT COUNT(DISTINCT gs.game_id) FROM downloads d JOIN game_sources gs ON gs.id=d.game_source_id JOIN sources s ON s.slug=gs.source_slug WHERE gs.source_slug='byrut' AND s.enabled=1 AND d.is_authorized=1 AND d.status='active') AS games_with_downloads,
              (SELECT COUNT(DISTINCT gs.game_id) FROM downloads d JOIN game_sources gs ON gs.id=d.game_source_id JOIN sources s ON s.slug=gs.source_slug WHERE gs.source_slug='byrut' AND s.enabled=1 AND d.is_authorized=1 AND d.status='active' AND (lower(d.file_name) LIKE '%.torrent%' OR lower(d.upstream_url) LIKE '%.torrent%')) AS games_with_torrent,
              (SELECT COUNT(*) FROM sources) AS sources,
              (SELECT COUNT(*) FROM sources WHERE enabled=1) AS enabled_sources
          `).first();
          const collection = await env.DB.prepare("SELECT last_run_at,last_status,last_found,last_imported,last_discovered,last_error FROM source_collection_stats WHERE source_slug='byrut'").first();
          return json({ ok: true, database: true, schema: true,
            games: Number(counts?.published_games || 0),
            database_games: Number(counts?.database_games || 0),
            published_games: Number(counts?.published_games || 0),
            searchable_games: Number(counts?.searchable_games || 0),
            published_pc: Number(counts?.published_pc || 0),
            published_mobile: Number(counts?.published_mobile || 0),
            published_online: Number(counts?.published_online || 0),
            published_retro: Number(counts?.published_retro || 0),
            byrut_linked_games: Number(counts?.byrut_linked_games || 0),
            published_without_byrut_source: Number(counts?.published_without_byrut_source || 0),
            games_with_downloads: Number(counts?.games_with_downloads || 0),
            games_with_torrent: Number(counts?.games_with_torrent || 0),
            collection,
            sources: Number(counts?.sources || 0),
            enabled_sources: Number(counts?.enabled_sources || 0), version: "3.0.6" });
        } catch (error) {
          console.error("Health/schema initialization failed:", error?.stack || error);
          return json({ ok: false, database: true, schema: false, error: cleanString(error?.message || String(error), 500), version: "3.0.6" }, 500);
        }
      }
      if (url.pathname === "/api/steam/search" && request.method === "GET") return steamStoreSearch(request, env, ctx);
      if (url.pathname === "/api/steam/page") return sourceSiteProxy(request, env, "steam", true);
      if (url.pathname.startsWith("/api/source-proxy/") && ["GET","HEAD","POST"].includes(request.method)) return sourceSiteProxy(request, env, decodeURIComponent(url.pathname.split("/").pop()), false);
      if (url.pathname === "/api/steam/image" && request.method === "GET") return steamImageProxy(request, ctx);
      if (url.pathname === "/api/search" && request.method === "GET") {
        try { return await searchGames(request, env, ctx); }
        catch (error) {
          console.error("Search failed:", error?.stack || error);
          return json({ error: "搜索或数据库初始化失败", details: cleanString(error?.message || String(error), 500) }, 500);
        }
      }
      if (url.pathname === "/api/sources" && request.method === "GET") {
        const cacheKey = new Request(url.toString(), { method: "GET" });
        const cached = await caches.default.match(cacheKey);
        if (cached) return cached;
        await ensureCatalogSeed(request, env);
        const rows = await env.DB.prepare("SELECT slug,name,homepage,kind,enabled FROM sources WHERE slug='byrut'").all();
        const response = json({ items: rows.results || [] }, 200, { "cache-control": "public, max-age=300, stale-while-revalidate=600" });
        ctx.waitUntil(caches.default.put(cacheKey, response.clone()));
        return response;
      }
      if (url.pathname === "/api/proxy/check" && request.method === "GET") return proxyDiagnostics(request, env);
      if (url.pathname === "/api/metadata/status" && request.method === "GET") {
        await ensureCatalogSeed(request, env);
        const row = await env.DB.prepare("SELECT COUNT(*) AS total,SUM(CASE WHEN description='' THEN 1 ELSE 0 END) AS missing_description,SUM(CASE WHEN cover_url IS NULL THEN 1 ELSE 0 END) AS missing_cover,SUM(CASE WHEN NOT EXISTS (SELECT 1 FROM game_tags gt WHERE gt.game_id=games.id) THEN 1 ELSE 0 END) AS missing_tags FROM games WHERE status='published'").first();
        const states = await env.DB.prepare("SELECT status,COUNT(*) AS total FROM game_metadata_state GROUP BY status").all();
        return json({ ...row, states: states.results || [] });
      }
      if (url.pathname === "/api/translation/status" && request.method === "GET") {
        await ensureCatalogSeed(request, env);
        const row = await env.DB.prepare(`
          SELECT COUNT(*) AS total,
            SUM(CASE WHEN json_valid(g.localized_json) AND COALESCE(json_extract(g.localized_json,'$.title'),'')!='' THEN 1 ELSE 0 END) AS translated_title,
            SUM(CASE WHEN json_valid(g.localized_json) AND COALESCE(json_extract(g.localized_json,'$.description'),'')!='' THEN 1 ELSE 0 END) AS translated_description,
            SUM(CASE WHEN json_valid(g.localized_json) AND COALESCE(json_extract(g.localized_json,'$.instructions'),'')!='' THEN 1 ELSE 0 END) AS translated_instructions,
            SUM(CASE WHEN json_valid(g.localized_json) AND COALESCE(json_extract(g.localized_json,'$.done'),0)=1 AND COALESCE(json_extract(g.localized_json,'$.version'),0)=3 THEN 1 ELSE 0 END) AS completed
          FROM games g WHERE ${SEARCHABLE_GAME_WHERE}
        `).first();
        const total = Number(row?.total || 0);
        const percent = (value) => total ? Math.round(Number(value || 0) * 1000 / total) / 10 : 0;
        return json({
          total,
          translated_title: Number(row?.translated_title || 0),
          translated_description: Number(row?.translated_description || 0),
          translated_instructions: Number(row?.translated_instructions || 0),
          completed: Number(row?.completed || 0),
          title_coverage_percent: percent(row?.translated_title),
          description_coverage_percent: percent(row?.translated_description),
          instructions_coverage_percent: percent(row?.translated_instructions)
        }, 200, { "cache-control": "no-store" });
      }
      if (url.pathname === "/api/sources/status" && request.method === "GET") {
        await ensureCatalogSeed(request, env);
        const rows = await env.DB.prepare("SELECT s.slug, s.name, s.homepage, s.kind, s.enabled, CASE WHEN s.feed_url IS NOT NULL AND s.feed_format IS NOT NULL THEN 1 ELSE 0 END AS feed_configured, COUNT(DISTINCT CASE WHEN g.status='published' THEN gs.game_id END) AS game_count, MAX(gs.updated_at) AS last_game_updated, st.last_run_at, st.last_status, st.last_found, st.last_imported, st.last_discovered, st.last_error FROM sources s LEFT JOIN game_sources gs ON gs.source_slug=s.slug LEFT JOIN games g ON g.id=gs.game_id LEFT JOIN source_collection_stats st ON st.source_slug=s.slug WHERE s.slug='byrut' GROUP BY s.slug ORDER BY s.kind, s.name").all();
        return json({ items: (rows.results || []).map((row) => ({ ...row, enabled: Boolean(row.enabled), feed_configured: Boolean(row.feed_configured), game_count: Number(row.game_count || 0) })) });
      }
      if (url.pathname.startsWith("/api/game/") && request.method === "GET") return getGame(decodeURIComponent(url.pathname.split("/").pop()), env, ctx, request);
      if (url.pathname.startsWith("/api/image/") && request.method === "GET") return imageProxy(Number(url.pathname.split("/").pop()), env, ctx);
      if (url.pathname === "/api/admin/import" && request.method === "POST") return adminImport(request, env);
      if (url.pathname === "/api/admin/collect" && request.method === "POST") return adminCollect(request, env);
      return json({ error: "API 路由不存在" }, 404);
    } catch (error) {
      console.error("API request failed:", error?.stack || error);
      return json({ error: "API 请求失败", details: cleanString(error?.message || String(error), 500) }, 500);
    }
  },
  async scheduled(controller, env, ctx) {
    ctx.waitUntil((async () => {
      // 每分钟轮转一个资源站，完整目录通过持久化分页游标逐批扫完。
      const seedRequest = new Request("https://steam-game-hub.internal/");
      await ensureCatalogSeed(seedRequest, env);
      await scheduleLiveCollection(env, ctx, { background: false });
      await enrichMissingGameMetadata(env, 2);
      await enrichMissingGameTranslations(env, 3);
    })().catch((error) => {
      console.error("Scheduled collection dispatch failed:", error?.stack || error);
    }));
  },
};
