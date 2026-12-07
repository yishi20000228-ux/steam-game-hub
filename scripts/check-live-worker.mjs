import { setTimeout as delay } from "node:timers/promises";

const origin = (process.env.WORKER_ORIGIN || "https://steam-game-hub.yishi2000228.workers.dev").replace(/\/+$/, "");
const expectedVersion = "3.0.2";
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
        searchEndpoint: "ok"
      }, null, 2));
      process.exit(0);
    }
    lastError = "Worker not ready for version " + expectedVersion + ": " + JSON.stringify(lastHealth);
  } catch (error) {
    lastError = error?.message || String(error);
  }

  console.log("Worker health attempt " + attempt + "/" + attempts + ": " + lastError);
  if (attempt < attempts) await delay(5000);
}

throw new Error("Live Worker/D1 smoke test failed after " + attempts + " attempts. Last health: " +
  JSON.stringify(lastHealth) + ". Last error: " + lastError);
