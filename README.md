# STEAM GAME HUB 3.0

面向已获授权的资源站的游戏垂直搜索引擎。此版本将原来的静态示例卡片升级为：Cloudflare Worker API + D1 数据库 + FTS5 全文索引 + Cron 采集 + 授权下载流式代理。

## 当前能力

- 全站搜索：中文名、英文名、简介、标签和部分匹配；PC 本地目录未命中时补充 Steam 商店实时搜索。
- 首次访问自动初始化 D1 表结构、17 个资源站目录和 25 款基础游戏，无需先进入后台手动导入。
- 数据入库：通过受保护的 `/api/admin/import` 导入 JSON；每条游戏可关联多个来源。
- 定时采集：Cron 每 6 小时处理已启用的 JSON Feed、RSS 或公开 HTML 列表页。
- HTML 采集：使用 Cloudflare HTMLRewriter 按来源配置 CSS 选择器抽取公开页面内容。
- 图片代理：只从来源配置的图片主机白名单读取，并缓存 1 小时。
- 下载代理：仅允许 `authorized: true` 且下载域名在来源白名单里的文件；保留 HTTP Range / 206 响应，响应体以 ReadableStream 直通，不把大文件整体读进 Worker 内存。
- 来源直达：首页展示全部已配置资源站；无本地收录结果时提供按关键词限定站点的外部搜索入口。
- 已授权文件：只有 `downloads` 记录通过授权校验后，才使用本站 `/api/download/:id` 流式下载。
- 在线游戏：详情页和首页卡片会尝试把真实游戏入口加载到本站 iframe 中；第三方站点若通过 `X-Frame-Options` / CSP 禁止嵌入，浏览器会拒绝显示，页面提供原站备用入口，不会绕过源站限制。
- 资源清单：借鉴 AliceHub 自建软件源的结构化索引思路，为授权文件保存文件名、MIME、文件大小、版本、目标平台、CPU 架构和 SHA-256；详情页展示这些信息，支持同一游戏挂载多个文件与多个资源站路线。支持识别 APK、XAPK、APKM、APKS、OBB、ZIP、7Z、RAR、ISO 等格式。
- 安全边界：只有来源明确开启 `download_links_authorized`，且文件地址域名命中 `download_hosts` 白名单的文件，才会进入本站授权下载清单；未授权地址只用于分类识别，不会保存为本站下载入口。
- 操作说明：游戏记录可提供独立的 `instructions` 文本字段；JSON 目录采集会尝试读取 `instructions`、`controls`、`how_to_play` 等字段。缺少来源数据时，页面会明确显示“暂未采集”，不编造按键。
- 下载安全：未核实授权的来源不开放下载按钮；只有显式授权且域名白名单匹配的真实文件才会显示下载。
- 本站广告过滤：默认开启，过滤本站页面中常见广告槽、广告/追踪域名请求和广告弹窗。不会修改第三方在线游戏 iframe 的内部内容，也不承诺移除游戏运营方页面内的广告。

## 当前 BYRUTOR 来源与下载边界

- 当前唯一启用的资源站为 BYRUTOR；游戏详情页仅显示经过 HTTPS、主机白名单和详情页 URL 校验的来源页面。
- BYRUTOR 适配器保持 metadata-only。本站不抓取或展示其种子、磁力、网盘或可执行文件直链，也不把第三方文件标记为安全或已授权下载。
- 详情页会明确显示“暂未找到可验证的授权下载入口”，并提示优先使用发行商正版渠道。后续若增加其他下载来源，必须有明确分发授权、域名白名单和文件校验。
- 游戏详情中的中文翻译会保留标题、简介和操作说明原文；可通过 `GET /api/translation/status` 查看字段翻译缓存覆盖情况。翻译队列每分钟最多处理 3 款游戏，每款每轮只请求一个字段，失败后退避重试。公共翻译镜像可能不可用，未完成时会回退原文，不会伪装成已翻译。

## 目录结构

```text
steam-game-hub-v3/
├── wrangler.toml
├── migrations/0001_init.sql
├── src/worker.js
├── public/
│   ├── index.html
│   ├── styles.css
│   ├── app.js
│   ├── adblock.js
│   ├── game.html
│   ├── game.js
│   ├── admin.html
│   ├── admin.js
│   ├── import-template.json
│   └── _headers
└── examples/source-config-example.json
```

## 日常使用

网站正常浏览和搜索不需要管理员令牌，也不需要进入后台。首次打开首页时，Worker 会自动创建数据库表并写入基础目录。PC 游戏本地没有命中时会尝试 Steam 商店搜索；其他来源未收录时，可点击首页资源站入口或搜索结果页给出的站点限定搜索链接。

