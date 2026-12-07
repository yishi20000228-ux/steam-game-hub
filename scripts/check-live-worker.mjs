import { lookup } from "node:dns/promises";
import { setTimeout as delay } from "node:timers/promises";

const origin = new URL(process.env.WORKER_ORIGIN || "https://steam-game-hub.yishi2000228.workers.dev");
const originText = origin.origin;
const expectedVersion = "3.0.1";
const attempts = 3;
let lastHealth = null;
let lastError = null;

function describeError(error) {
  const parts = [];
  let current = error;
  while (current && parts.length < 4) {
    const detail = [
      current.name || "Error",
      current.code ? "code=" + current.code : "",
      current.syscall ? "syscall=" + current.syscall : "",
      current.hostname ? "hostname=" + current.hostname : "",
      current.message || ""
    ].filter(Boolean).join(" ");
    parts.push(detail);
    current = current.cause;
  }
  return parts.join(" <- ");
}

console.log("Checking Cloudflare Worker origin:", originText);
try {
  const records = await lookup(origin.hostname, { all: true, verbatim: true });
  console.log("Worker origin DNS:", JSON.stringify(records));
} catch (error) {
  console.error("Worker origin DNS lookup failed:", describeError(error));
}

for (let attempt = 1; attempt <= attempts; attempt++) {
  try {
    const response = await fetch(originText + "/api/health", {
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
      const probe = new URL("/api/search", originText);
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
        publishedGames: health.games,
        sources: health.sources,
        searchEndpoint: "ok"
      }, null, 2));
      process.exit(0);
    }
    lastError = "Worker not ready for version " + expectedVersion + ": " + JSON.stringify(lastHealth);
  } catch (error) {
    lastError = describeError(error);
  }

  console.log("Worker health attempt " + attempt + "/" + attempts + ": " + lastError);
  if (attempt < attempts) await delay(5000);
}

console.warn("Live Worker/D1 smoke probe could not confirm the remote backend. Last health: " +
  JSON.stringify(lastHealth) + ". Last error: " + lastError);
