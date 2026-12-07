import WebSocket from "ws";

const DEFAULT_WORKER_ORIGIN = "https://steam-game-hub.yishi20000228.workers.dev";
const HOP_BY_HOP_HEADERS = [
  "connection",
  "keep-alive",
  "proxy-authenticate",
  "proxy-authorization",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade"
];

function getWorkerOrigin(context) {
  const configured = context.env?.CLOUDFLARE_WORKER_ORIGIN || DEFAULT_WORKER_ORIGIN;
  const origin = new URL(configured);
  if (origin.protocol !== "https:" || origin.username || origin.password || origin.pathname !== "/" || origin.search || origin.hash) {
    throw new Error("CLOUDFLARE_WORKER_ORIGIN must be an HTTPS origin without a path");
  }
  return origin;
}

function makeForwardHeaders(request, incomingUrl, context) {
  const headers = new Headers(request.headers);
  for (const name of HOP_BY_HOP_HEADERS) headers.delete(name);
  for (const name of [
    "host",
    "content-length",
    "accept-encoding",
    "cf-connecting-ip",
    "cf-ray",
    "cf-visitor",
    "x-real-ip",
    "x-forwarded-for"
  ]) headers.delete(name);

  headers.set("x-forwarded-host", incomingUrl.host);
  headers.set("x-forwarded-proto", incomingUrl.protocol.slice(0, -1));
  if (context.server?.region) headers.set("x-edgeone-region", String(context.server.region).slice(0, 80));
  return headers;
}

function safeCloseCode(code) {
  return Number.isInteger(code) && code >= 1000 && code < 5000 && ![1004, 1005, 1006, 1015].includes(code)
    ? code
    : 1000;
}

function proxyWebSocket(request, targetUrl, forwardHeaders) {
  if (typeof WebSocketPair !== "function") {
    return new Response("This EdgeOne runtime does not expose WebSocketPair.", { status: 501 });
  }

  const pair = new WebSocketPair();
  const { socket, response } = pair;
  socket.accept();

  const requestedProtocols = (request.headers.get("sec-websocket-protocol") || "")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);

  const upstreamHeaders = Object.fromEntries(forwardHeaders.entries());
  for (const name of Object.keys(upstreamHeaders)) {
    if (name.toLowerCase().startsWith("sec-websocket-")) delete upstreamHeaders[name];
  }

  const upstream = new WebSocket(
    targetUrl.href.replace(/^https:/i, "wss:"),
    requestedProtocols,
    {
      headers: upstreamHeaders,
      handshakeTimeout: 15000,
      perMessageDeflate: false
    }
  );

  const pendingMessages = [];
  socket.addEventListener("message", (event) => {
    if (upstream.readyState === WebSocket.OPEN) {
      upstream.send(event.data);
    } else if (upstream.readyState === WebSocket.CONNECTING && pendingMessages.length < 100) {
      pendingMessages.push(event.data);
    }
  });

  upstream.on("open", () => {
    while (pendingMessages.length && upstream.readyState === WebSocket.OPEN) {
      upstream.send(pendingMessages.shift());
    }
  });

  upstream.on("message", (data, isBinary) => {
    if (socket.readyState !== WebSocket.OPEN) return;
    try {
      socket.send(isBinary ? new Uint8Array(data) : data.toString());
    } catch {
      try { socket.close(1011); } catch {}
      try { upstream.close(1011); } catch {}
    }
  });

  socket.addEventListener("close", (event) => {
    try {
      if (upstream.readyState === WebSocket.OPEN || upstream.readyState === WebSocket.CONNECTING) {
        upstream.close(safeCloseCode(event.code));
      }
    } catch {}
  });

  upstream.on("close", (code) => {
    try {
      if (socket.readyState === WebSocket.OPEN) socket.close(safeCloseCode(code));
    } catch {}
  });

  upstream.on("error", (error) => {
    console.warn("EdgeOne to Cloudflare WebSocket bridge failed:", error?.message || error);
    try { if (socket.readyState === WebSocket.OPEN) socket.close(1011); } catch {}
  });

  socket.addEventListener("error", () => {
    try { if (upstream.readyState === WebSocket.OPEN) upstream.close(1011); } catch {}
  });

  return response;
}