当前 25 款基础游戏主要提供真实的商店、资源站或在线游玩入口。没有取得明确授权的文件不会被伪装成下载资源，因此某些 PC 游戏会跳转至官方商店，而不是提供本站直下文件。

## 部署到你当前的 Cloudflare Worker

你目前的 Worker 项目名为 `steam-game-hub`。建议先下载并备份 GitHub 仓库当前文件，再将本包中的文件和文件夹上传到仓库根目录，覆盖同名旧文件。

### 1. 创建 D1 数据库

在 Cloudflare 控制台：

1. 左侧「存储与数据库」→「D1 SQL 数据库」。
2. 点击创建数据库，名称填写 `steam-game-hub-db`。
3. 创建完成后复制 **Database ID**。
4. 在 GitHub 仓库根目录打开 `wrangler.toml`，将：

   `REPLACE_WITH_D1_DATABASE_ID`

   替换成刚才复制的真实 Database ID。

`wrangler.toml` 已将数据库绑定命名为 `DB`，Worker 中通过 `env.DB` 访问。

### 2. 初始化数据库表

打开刚创建的 D1 数据库 → Console / SQL Console。

打开本包的 `migrations/0001_init.sql`，复制全部 SQL 到 D1 Console 执行。执行完成后会创建游戏、来源、标签、下载表和 FTS5 搜索索引，并预置你给出的资源站目录。

注意：预置来源默认未开启自动采集，且下载主机白名单初始为空；这可以防止在未确认许可和下载域名前误采集或误开放下载。

### 3. 设置管理员令牌

进入 Workers & Pages → `steam-game-hub` → Settings → Variables and Secrets。

添加一个 **Secret**：

- Name：`ADMIN_TOKEN`
- Value：自己生成一段长随机字符串（建议至少 32 个字符）

不要把这个令牌写入 `wrangler.toml`、GitHub 文件或公开聊天记录。

### 4. 提交并部署

将本包所有内容上传到 GitHub 仓库根目录，包含 `wrangler.toml`、`src`、`public`、`migrations` 文件夹。

Cloudflare Git 部署配置应使用：

- Build command：留空
- Deploy command：`npx wrangler deploy`
- Root directory：仓库根目录

提交 GitHub 后会触发部署。若配置或数据库 ID 缺失，部署日志会给出对应错误，不要反复创建同名 Worker。

## 配置来源采集器

本包预置的来源包括：BYRUTOR、卡通游戏站、80Joy、CrazyGames、水果忍者网页版、Slither、VMOS、Poki、某音小游戏、Slow Roads、小霸王其乐无穷、在线 CS 1.6、桌游合集、小可游戏资源库、GameBZK。

进入网站 `/admin.html`，粘贴 `ADMIN_TOKEN`，在 JSON 编辑框中提交来源配置和游戏数据。模板文件：`public/import-template.json`。

### JSON Feed 示例

```json
{
  "sources": [
    {
      "slug": "xkkgame",
      "name": "小可游戏资源库",
      "homepage": "https://www.xkkgame.com/",
      "kind": "pc",
      "enabled": true,
      "feed_url": "https://www.xkkgame.com/你已获许可的公开接口或Feed",
      "feed_format": "json",
      "feed_hosts": ["www.xkkgame.com"],
      "image_hosts": ["www.xkkgame.com", "images.example-cdn.com"],
      "image_referer": "https://www.xkkgame.com/",
      "download_hosts": ["download.example-cdn.com"],
      "request_referer": "https://www.xkkgame.com/"
    }
  ],
  "games": []
}
```

`feed_url` 必须是真实、公开且允许自动访问的 JSON Feed/API。不要把示例 URL 当作真实接口。

### HTML 列表页示例

对提供公开 HTML 列表页、但没有 API/RSS 的来源，可以配置 `feed_format: "html"` 和 CSS 选择器。需先在浏览器开发者工具中查看该站页面 DOM，再填写真实选择器：

```json
{
  "sources": [
    {
      "slug": "your-source",
      "name": "授权资源站",
      "homepage": "https://source.example.org/",
      "kind": "pc",
      "enabled": true,
      "feed_url": "https://source.example.org/games/",
      "feed_format": "html",
      "feed_hosts": ["source.example.org"],
      "image_hosts": ["source.example.org", "img.example-cdn.org"],
      "image_referer": "https://source.example.org/",
      "download_hosts": ["files.example-cdn.org"],
      "download_links_authorized": true,
      "html_selectors": {
        "card": ".game-card",
        "title": ".game-title",
        "link": "a.detail-link",
        "link_attr": "href",
        "image": "img.cover",
        "image_attr": "src",
        "description": ".game-description",
        "tag": ".tag",
        "download": "a.official-download",
        "download_attr": "href"
      }
    }
  ],
  "games": []
}
```

