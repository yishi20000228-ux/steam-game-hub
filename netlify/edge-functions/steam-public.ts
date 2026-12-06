const WORKER_ORIGIN = "https://steam-game-hub.yishi20000228.workers.dev";
const HOP_BY_HOP = [
  "connection", "keep-alive", "proxy-authenticate", "proxy-authorization",
  "te", "trailer", "transfer-encoding", "upgrade", "set-cookie"
];

function permittedSteamTarget(raw) {
  let target;
  try { target = new URL(raw); } catch { return false; }
  const hostAllowed = target.protocol === "https:" && (
    target.hostname === "store.steampowered.com" ||
    target.hostname === "steamstatic.com" ||
    target.hostname.endsWith(".steamstatic.com")
  );
  const authPath = /(?:^|\/)(?:login|openid|openidlogin|account|join|register|signup|signin|logout|twofactor|mobileconf|auth|password|recover)(?:\/|$)/i.test(target.pathname);
  return hostAllowed && !authPath && !target.username && !target.password;
}

export default async function steamPublicEdge(request) {
  const incoming = new URL(request.url);
  if (!["GET", "HEAD"].includes(request.method)) {
    return new Response("Steam 登录、授权、POST 和账号操作已关闭。仅支持公开商店只读浏览。", {
      status: 405,
      headers: { Allow: "GET, HEAD", "Cache-Control": "no-store" }
    });
  }

  const raw = incoming.searchParams.get("url") || "";
  if (!permittedSteamTarget(raw)) {
    return new Response("本站只代理 Steam 公开商店与静态资源；登录及账号路径已关闭。", {
      status: 403,
      headers: { "Cache-Control": "no-store" }
    });
  }

  const upstreamUrl = new URL("/api/steam/page", WORKER_ORIGIN);
  upstreamUrl.searchParams.set("url", raw);
  const headers = new Headers();
  for (const name of [
    "accept", "accept-language", "user-agent", "range", "if-range",
    "if-none-match", "if-modified-since", "sec-ch-ua", "sec-ch-ua-mobile",
    "sec-ch-ua-platform", "sec-fetch-dest", "sec-fetch-mode", "sec-fetch-site",
    "sec-fetch-user", "x-steam-language", "referer"
  ]) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }
  headers.set("x-forwarded-host", incoming.host);
  headers.set("x-forwarded-proto", incoming.protocol.slice(0, -1));
  // Deliberately do not forward Cookie, Authorization, or request bodies.
  headers.delete("cookie");
  headers.delete("authorization");

  try {
    const upstream = await fetch(upstreamUrl.href, {
      method: request.method,
      headers,
      redirect: "manual"
    });
    const responseHeaders = new Headers(upstream.headers);
    for (const name of HOP_BY_HOP) responseHeaders.delete(name);
    responseHeaders.delete("set-cookie");
    responseHeaders.set("Cache-Control", "private, no-store");
    return new Response(request.method === "HEAD" ? null : upstream.body, {
      status: upstream.status,
      statusText: upstream.statusText,
      headers: responseHeaders
    });
  } catch {
    return new Response("Steam 公开商店暂时无法连接，请稍后重试。", {
      status: 502,
      headers: { "Cache-Control": "no-store" }
    });
  }
}
