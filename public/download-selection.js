const TORRENT_HOSTS = new Set(["byrutgame.org", "l.utorria.ru"]);

/** Return the first validated torrent-file download, never a magnet or mirror. */
export function firstTorrentDownload(downloads) {
  if (!Array.isArray(downloads)) return null;
  for (const item of downloads) {
    if (!item || String(item.type || "").toLowerCase() !== "torrent") continue;
    try {
      const url = new URL(String(item.url || ""));
      const host = url.hostname.toLowerCase().replace(/\.$/, "");
      const allowed = [...TORRENT_HOSTS].some((domain) => host === domain || host.endsWith("." + domain));
      if (url.protocol === "https:" && !url.username && !url.password && allowed) return item;
    } catch {}
  }
  return null;
}
