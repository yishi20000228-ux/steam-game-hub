import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const worker = readFileSync(new URL("../src/worker.js", import.meta.url), "utf8");
const home = readFileSync(new URL("../public/index.html", import.meta.url), "utf8");
const app = readFileSync(new URL("../public/app.js", import.meta.url), "utf8");
const steamPage = readFileSync(new URL("../public/steam.html", import.meta.url), "utf8");

test("game search SELECT has no dangling comma before FROM", () => {
  const match = worker.match(/const stmt = env\.DB\.prepare\(\`([\s\S]*?)\`\)\.bind\(\.\.\.binds, limit, offset\);/);
  assert.ok(match, "searchGames SELECT statement must remain present");
  assert.doesNotMatch(match[1], /,\s*FROM\s+games\s+g/i);
  assert.match(match[1], /AS tags\s+FROM\s+games\s+g/i);
});

test("search includes every published PC/mobile game with an active validated BYRUTOR source record", () => {
  assert.match(worker, /const SEARCHABLE_GAME_WHERE = .*eligible_s\.slug='byrut'.*eligible_s\.enabled=1/s);
  assert.doesNotMatch(worker.match(/const SEARCHABLE_GAME_WHERE = ([^\n]+)/)[1], /source_url.*LIKE|LIKE.*source_url/i);
  assert.match(worker, /const where = \[SEARCHABLE_GAME_WHERE\]/);
  const healthBlock = worker.match(/if \\(url\\.pathname === "\\/api\\/health"\\) \\{([\\s\\S]*?)\\n      \\}/)?.[1];
  assert.ok(healthBlock, "health endpoint must remain present");
  assert.match(healthBlock, /schema: "not_checked"/);
  assert.doesNotMatch(healthBlock, /ensureCatalogSeed|COUNT\\(/);
  assert.match(worker, /!isLikelyDetailUrl\("byrut", sourceUrl\.href\)\) continue/);
  assert.match(worker, /version: "3.0.7"/);
});

test("Steam remains a single direct external store entry", () => {
  assert.match(home, /href="https:\/\/store\.steampowered\.com\/" target="_blank"/);
  assert.doesNotMatch(app, /steamStoreLink\.href\s*=/);
  assert.match(steamPage, /href="https:\/\/store\.steampowered\.com\/" target="_blank"/);
  assert.doesNotMatch(steamPage, /steam-search-form|\/api\/steam\//);
});
