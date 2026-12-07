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

test("search and health share the same active BYRUTOR detail-page filter", () => {
  assert.match(worker, /const SEARCHABLE_GAME_WHERE = .*eligible_s\.slug='byrut'.*eligible_s\.enabled=1/s);
  assert.match(worker, /const where = \[SEARCHABLE_GAME_WHERE\]/);
  assert.match(worker, /searchable_games:\s*Number\(counts\?\.searchable_games/);
  assert.match(worker, /database_games:\s*Number\(counts\?\.database_games/);
  assert.match(worker, /isLikelyDetailUrl\(source\.slug,u\.href\)/);
  assert.match(worker, /isLikelyDetailUrl\(source\.slug, url\.href\)/);
  assert.match(worker, /!isLikelyDetailUrl\("byrut", sourceUrl\.href\)\) continue/);
});

test("Steam remains a single direct external store entry", () => {
  assert.match(home, /href="https:\/\/store\.steampowered\.com\/" target="_blank"/);
  assert.doesNotMatch(app, /steamStoreLink\.href\s*=/);
  assert.match(steamPage, /href="https:\/\/store\.steampowered\.com\/" target="_blank"/);
  assert.doesNotMatch(steamPage, /steam-search-form|\/api\/steam\//);
});
