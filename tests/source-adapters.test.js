import test from "node:test";
import assert from "node:assert/strict";
import {
  buildSourceCatalogUrls,
  buildSourceSitemapUrls,
  getSourceAdapterSelectors,
  isCatalogListingUrl,
  isLikelyDetailUrl,
  sourceIsMetadataOnly,
  sourceAllowsDownloadLinks,
  getSourceDownloadHosts,
  isKnownCloudShareUrl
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

test("authorized providers are recognized as cloud share pages, not direct files", () => {
  assert.equal(isKnownCloudShareUrl("xkkgame", "https://pan.baidu.com/s/abc123"), true);
  assert.equal(isKnownCloudShareUrl("xkkgame", "https://pan.quark.cn/s/abc123"), true);
  assert.equal(isKnownCloudShareUrl("gamebzk", "https://www.123pan.com/s/abc123"), true);
  assert.equal(isKnownCloudShareUrl("xkkgame", "https://example.com/download/game.zip"), false);
  assert.equal(sourceAllowsDownloadLinks("xkkgame", false), true);
  assert.equal(sourceAllowsDownloadLinks("gamebzk", false), true);
  assert.equal(sourceAllowsDownloadLinks("byrut", true), false);
});

test("BYRUTOR cannot inherit file or cloud hosts from the general allowlist", () => {
  const hosts = getSourceDownloadHosts("byrut", ["byrutgame.org"], ["files.example"]);
  assert.deepEqual(hosts, ["files.example"]);
  assert.equal(isKnownCloudShareUrl("byrut", "https://pan.baidu.com/s/abc123"), false);
});

test("explicit future source authorization remains supported", () => {
  assert.equal(sourceAllowsDownloadLinks("future-source", true), true);
  assert.deepEqual(getSourceDownloadHosts("future-source", ["source.example"], ["cdn.example"]), ["cdn.example"]);
});
