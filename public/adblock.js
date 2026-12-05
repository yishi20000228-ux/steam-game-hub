/* 本站广告/弹窗/追踪拦截：只作用于 STEAM GAME HUB 自己的页面，不注入或篡改第三方在线游戏 iframe。 */
(() => {
  const STORAGE_KEY = "sgh_adblock_enabled_v1";
  const blockedHosts = [
    "doubleclick.net", "googlesyndication.com", "googleadservices.com", "adservice.google.com",
    "googletagservices.com", "adnxs.com", "taboola.com", "outbrain.com", "popads.net",
    "popcash.net", "exoclick.com", "adsterra.com", "propellerads.com", " serving-sys.com"
  ];
  const blockedSelectors = [
    "#google_ads_iframe", "[id^='google_ads_']", ".adsbygoogle", "ins.adsbygoogle",
    "[data-ad-slot]", "[data-ad-client]", "[data-ad-unit]", ".ad-container", ".advertisement",
    ".sponsored-banner", "[aria-label='Advertisement']"
  ].join(",");
  let enabled = true;
  try { enabled = localStorage.getItem(STORAGE_KEY) !== "0"; } catch { /* storage disabled */ }
  const matchesBlockedHost = (value) => {
    try {
      const host = new URL(value, location.href).hostname.toLowerCase();
      return blockedHosts.some((item) => { const domain = item.trim(); return domain && (host === domain || host.endsWith(`.${domain}`)); });
    } catch { return false; }
  };
  function removeAdNodes(root = document) {
    if (!enabled || !root.querySelectorAll) return;
    root.querySelectorAll(blockedSelectors).forEach((node) => node.remove());
    root.querySelectorAll("iframe[src],script[src],img[src]").forEach((node) => {
      if (matchesBlockedHost(node.getAttribute("src") || "")) node.remove();
    });
  }
  const observer = new MutationObserver((records) => {
    if (!enabled) return;
    for (const record of records) for (const node of record.addedNodes) {
      if (node.nodeType === 1) {
        if (node.matches?.(blockedSelectors)) node.remove();
        else removeAdNodes(node);
      }
    }
  });
  function start() {
    if (!enabled) return;
    removeAdNodes();
    observer.observe(document.documentElement, { childList: true, subtree: true });
  }
  document.addEventListener("DOMContentLoaded", start, { once: true });
  const nativeOpen = window.open.bind(window);
  window.open = function(url, ...args) {
    if (enabled && url && matchesBlockedHost(String(url))) return null;
    return nativeOpen(url, ...args);
  };
  const nativeFetch = window.fetch.bind(window);
  window.fetch = function(input, init) {
    const url = typeof input === "string" || input instanceof URL ? String(input) : input?.url;
    if (enabled && url && matchesBlockedHost(url)) return Promise.reject(new TypeError("Blocked by STEAM GAME HUB ad filter"));
    return nativeFetch(input, init);
  };
  window.SGHAdblock = {
    isEnabled: () => enabled,
    toggle: () => {
      enabled = !enabled;
      try { localStorage.setItem(STORAGE_KEY, enabled ? "1" : "0"); } catch { /* ignore */ }
      if (enabled) start(); else observer.disconnect();
      return enabled;
    }
  };
})();