HTML 解析只读取公开列表页，限制单页 5 MB、每次最多 100 条。需要根据每个站真实 DOM 分别配置选择器；不要假设所有站点的 HTML 结构相同。如果页面内容由登录、付费墙或复杂 JavaScript 动态生成，优先使用网站公开 API、RSS 或对方提供的数据导出，不要绕过访问控制。

### JSON Feed 的每条游戏记录格式

```json
{
  "title": "游戏中文名",
  "title_en": "Game Title",
  "description": "游戏简介",
  "cover_url": "https://images.example.org/cover.jpg",
  "cover_source_slug": "your-source",
  "category": "动作",
  "game_type": "pc",
  "tags": ["动作", "RPG"],
  "sources": [
    {"slug": "your-source", "source_url": "https://source.example.org/game/123"}
  ],
  "downloads": [
    {
      "source_slug": "your-source",
      "url": "https://files.example.org/game.zip",
      "file_name": "game.zip",
      "mime_type": "application/zip",
      "size_bytes": 123456789,
      "authorized": true
    }
  ]
}
```

在线游玩游戏示例：

```json
{
  "title": "在线小游戏名称",
  "title_en": "Browser Game",
  "description": "浏览器直接游玩",
  "category": "休闲",
  "game_type": "online",
  "play_url": "https://games.example.org/play/abc",
  "embed_allowed": false,
  "tags": ["休闲", "在线小游戏"],
  "sources": [{"slug": "your-source", "source_url": "https://games.example.org/game/abc"}]
}
```

### 下载授权和防盗链配置

- 下载记录必须显式设置 `authorized: true`。
- 对应来源的 `download_hosts` 必须包含下载 URL 的主机名。
- 如果来源图片文档明确要求 Referer，可配置 `image_referer`；它只允许指向该来源的首页域名。
- 如果来源方的授权文档明确要求 Referer，可在来源配置中写 `request_referer`；本实现只使用你为该来源明确配置的值，不做通用伪装或绕过。
- 图片 URL 主机必须位于 `image_hosts` 白名单。
- 下载 URL 不会通过搜索 API 或游戏详情 API 返回给浏览器；用户只会看到 `/api/download/{id}`。
- 下载代理会跟随有限次数的重定向，并在每一跳检查目标主机仍在白名单中。

## 大文件与断点续传

下载 API 原样转发 `Range` / `If-Range`，支持源站返回 `206 Partial Content`。Worker 直接把上游 `ReadableStream` 作为响应 body 返回，不调用 `arrayBuffer()`、`blob()` 或 `text()` 读取文件内容，因此不会把整个大文件载入内存。Cloudflare Streams 文档也建议用流处理大响应以避免内存缓冲。

流式传输不等于无限带宽或不限时：超大文件、频繁下载、或源站限速时，优先使用授权的对象存储（如 R2）或来源方签发的短期下载 URL，并按其许可条件分发。

## 广告过滤说明

广告过滤开关默认开启，只处理本网站页面：隐藏常见广告容器、拦截已知广告/追踪主机的本站请求和广告弹窗。第三方在线游戏页面通常运行在独立域名的 iframe 或新标签页中，受浏览器同源策略隔离；本站不会也不能可靠地修改游戏内部 DOM、脚本或广告请求。要让在线游戏嵌入本站，必须由游戏运营方允许嵌入。过滤功能不应破坏第三方游戏本身的脚本或付费/奖励流程。

## API 清单

- `GET /api/health`：服务状态。
- `GET /api/search?q=&tag=&type=&page=`：搜索目录。
- `GET /api/game/{slug}`：游戏详情和已授权下载列表（不返回源站下载 URL）。
- `GET /api/sources`：资源站清单。
- `GET /api/image/{gameId}`：授权图片代理。
- `GET /api/download/{downloadId}`：授权下载流式代理，支持 Range。
- `POST /api/admin/import`：管理员数据导入，要求 `Authorization: Bearer ADMIN_TOKEN`。
- `POST /api/admin/collect`：管理员立即运行一次已启用的 feed 采集。

## 需要逐站完成的工作

