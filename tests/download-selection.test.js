import test from "node:test";
import assert from "node:assert/strict";
import { firstTorrentDownload } from "../public/download-selection.js";

test("shows only the first validated torrent file and ignores mirrors", () => {
  const first = { type: "torrent", url: "https://l.utorria.ru/download/123/file.torrent", file_name: "first.torrent" };
  const downloads = [
    { type: "cloud", url: "https://pan.baidu.com/s/abc" },
    { type: "direct", url: "https://byrutgame.org/files/game.zip" },
    { type: "magnet", url: "magnet:?xt=urn:btih:0123456789abcdef0123456789abcdef01234567" },
    first,
    { type: "torrent", url: "https://byrutgame.org/another.torrent", file_name: "second.torrent" }
  ];
  assert.equal(firstTorrentDownload(downloads), first);
});

test("rejects untrusted, non-HTTPS and malformed torrent targets", () => {
  assert.equal(firstTorrentDownload([
    { type: "torrent", url: "https://evil.example/game.torrent" },
    { type: "torrent", url: "http://byrutgame.org/game.torrent" },
    { type: "torrent", url: "https://user:pass@byrutgame.org/game.torrent" }
  ]), null);
});

test("does not display magnet or cloud links when no torrent file exists", () => {
  assert.equal(firstTorrentDownload([
    { type: "magnet", url: "magnet:?xt=urn:btih:0123456789abcdef0123456789abcdef01234567" },
    { type: "cloud", url: "https://pan.baidu.com/s/abc" }
  ]), null);
  assert.equal(firstTorrentDownload(null), null);
});
