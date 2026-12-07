import test from "node:test";
import assert from "node:assert/strict";
import { containsCyrillic, needsSimplifiedChinese, parseGameTranslations, localizeGameRow } from "../src/localization.js";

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