当前 V3 已提供通用 JSON/RSS/HTML 采集器和来源配置系统，但尚未针对你列出的每个网站编造 CSS 选择器或 API 地址。需要逐站确认公开目录页面、真实 DOM/API、图片 CDN 域名、下载文件域名和许可范围后填入对应配置。这样才会得到真实的跨站索引结果，而不是假数据。

## 游戏元数据自动补全

新采集和已有游戏会进入持久化元数据补全队列。每分钟最多处理 2 款，避免一次性请求过多外部服务：

- 优先读取每个游戏真实详情页的 Open Graph 描述、封面和关键词。
- 配置 IGDB 凭据后，按游戏名精确匹配 IGDB，补充简介、类型、平台和封面。
- PC 游戏可通过 Steam 商店公开接口精确匹配，补充简介、封面、类型和分类。
- 配置 SteamGridDB API Key 后，可为仍缺少封面的游戏补充竖版封面。
- 只填充空字段，不覆盖已有简介和封面；标签采用合并方式，不因另一个资源站缺少标签而删除旧标签。
- 自动匹配必须是规范化名称完全一致且候选唯一；不确定的结果不会自动写入。
- 失败任务会退避重试，避免每分钟重复请求。部分字段仍缺失的游戏会定期重试，最多 6 次。

在 Cloudflare Worker 的 Settings → Variables and Secrets 中按需添加以下 Secret（不要提交到 GitHub）：

- `IGDB_CLIENT_ID`
- `IGDB_CLIENT_SECRET`
- `STEAMGRIDDB_API_KEY`

IGDB 凭据来自 Twitch Developer Console；SteamGridDB Key 可在 SteamGridDB 个人设置的 API 页面生成。没有配置这些凭据时，来源详情页提取和无需密钥的 Steam 商店匹配仍会运行。

诊断接口：`GET /api/metadata/status`，返回简介、封面、标签缺失数量及补全队列状态。新表 `game_metadata_state` 会随 Worker 的数据库初始化自动创建。



## Per-source enhanced proxy

- `/api/source-proxy/:slug?url=...` only allows the source's feed_hosts, image_hosts, download_hosts, and explicitly configured proxy_hosts; every redirect is checked again.
- Supports GET/HEAD/POST/PUT/PATCH/DELETE, request bodies and Content-Type. HTML forms, Fetch and XHR are rewritten to the same-origin proxy.
- Supports WebSocket handshakes and bidirectional message forwarding for allowlisted hosts.
- Binary responses stream directly and preserve Range, If-Range, 206, Content-Range, Content-Length, ETag and Last-Modified. Download ranges are not cached.
- Add explicit third-party API, WebSocket or CDN domains to proxy_hosts in public/source-config.json for each source. Do not use wildcards or add unknown hosts.
- Upstream anti-bot, login, CAPTCHA, WebRTC, anti-cheat and network restrictions can still prevent a game from working; proxy support is not a universal guarantee.


## Proxy diagnostics and mainland access

- Run `GET /api/proxy/check?source=poki` (replace `poki` with a configured source slug) after deploying to test which configured source domains the Worker can reach. Use `GET /api/proxy/check?source=steam` to probe the Steam Store, Web API, Community, Help Center and Windows installer CDN from the Worker. `reachable` means an HTTP response was received; it does not prove that the game itself can start.
- Poki's official HTML5 SDK is hosted at `game-cdn.poki.com`; game artwork is served from `poki-cdn.com`. CrazyGames documents game build origins under `*.game-files.crazygames.com` and its SDK under `sdk.crazygames.com`. These domains are explicitly configured for proxy routing.
- For better reachability from mainland China, attach a domain you own to the Worker through Cloudflare Workers > Settings > Domains & Routes, then test from the target networks. A custom domain may improve accessibility but is not a guarantee. Cloudflare China Network requires Enterprise, ICP-related compliance and partner onboarding; a Free `workers.dev` deployment cannot guarantee mainland connectivity.
- Steam Store pages and metadata can be browsed through the Store proxy where Steam accepts the Worker request. Steam client/depot downloads still require Steam's authenticated CDN entitlement and are not provided by this public web proxy.


### Steam Store page access

