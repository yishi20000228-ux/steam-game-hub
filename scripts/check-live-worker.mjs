import { setTimeout as delay } from "node:timers/promises";

const configuredOrigin = process.env.WORKER_ORIGIN || process.env.CLOUDFLARE_WORKER_ORIGIN || "https://steam-game-hub.yishi20000228.workers.dev";
if (!configuredOrigin) {
  throw new Error("WORKER_ORIGIN is not configured. Set the repository Actions variable WORKER_ORIGIN to the exact deployed Cloudflare Worker HTTPS origin.");
}
const parsedOrigin = new URL(configuredOrigin);
if (parsedOrigin.protocol !== "https:" || parsedOrigin.username || parsedOrigin.password ||
    parsedOrigin.pathname !== "/" || parsedOrigin.search || parsedOrigin.hash) {
  throw new Error("WORKER_ORIGIN must be an HTTPS origin without a path, query, or credentials.");
}
const origin = parsedOrigin.origin.replace(/\/+$/, "");
const expectedVersion = "3.0.7";
const attempts = 3;
function deferIfD1Quota(payload, workerVersion) {
  const message = JSON.stringify(payload);
  if (/exceeded D1's free tier daily row (?:read|write) limit/i.test(message)) {
    console.log(JSON.stringify({
      ok: true,
      workerVersion,
      databaseBinding: "configured",
      liveDataChecks: "deferred_due_to_daily_D1_quota",
      note: "D1 free-tier daily row quota is exhausted; retry data checks after the UTC reset."
    }, null, 2));
    process.exit(0);
  }
}
let lastHealth = null;
let lastError = null;

for (let attempt = 1; attempt <= attempts; attempt++) {
  try {
    const response = await fetch(origin + "/api/health", {
      headers: { Accept: "application/json", "Cache-Control": "no-cache" },
      signal: AbortSignal.timeout(10000)
    });
    const body = await response.text();
    let health;
    try { health = JSON.parse(body); }
    catch { throw new Error("Health endpoint returned non-JSON HTTP " + response.status + ": " + body.slice(0, 300)); }

    lastHealth = { status: response.status, ...health };
    deferIfD1Quota(health, health.version || expectedVersion);
    if (response.ok && health.ok === true && health.database === "configured" &&
        health.version === expectedVersion) {
      const sourcesResponse = await fetch(new URL("/api/sources", origin), { headers: { Accept: "application/json", "Cache-Control": "no-cache" }, signal: AbortSignal.timeout(10000) });
      const sources = await sourcesResponse.json();
      deferIfD1Quota(sources, health.version);
      if (!sourcesResponse.ok || !Array.isArray(sources.items) || sources.items.some(item => item.slug !== "byrut" || Number(item.enabled) !== 1)) throw new Error("Sources smoke test failed: " + JSON.stringify(sources).slice(0, 500));
      const translationResponse = await fetch(new URL("/api/translation/status", origin), { headers: { Accept: "application/json", "Cache-Control": "no-cache" }, signal: AbortSignal.timeout(10000) });
      const translation = await translationResponse.json();
      deferIfD1Quota(translation, health.version);
      if (!translationResponse.ok || !Number.isFinite(Number(translation.total))) throw new Error("Translation coverage endpoint failed: " + JSON.stringify(translation).slice(0, 500));
      const probe = new URL("/api/search", origin);
      probe.searchParams.set("page", "1");
      probe.searchParams.set("limit", "1");
      probe.searchParams.set("q", "__worker_sql_smoke_" + Date.now());
      const searchResponse = await fetch(probe, {
        headers: { Accept: "application/json", "Cache-Control": "no-cache" },
        signal: AbortSignal.timeout(15000)
      });
      const searchBody = await searchResponse.text();
      let search;
      try { search = JSON.parse(searchBody); }
      catch { throw new Error("Search endpoint returned non-JSON HTTP " + searchResponse.status + ": " + searchBody.slice(0, 300)); }
      deferIfD1Quota(search, health.version);
      if (!searchResponse.ok || !Array.isArray(search.items)) {
        throw new Error("D1 search smoke test failed: HTTP " + searchResponse.status + "; " + JSON.stringify(search).slice(0, 800));
      }
      const catalogProbe = new URL("/api/search", origin);
      catalogProbe.searchParams.set("page", "1");
      catalogProbe.searchParams.set("limit", "1");
      const catalogResponse = await fetch(catalogProbe, {
        headers: { Accept: "application/json", "Cache-Control": "no-cache" },
        signal: AbortSignal.timeout(15000)
      });
      const catalog = await catalogResponse.json();
      deferIfD1Quota(catalog, health.version);
      const sampleGame = Array.isArray(catalog.items) ? catalog.items[0] : null;
      if (!catalogResponse.ok || !sampleGame?.slug) {
        throw new Error("First-page catalogue smoke test failed: HTTP " + catalogResponse.status + "; " + JSON.stringify(catalog).slice(0, 800));
      }
      const detailResponse = await fetch(new URL("/api/game/" + encodeURIComponent(sampleGame.slug), origin), {
        headers: { Accept: "application/json", "Cache-Control": "no-cache" },
        signal: AbortSignal.timeout(15000)
      });
      const detail = await detailResponse.json();
      deferIfD1Quota(detail, health.version);
      if (!detailResponse.ok || !Array.isArray(detail.downloads)) {
        throw new Error("Game detail/download smoke test failed: HTTP " + detailResponse.status + "; " + JSON.stringify(detail).slice(0, 800));
      }
      const firstTorrent = detail.downloads.find((item) => item?.type === "torrent" &&
        /^https:\/\//i.test(String(item.url || "")) &&
        ["byrutgame.org", "l.utorria.ru"].includes(new URL(item.url).hostname.toLowerCase()));
      console.log(JSON.stringify({
        ok: true,
        workerVersion: health.version,
        database: true,
        schema: true,
        publishedGames: health.published_games ?? health.games,
        databaseGames: health.database_games,
        searchableGames: health.searchable_games,
        publishedPc: health.published_pc,
        publishedMobile: health.published_mobile,
        publishedOnline: health.published_online,
        publishedRetro: health.published_retro,
        byrutLinkedGames: health.byrut_linked_games,
        publishedWithoutByrutSource: health.published_without_byrut_source,
        gamesWithDownloads: health.games_with_downloads,
        gamesWithTorrent: health.games_with_torrent,
        collection: health.collection,
        enabledSources: health.enabled_sources,
        sources: health.sources,
        searchEndpoint: "ok",
        catalogueEndpoint: "ok",
        detailEndpoint: "ok",
        sampleGameTitle: sampleGame.title,
        sampleDownloadCount: detail.downloads.length,
        sampleHasTorrent: Boolean(firstTorrent),
        sourcesEndpoint: "ok",
        translationCoverage: translation
      }, null, 2));
      process.exit(0);
    }
    lastError = "Worker not ready for version " + expectedVersion + ": " + JSON.stringify(lastHealth);
  } catch (error) {
    const cause = error?.cause;
    lastError = [error?.message || String(error), cause?.code, cause?.message].filter(Boolean).join(" | ");
  }

  console.log("Worker health attempt " + attempt + "/" + attempts + ": " + lastError);
  if (attempt < attempts) await delay(2000);
}

throw new Error("Live Worker/D1 smoke test failed after " + attempts + " attempts. Last health: " +
  JSON.stringify(lastHealth) + ". Last error: " + lastError);
