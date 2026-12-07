import test from "node:test";
import assert from "node:assert/strict";
import { normalizeImportedGameType } from "../src/worker.js";

test("keeps Android/mobile games in the mobile category", () => {
  assert.equal(normalizeImportedGameType("mobile"), "mobile");
});

test("keeps PC games in the PC category", () => {
  assert.equal(normalizeImportedGameType("pc"), "pc");
});

test("defaults unknown game types safely to PC", () => {
  assert.equal(normalizeImportedGameType("online"), "pc");
  assert.equal(normalizeImportedGameType(undefined), "pc");
});

test("classifies sitemap records as mobile when platform inference finds Android", () => {
  assert.equal(normalizeImportedGameType(undefined, ["mobile"]), "mobile");
  assert.equal(normalizeImportedGameType("pc", ["mobile"]), "mobile");
});
