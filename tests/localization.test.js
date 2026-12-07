import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { containsCyrillic, needsSimplifiedChinese, parseGameTranslations, localizeGameRow } from "../src/localization.js";
const worker = readFileSync(new URL("../src/worker.js", import.meta.url), "utf8");
const gamePage = readFileSync(new URL("../public/game.js", import.meta.url), "utf8");

test("detects Russian Cyrillic text without classifying Chinese or English", () => {
  assert.equal(containsCyrillic("Ведьмак 3"), true);
  assert.equal(containsCyrillic("The Witcher 3"), false);
  assert.equal(containsCyrillic("巫师 3"), false);
});

test("parses localized metadata safely", () => {
  assert.deepEqual(parseGameTranslations('{"title":"巫师 3"}'), { title:"巫师 3" });
  assert.deepEqual(parseGameTranslations("{broken"), {});
});

test("uses translated title and description while retaining original title", () => {
  const row = {
    title: "Ведьмак 3: Дикая Охота",
    description: "Игра о ведьмаке Геральте.",
    category: "Ролевые игры",
    localized_json: JSON.stringify({
      title: "巫师 3：狂猎",
      original_title: "Ведьмак 3: Дикая Охота",
      description: "一款关于猎魔人杰洛特的游戏。",
      category: "角色扮演",
      tags: ["开放世界", "角色扮演"]
    })
  };
  const game = localizeGameRow(row, ["РПГ"]);
  assert.equal(game.title, "巫师 3：狂猎");
  assert.equal(game.title_original, "Ведьмак 3: Дикая Охота");
  assert.equal(game.description, "一款关于猎魔人杰洛特的游戏。");
  assert.equal(game.category, "角色扮演");
  assert.deepEqual(game.tags, ["开放世界", "角色扮演"]);
  assert.equal("localized_json" in game, false);
});

test("marks English and Russian game metadata for Simplified Chinese translation", () => {
  assert.equal(needsSimplifiedChinese("Ведьмак 3"), true);
  assert.equal(needsSimplifiedChinese("The Witcher 3"), true);
  assert.equal(needsSimplifiedChinese("一款开放世界角色扮演游戏"), false);
  assert.equal(needsSimplifiedChinese("巫师 3 The Witcher"), false);
});


test("localization exposes original descriptions and instructions", () => {
  const row = {
    title: "游戏",
    description: "一款游戏。",
    instructions: "Move with WASD.",
    localized_json: JSON.stringify({
      instructions: "使用 WASD 移动。",
      original_instructions: "Move with WASD."
    })
  };
  const game = localizeGameRow(row);
  assert.equal(game.instructions, "使用 WASD 移动。");
  assert.equal(game.instructions_original, "Move with WASD.");
  assert.equal(game.translation_status, "complete");
});

test("translation queue includes instructions-only records and advances in bounded batches", () => {
  assert.match(worker, /g\.instructions GLOB '\*\[A-Za-z\]\*'/);
  assert.match(worker, /async function enrichMissingGameTranslations\(env, limit = 3\)/);
  assert.match(worker, /One translation request per game per cron tick/);
  assert.match(worker, /await enrichMissingGameTranslations\(env, 3\)/);
});

test("game detail hides source pages and renders validated download options", () => {
  assert.doesNotMatch(worker, /source_page_url:/);
  assert.doesNotMatch(gamePage, /source_page_url|来源页面|BYRUTOR 来源/);
  assert.ok(gamePage.includes("game.downloads"));
  assert.ok(gamePage.includes("game.downloads"));
  assert.ok(gamePage.includes("game.downloads"));
  assert.ok(gamePage.includes("game.downloads"));
  assert.match(worker, /normalizeDownloadTarget/);
  assert.ok(worker.includes("d.is_authorized=1 AND d.status='active'"));
  assert.equal(gamePage.includes("/api/download/"), false);
});

test("translation coverage endpoint reports field-level coverage", () => {
  assert.match(worker, /url\.pathname === "\/api\/translation\/status"/);
  assert.match(worker, /title_coverage_percent/);
  assert.match(worker, /description_coverage_percent/);
  assert.match(worker, /instructions_coverage_percent/);
});


test("Steam metadata lookup matches source-language titles before requesting Chinese details", () => {
  assert.match(worker, /containsCyrillic\(query\) \? "ru" : "english"/);
  assert.match(worker, /l: "schinese", cc: "cn"/);
  assert.match(worker, /title: cleanString\(data\.name \|\| "", 200\)/);
  assert.match(worker, /localized\.steam_metadata_checked_at/);
});