function copyResponseHeaders(upstreamHeaders, { stripCookies = false } = {}) {
  const headers = new Headers();
  for (const [name, value] of upstreamHeaders.entries()) {
    if (HOP_BY_HOP_HEADERS.includes(name.toLowerCase()) || name.toLowerCase() === "set-cookie") continue;
    headers.append(name, value);
  }

  if (!stripCookies) {
    if (typeof upstreamHeaders.getSetCookie === "function") {
      for (const cookie of upstreamHeaders.getSetCookie()) headers.append("set-cookie", cookie);
    } else {
      const cookie = upstreamHeaders.get("set-cookie");
      if (cookie) headers.append("set-cookie", cookie);
    }
  }

  headers.set("x-edgeone-proxy", "cloudflare-worker");
  return headers;
}

export async function onRequest(context) {
  const { request } = context;
  const incomingUrl = new URL(request.url);

  let workerOrigin;
  try {
    workerOrigin = getWorkerOrigin(context);
  } catch (error) {
    return Response.json({ error: "EdgeOne 上游配置无效", detail: error.message }, { status: 500 });
  }

  const isSteamPage = incomingUrl.pathname === "/api/steam/page";
  if (isSteamPage) {
    if (!["GET", "HEAD"].includes(request.method)) {
      return new Response("Steam 登录、授权、POST 和账号操作已关闭。仅支持公开商店只读浏览。", {
        status: 405,
        headers: { Allow: "GET, HEAD", "Cache-Control": "no-store" }
      });
    }
    const raw = incomingUrl.searchParams.get("url") || "";
    let destination;
    try { destination = new URL(raw); } catch {
      return new Response("Steam 公开页面地址无效。", { status: 400 });
    }
    const permittedHost = destination.protocol === "https:" &&
      (destination.hostname === "store.steampowered.com" ||
       destination.hostname === "steamstatic.com" ||
       destination.hostname.endsWith(".steamstatic.com"));
    const authPath = destination.pathname.split("/").some((part) => ["login","openid","openidlogin","account","join","register","signup","signin","logout","twofactor","mobileconf","auth","password","recover"].includes(part.toLowerCase()));
    if (!permittedHost || authPath || destination.username || destination.password) {
      return new Response("本站只代理 Steam 公开商店与静态资源，登录及账号路径已关闭。", {
        status: 403,
        headers: { "Cache-Control": "no-store" }
      });
    }
  }

  const targetUrl = new URL(incomingUrl.pathname + incomingUrl.search, workerOrigin);
  const forwardHeaders = makeForwardHeaders(request, incomingUrl, context);
  if (isSteamPage) {
    forwardHeaders.delete("cookie");
    forwardHeaders.delete("authorization");
    forwardHeaders.delete("proxy-authorization");
  }

  if (request.headers.get("upgrade")?.toLowerCase() === "websocket") {
    if (isSteamPage) return new Response("Steam 账号会话与 WebSocket 登录已关闭。", { status: 405 });
    if (request.method !== "GET") return new Response("WebSocket upgrade requires GET.", { status: 405 });
    return proxyWebSocket(request, targetUrl, forwardHeaders);
  }

  try {
    const init = {
      method: request.method,
      headers: forwardHeaders,
      redirect: "manual"
    };
    if (request.method !== "GET" && request.method !== "HEAD" && request.body) {
      init.body = request.body;
      init.duplex = "half";
    }

    const upstream = await fetch(targetUrl.href, init);
    const headers = copyResponseHeaders(upstream.headers, { stripCookies: isSteamPage });
    return new Response(request.method === "HEAD" ? null : upstream.body, {
      status: upstream.status,
      statusText: upstream.statusText,
      headers
    });
  } catch (error) {
    console.error("EdgeOne API origin proxy failed:", {
      path: incomingUrl.pathname,
      requestId: context.server?.requestId,
      message: error?.message || String(error)
    });
    return Response.json({
      error: "EdgeOne 无法连接游戏站后端，请检查 Cloudflare Worker 上游是否可达",
      request_id: context.server?.requestId || null
    }, { status: 502 });
  }
}
