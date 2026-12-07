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
const expectedVersion = "3.0.4";
const attempts = 12;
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
    if (response.ok && health.ok === true && health.database === true &&
        health.schema === true && health.version === expectedVersion) {
      const sourcesResponse = await fetch(new URL("/api/sources", origin), { headers: { Accept: "application/json", "Cache-Control": "no-cache" }, signal: AbortSignal.timeout(10000) });
      const sources = await sourcesResponse.json();
      if (!sourcesResponse.ok || !Array.isArray(sources.items) || sources.items.some(item => item.slug !== "byrut" || Number(item.enabled) !== 1)) throw new Error("Sources smoke test failed: " + JSON.stringify(sources).slice(0, 500));
      const translationResponse = await fetch(new URL("/api/translation/status", origin), { headers: { Accept: "application/json", "Cache-Control": "no-cache" }, signal: AbortSignal.timeout(10000) });
      const translation = await translationResponse.json();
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
      if (!searchResponse.ok || !Array.isArray(search.items)) {
        throw new Error("D1 search smoke test failed: HTTP " + searchResponse.status + "; " + JSON.stringify(search).slice(0, 800));
      }
      console.log(JSON.stringify({
        ok: true,
        workerVersion: health.version,
        database: true,
        schema: true,
        publishedGames: health.published_games ?? health.games,
        databaseGames: health.database_games,
        searchableGames: health.searchable_games,
        enabledSources: health.enabled_sources,
        sources: health.sources,
        searchEndpoint: "ok",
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
  if (attempt < attempts) await delay(5000);
}

throw new Error("Live Worker/D1 smoke test failed after " + attempts + " attempts. Last health: " +
  JSON.stringify(lastHealth) + ". Last error: " + lastError);
