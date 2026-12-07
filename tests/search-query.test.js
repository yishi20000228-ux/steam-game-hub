import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const worker = readFileSync(new URL("../src/worker.js", import.meta.url), "utf8");

test("game search SELECT has no dangling comma before FROM", () => {
  const match = worker.match(/const stmt = env\\.DB\\.prepare\\(\`([\\s\\S]*?)\`\\)\\.bind\\(\\.\\.\\.binds, limit, offset\\);/);
  assert.ok(match, "searchGames SELECT statement must remain present");
  assert.doesNotMatch(match[1], /,\\s*FROM\\s+games\\s+g/i);
  assert.match(match[1], /AS tags\\s+FROM\\s+games\\s+g/i);
});
