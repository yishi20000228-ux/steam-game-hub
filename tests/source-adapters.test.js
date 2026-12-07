import test from "node:test";
import assert from "node:assert/strict";
import {
  buildSourceCatalogUrls,
  buildSourceSitemapUrls,
  getSourceAdapter,
  getSourceAdapterSelectors,
  isCatalogListingUrl,
  isLikelyDetailUrl,
  sourceIsMetadataOnly,
  sourceAllowsDownloadLinks,
  getSourceDownloadHosts,
  isKnownCloudShareUrl
} from "../src/source-adapters.js";

test("BYRUTOR is the only resource-site adapter", () => {
  assert.ok(getSourceAdapter("byrut"));
  assert.equal(getSourceAdapter("xkkgame"), null);
  assert.equal(getSourceAdapter("gamebzk"), null);
});

test("BYRUTOR catalog and sitemap discovery cover public listing entry points", () => {
  const source = { slug:"byrut", homepage:"https://byrutgame.org/", feed_url:"https://byrutgame.org/" };
  const catalogs = buildSourceCatalogUrls(source);
  assert.ok(catalogs.includes("https://byrutgame.org/lastversion-pcgame/"));
  assert.ok(buildSourceSitemapUrls(source).includes("https://byrutgame.org/sitemap.xml"));
  assert.ok(buildSourceSitemapUrls(source).includes("https://byrutgame.org/sitemap_index.xml"));
  assert.ok(getSourceAdapterSelectors("byrut")?.card);
});

test("BYRUTOR listing pages are not mistaken for game detail pages", () => {
  assert.equal(isCatalogListingUrl("byrut","https://byrutgame.org/lastversion-pcgame/"),true);
  assert.equal(isCatalogListingUrl("byrut","https://byrutgame.org/category/action"),true);
  assert.equal(isLikelyDetailUrl("byrut","https://byrutgame.org/lastversion-pcgame/",{fromCard:true}),false);
  assert.equal(isLikelyDetailUrl("byrut","https://byrutgame.org/sample-game.html",{fromCard:true}),true);
});

test("BYRUTOR remains metadata-only and never exposes torrent or cloud downloads", () => {
  assert.equal(sourceIsMetadataOnly("byrut"),true);
  assert.equal(sourceAllowsDownloadLinks("byrut",true),false);
  assert.deepEqual(getSourceDownloadHosts("byrut",["byrutgame.org"],["files.example"]),[]);
  assert.equal(isKnownCloudShareUrl("byrut","https://pan.baidu.com/s/abc123"),false);
});

test("catalog URL builder rejects non-HTTPS and deduplicates URLs", () => {
  const urls=buildSourceCatalogUrls({
    slug:"byrut",homepage:"https://byrutgame.org/",feed_url:"https://byrutgame.org/",
    html_selectors:{catalog_urls:["http://evil.example/","https://byrutgame.org/lastversion-pcgame/"]}
  });
  assert.equal(urls.includes("http://evil.example/"),false);
  assert.equal(urls.filter(url=>url==="https://byrutgame.org/lastversion-pcgame/").length,1);
});

test("BYRUTOR only treats concrete detail permalinks as importable", () => {
  assert.equal(isLikelyDetailUrl("byrut", "https://byrutgame.org/lastversion-pcgame/"), false);
  assert.equal(isLikelyDetailUrl("byrut", "https://byrutgame.org/category/action/"), false);
  assert.equal(isLikelyDetailUrl("byrut", "https://byrutgame.org/sample-game.html"), true);
  assert.equal(isLikelyDetailUrl("byrut", "https://byrutgame.org/images/cover.jpg"), false);
});