- The Steam entry opens the internal Steam search page. Search requests are fetched server-side, and both the Steam Store homepage and individual product pages open through `/api/steam/page` on this Worker. Store HTML, Steam static assets, and allowed page requests are routed through the same-origin proxy; the browser is not sent to `store.steampowered.com` for the default action.
- The Steam page proxy is read-only and limited to the public Store host and Steam static asset CDN. It supports `GET`/`HEAD` only, does not forward account cookies or authentication headers, and blocks login/account paths. It also streams the official Windows installer from `cdn.fastly.steamstatic.com/client/installer/SteamSetup.exe` through the Worker.
- Steam account login, Steam Guard, authentication, and account actions are intentionally not supported by this project. The Netlify Edge Function and EdgeOne API adapter reject Steam login/account paths, POST requests, cookies, and authorization headers; the Cloudflare Worker code also applies the same read-only restrictions when deployed.
- Steam Store browsing and client-installer download are not the same as downloading a game. Game search cards also include a `steam://install/{appid}` link that hands installation to an already installed local Steam client. Game depots are delivered by SteamPipe to that client. This Worker does not tunnel the Steam client's traffic or relay its authenticated depot-download protocol. Payments and third-party checkout redirects are not proxied.
- Mainland China reachability still depends on whether the user's network can reach this Worker hostname. The present `workers.dev` deployment is not a guaranteed mainland access path. A domain owned by the project and tested from Mainland China is the next infrastructure step; Cloudflare China Network requires Enterprise onboarding and a valid ICP filing/license.


## EdgeOne mainland access entry

This repository can be deployed to EdgeOne Pages as a mainland-facing entry while keeping the existing Cloudflare Worker and D1 backend:

- Static pages and assets are copied from `public/` into the EdgeOne deployment output.
- `cloud-functions/api/[[default]].js` forwards every `/api/*` request to the existing Cloudflare Worker. HTTP response bodies remain streamed; WebSocket requests are bridged with the Node.js Cloud Function runtime.
- The adapter sets `x-forwarded-host` and `x-forwarded-proto`, allowing the Cloudflare proxy to recognise the original EdgeOne page URL when constructing source-site Referer headers.
- The upstream can be changed with the EdgeOne project environment variable `CLOUDFLARE_WORKER_ORIGIN`; it must be an HTTPS origin only. The current Worker URL is the default.
- `npm run build:edgeone` copies the static site to `dist/`; the official EdgeOne CLI then compiles the Node.js Cloud Function into `.edgeone/cloud-functions/api-node` and places static files under `.edgeone/assets`.
- GitHub Actions workflow `Deploy EdgeOne China Access Layer` runs `edgeone makers build`, validates the compiled function bundle and deploys the complete `.edgeone/` artifact when `EDGEONE_API_TOKEN` is configured as a repository Action secret. Without that secret, the workflow reports a skipped deploy rather than claiming the site is live.

### First EdgeOne deployment

1. Open the **China** EdgeOne console for a Mainland-China acceleration deployment: https://console.cloud.tencent.com/edgeone/pages
2. Complete any account verification and domain ICP filing/licensing requirements. To attach a domain to a Mainland-China or Global-including-Mainland acceleration zone, the domain must already have ICP filing.
3. Create an EdgeOne API token in the China console. Do not paste it into source code or chat.
4. In GitHub, open **Settings → Secrets and variables → Actions → New repository secret**, name it `EDGEONE_API_TOKEN`, and paste the token there.
5. The next push to `main`, or a manual run of the EdgeOne deployment workflow, deploys project `steam-game-hub`.
6. Add and verify your own domain in EdgeOne Pages **Domain Management**, then point its DNS records exactly as the console instructs.

After deployment, verify `/api/health`, `/api/sources/status`, `/api/proxy/check?source=steam`, Steam search, the Steam installer download, and a real WebSocket-based online game. A successful build alone does not prove mainland connectivity or successful upstream reachability.

Important: the EdgeOne entry improves the client-to-site route only when the project is deployed in an eligible mainland acceleration zone and the domain requirements are met. The API still calls the Cloudflare Worker as its backend; test EdgeOne-to-Cloudflare reachability after deployment. If that upstream route is unreliable, the next stage is moving the API runtime and D1-equivalent database to a China-region backend rather than adding more browser-side proxying.


## 资源清单字段

授权下载记录可选提供以下字段：

- `version`：资源版本号，例如 `1.2.0`
- `platform`：目标平台，例如 `android`、`windows`、`linux`
- `architecture`：CPU 架构，例如 `arm64-v8a`、`x86_64`
- `sha256`：文件的 64 位 SHA-256 十六进制校验值
- `package_name`：Android 应用包名，例如 `com.example.game`
- `size_bytes`：文件大小（字节）

旧版 D1 数据库会在升级后通过一次性增量迁移增加上述元数据列；不会重建现有游戏数据。普通搜索和详情读取不会重复执行迁移写入。
