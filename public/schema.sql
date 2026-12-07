CREATE TABLE IF NOT EXISTS sources (
  slug TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  homepage TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'pc',
  enabled INTEGER NOT NULL DEFAULT 0,
  feed_url TEXT,
  feed_format TEXT,
  html_selectors_json TEXT NOT NULL DEFAULT '{}',
  download_links_authorized INTEGER NOT NULL DEFAULT 0,
  feed_hosts_json TEXT NOT NULL DEFAULT '[]',
  image_hosts_json TEXT NOT NULL DEFAULT '[]',
  image_referer TEXT,
  download_hosts_json TEXT NOT NULL DEFAULT '[]',
  proxy_hosts_json TEXT NOT NULL DEFAULT '[]',
  request_referer TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS source_crawl_state (
  source_slug TEXT PRIMARY KEY REFERENCES sources(slug),
  next_page_url TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS source_sitemap_state (
  source_slug TEXT PRIMARY KEY REFERENCES sources(slug),
  sitemap_urls_json TEXT NOT NULL DEFAULT '[]',
  next_index INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS games (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  title_en TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  instructions TEXT NOT NULL DEFAULT '',
  localized_json TEXT NOT NULL DEFAULT '{}',
  cover_url TEXT,
  cover_source_slug TEXT REFERENCES sources(slug),
  category TEXT NOT NULL DEFAULT '未分类',
  game_type TEXT NOT NULL DEFAULT 'pc' CHECK (game_type IN ('pc','online','retro')),
  play_url TEXT,
  embed_allowed INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'published' CHECK (status IN ('published','draft','removed')),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS game_platforms (
  game_id INTEGER NOT NULL REFERENCES games(id) ON DELETE CASCADE,
  platform TEXT NOT NULL CHECK (platform IN ('pc','mobile','browser','retro','console')),
  source_slug TEXT REFERENCES sources(slug),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (game_id, platform, source_slug)
);
CREATE INDEX IF NOT EXISTS idx_game_platforms_platform_game ON game_platforms(platform, game_id);

CREATE TABLE IF NOT EXISTS tags (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE
);

CREATE TABLE IF NOT EXISTS game_tags (
  game_id INTEGER NOT NULL REFERENCES games(id) ON DELETE CASCADE,
  tag_id INTEGER NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
  PRIMARY KEY (game_id, tag_id)
);

CREATE TABLE IF NOT EXISTS game_sources (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  game_id INTEGER NOT NULL REFERENCES games(id) ON DELETE CASCADE,
  source_slug TEXT NOT NULL REFERENCES sources(slug),
  source_url TEXT NOT NULL,
  source_item_id TEXT,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (source_slug, source_url)
);

CREATE TABLE IF NOT EXISTS downloads (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  game_source_id INTEGER NOT NULL REFERENCES game_sources(id) ON DELETE CASCADE,
  upstream_url TEXT NOT NULL,
  file_name TEXT NOT NULL DEFAULT 'download.bin',
  mime_type TEXT NOT NULL DEFAULT 'application/octet-stream',
  size_bytes INTEGER,
  version TEXT,
  platform TEXT,
  architecture TEXT,
  sha256 TEXT,
  package_name TEXT,
  is_authorized INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','disabled')),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (game_source_id, upstream_url)
);

CREATE INDEX IF NOT EXISTS idx_games_type_status_updated ON games(game_type, status, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_game_sources_game ON game_sources(game_id);
CREATE INDEX IF NOT EXISTS idx_downloads_source_status ON downloads(game_source_id, status, is_authorized);
CREATE INDEX IF NOT EXISTS idx_game_tags_tag ON game_tags(tag_id, game_id);


-- 资源站目录：默认禁用自动采集，必须在管理员导入配置中设置已授权的 feed/API 后再启用。
INSERT OR IGNORE INTO sources (slug, name, homepage, kind, image_hosts_json, download_hosts_json) VALUES
('byrut', 'BYRUTOR', 'https://byrutgame.org/', 'pc', '["byrutgame.org"]', '[]'),
('cartoongames', '卡通游戏站', 'https://cartoongames.io/', 'online', '["cartoongames.io"]', '[]'),
('80joy', '80Joy', 'https://www.80joy.com/', 'retro', '["80joy.com"]', '[]'),
('crazygames', 'CrazyGames', 'https://www.crazygames.com/', 'online', '["crazygames.com"]', '[]'),
('fruit-ninja-web', '水果忍者网页版', 'https://fn.heheda.top/', 'online', '["fn.heheda.top"]', '[]'),
('slither', '贪吃蛇在线版', 'https://slither.com/io', 'online', '["slither.com"]', '[]'),
('vmos', 'VMOS 云手机', 'https://shouji.vmos.cn/', 'other', '["vmos.cn"]', '[]'),
('poki', 'Poki', 'https://poki.com/zh', 'online', '["poki.com"]', '[]'),
('douyin-mini', '某音小游戏', 'https://sq.dl999.cn/', 'online', '["dl999.cn"]', '[]'),
('slowroads', 'Slow Roads', 'https://slowroads.io/', 'online', '["slowroads.io"]', '[]'),
('yikm', '小霸王其乐无穷', 'https://www.yikm.net/', 'retro', '["yikm.net"]', '[]'),
('play-cs', '在线 CS 1.6', 'https://play-cs.com/', 'online', '["play-cs.com"]', '[]'),
('board-games', '桌游合集', 'https://game.hullqin.cn/', 'online', '["hullqin.cn"]', '[]'),
('xkkgame', '小可游戏资源库', 'https://www.xkkgame.com/category/pcgames', 'pc', '["xkkgame.com"]', '[]'),
('gamebzk', 'GameBZK', 'https://gamebzk.com/', 'pc', '["gamebzk.com"]', '[]');

CREATE TABLE IF NOT EXISTS collection_control (
 id INTEGER PRIMARY KEY CHECK (id = 1),
 locked_until TEXT NOT NULL DEFAULT '1970-01-01 00:00:00',
 next_allowed_at TEXT NOT NULL DEFAULT '1970-01-01 00:00:00'
);

CREATE TABLE IF NOT EXISTS source_collection_stats (
 source_slug TEXT PRIMARY KEY REFERENCES sources(slug),
 last_run_at TEXT,
 last_status TEXT NOT NULL DEFAULT 'never',
 last_found INTEGER NOT NULL DEFAULT 0,
 last_imported INTEGER NOT NULL DEFAULT 0,
 last_discovered INTEGER NOT NULL DEFAULT 0,
 last_error TEXT
);


CREATE TABLE IF NOT EXISTS game_metadata_state (
  game_id INTEGER PRIMARY KEY REFERENCES games(id) ON DELETE CASCADE,
  attempts INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'pending',
  provider TEXT,
  match_confidence REAL,
  next_retry_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  last_error TEXT,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_game_metadata_state_due
  ON game_metadata_state(status, next_retry_at, attempts);

-- Supports the default newest-first catalogue without scanning every game row.
CREATE INDEX IF NOT EXISTS idx_games_status_updated_id ON games(status, updated_at DESC, id DESC);

CREATE TABLE IF NOT EXISTS catalog_seed_state (
  id INTEGER PRIMARY KEY CHECK (id=1),
  seed_version TEXT NOT NULL DEFAULT '',
  indexes_version TEXT NOT NULL DEFAULT '',
  locked_until TEXT NOT NULL DEFAULT '1970-01-01 00:00:00',
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
