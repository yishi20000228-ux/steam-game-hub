import test from "node:test";
import assert from "node:assert/strict";
import {
  buildSourceCatalogUrls,
  buildSourceSitemapUrls,
  getSourceAdapterSelectors,
  isCatalogListingUrl,
  isLikelyDetailUrl,
  sourceIsMetadataOnly
} from "../src/source-adapters.js";

test("XKKGame adapter includes configured public catalogs and sitemap", () => {
  const source = {
    slug: "xkkgame",
    homepage: "https://www.xkkgame.com/",
    feed_url: "https://www.xkkgame.com/",
    html_selectors: { catalog_urls: ["https://www.xkkgame.com/category/pcgames"] }
  };
  const catalogs = buildSourceCatalogUrls(source);
  assert.ok(catalogs.includes("https://www.xkkgame.com/category/pcgames"));
  assert.ok(catalogs.includes("https://www.xkkgame.com/category/mobile-games"));
  assert.ok(buildSourceSitemapUrls(source).includes("https://www.xkkgame.com/sitemap.xml"));
  assert.ok(getSourceAdapterSelectors("xkkgame")?.card);
});

test("XKKGame category pages are not mistaken for game detail pages", () => {
  assert.equal(isCatalogListingUrl("xkkgame", "https://www.xkkgame.com/category/pcgames"), true);
  assert.equal(isCatalogListingUrl("xkkgame", "https://www.xkkgame.com/category/pcgames?page=2"), true);
  assert.equal(isLikelyDetailUrl("xkkgame", "https://www.xkkgame.com/category/pcgames", { fromCard: true }), false);
  assert.equal(isLikelyDetailUrl("xkkgame", "https://www.xkkgame.com/some-game-article.html", { fromCard: true }), true);
});

test("GameBZK /new is treated as a listing while per-game paths are details", () => {
  const catalogs = buildSourceCatalogUrls({
    slug: "gamebzk",
    homepage: "https://gamebzk.com/",
    feed_url: "https://gamebzk.com/"
  });
  assert.ok(catalogs.includes("https://gamebzk.com/new"));
  assert.equal(isCatalogListingUrl("gamebzk", "https://gamebzk.com/new"), true);
  assert.equal(isLikelyDetailUrl("gamebzk", "https://gamebzk.com/game/sample-game"), true);
  assert.equal(isLikelyDetailUrl("gamebzk", "https://gamebzk.com/new", { fromCard: true }), false);
});

test("BYRUTOR latest-version page is metadata-only and never a download source", () => {
  const catalogs = buildSourceCatalogUrls({
    slug: "byrut",
    homepage: "https://byrutgame.org/",
    feed_url: "https://byrutgame.org/"
  });
  assert.ok(catalogs.includes("https://byrutgame.org/lastversion-pcgame/"));
  assert.equal(isCatalogListingUrl("byrut", "https://byrutgame.org/lastversion-pcgame/"), true);
  assert.equal(isLikelyDetailUrl("byrut", "https://byrutgame.org/game-name.html"), true);
  assert.equal(sourceIsMetadataOnly("byrut"), true);
  assert.equal(sourceIsMetadataOnly("xkkgame"), false);
});

test("catalog URL builder rejects non-HTTPS and deduplicates URLs", () => {
  const urls = buildSourceCatalogUrls({
    slug: "xkkgame",
    homepage: "https://www.xkkgame.com/",
    feed_url: "https://www.xkkgame.com/",
    html_selectors: { catalog_urls: ["http://evil.example/", "https://www.xkkgame.com/category/pcgames"] }
  });
  assert.equal(urls.includes("http://evil.example/"), false);
  assert.equal(urls.filter((url) => url === "https://www.xkkgame.com/category/pcgames").length, 1);
});
