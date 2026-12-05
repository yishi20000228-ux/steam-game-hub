# STEAM GAME HUB

静态游戏聚合搜索站，适用于 GitHub + Cloudflare Pages。

文件：`index.html`、`styles.css`、`app.js`、`games.json`、`data.json`。

上传全部文件到 GitHub 仓库根目录，再用 Cloudflare Pages 导入仓库。Framework preset 选 None，Build command 留空，输出目录使用根目录 `.`。

当前搜索会按 `games.json` 中的中文名、英文名和标签本地筛选，游戏卡片以双列图片卡片呈现，并给出对应来源网站的公开网页搜索入口。原 Emu666 条目已移除，改用用户提供的在线小游戏来源（某音小游戏等）。此版本不会抓取第三方网站实时结果，也不会自动提取网盘链接；真正跨站实时聚合需要网站开放 API/RSS/搜索接口或取得许可。
