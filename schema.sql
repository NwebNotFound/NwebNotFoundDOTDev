-- secret TURNSTILE_SECRET set via API (wrangler secret put TURNSTILE_SECRET)
CREATE TABLE IF NOT EXISTS entries (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, message TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT (datetime('now')));
-- Phase 1 (Discord-Login): nicht-destruktive Erweiterungen
ALTER TABLE entries ADD COLUMN discord_id TEXT;
ALTER TABLE entries ADD COLUMN avatar TEXT;
CREATE TABLE IF NOT EXISTS sessions (id TEXT PRIMARY KEY, discord_id TEXT NOT NULL, username TEXT NOT NULL, global_name TEXT, avatar TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now')), expires_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires_at);
CREATE TABLE IF NOT EXISTS mc_snapshot (id INTEGER PRIMARY KEY CHECK (id = 1), data TEXT NOT NULL, updated_at INTEGER NOT NULL);
-- Phase 2 (Profile): verknüpfte Accounts + Spieler-Stats (vom Discord-Bot gepusht)
CREATE TABLE IF NOT EXISTS mc_links (discord_id TEXT PRIMARY KEY, mc_name TEXT NOT NULL, mc_uuid TEXT NOT NULL, has_role INTEGER NOT NULL DEFAULT 0, verified INTEGER NOT NULL DEFAULT 0, updated_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS idx_mc_links_uuid ON mc_links(mc_uuid);
CREATE TABLE IF NOT EXISTS mc_player_stats (mc_uuid TEXT PRIMARY KEY, stats TEXT NOT NULL, updated_at INTEGER NOT NULL, details TEXT);
-- Phase 4 (Markt)
CREATE TABLE IF NOT EXISTS mc_market (item TEXT PRIMARY KEY, buy_price REAL NOT NULL, sell_price REAL NOT NULL, base_price REAL NOT NULL, volume_24h_qty REAL NOT NULL DEFAULT 0, volume_24h_cp REAL NOT NULL DEFAULT 0, trades_24h INTEGER NOT NULL DEFAULT 0, change_24h_pct REAL NOT NULL DEFAULT 0, updated_at INTEGER NOT NULL, buy_locked INTEGER NOT NULL DEFAULT 0, sell_locked INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS mc_market_history (item TEXT NOT NULL, hour_ts INTEGER NOT NULL, avg_price REAL NOT NULL, min_price REAL NOT NULL, max_price REAL NOT NULL, volume_qty REAL NOT NULL DEFAULT 0, PRIMARY KEY (item, hour_ts));
CREATE INDEX IF NOT EXISTS idx_mc_mh_ts ON mc_market_history(hour_ts);
-- Phase 5: Spielershops, Auktionshaus, Website-Warteschlangen (Geld in Cent)
CREATE TABLE IF NOT EXISTS mc_blobs (kind TEXT PRIMARY KEY, data TEXT NOT NULL, updated_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS mc_bids_pending (id TEXT PRIMARY KEY, auction_id TEXT NOT NULL, bidder_uuid TEXT NOT NULL, bidder_name TEXT, discord_id TEXT, amount INTEGER NOT NULL, source TEXT NOT NULL, created_at INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'pending', reason TEXT, acked_at INTEGER, ip TEXT, ip_hash TEXT);
CREATE INDEX IF NOT EXISTS idx_bids_status ON mc_bids_pending(status, created_at);
CREATE INDEX IF NOT EXISTS idx_bids_auction ON mc_bids_pending(auction_id);
CREATE INDEX IF NOT EXISTS idx_bids_discord ON mc_bids_pending(discord_id, created_at);
CREATE TABLE IF NOT EXISTS mc_shop_orders_pending (id TEXT PRIMARY KEY, shop_id TEXT, item TEXT NOT NULL, qty INTEGER NOT NULL, buyer_uuid TEXT NOT NULL, buyer_name TEXT, discord_id TEXT, unit_price INTEGER, source TEXT NOT NULL, created_at INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'pending', reason TEXT, acked_at INTEGER, ip TEXT, ip_hash TEXT, listing_id TEXT, type TEXT NOT NULL DEFAULT 'shop');
CREATE INDEX IF NOT EXISTS idx_orders_status ON mc_shop_orders_pending(status, created_at);
CREATE INDEX IF NOT EXISTS idx_orders_discord ON mc_shop_orders_pending(discord_id, created_at);
CREATE INDEX IF NOT EXISTS idx_bids_ip ON mc_bids_pending(ip, created_at);
CREATE INDEX IF NOT EXISTS idx_orders_ip ON mc_shop_orders_pending(ip, created_at);
-- 0014: nur noch ip_hash schreiben; Altdaten behalten ihre Klartext-ip
CREATE INDEX IF NOT EXISTS idx_bids_ip_hash ON mc_bids_pending(ip_hash, created_at);
CREATE INDEX IF NOT EXISTS idx_orders_ip_hash ON mc_shop_orders_pending(ip_hash, created_at);
-- (nachgetragen) Bestenlisten + Detail-Stats
CREATE TABLE IF NOT EXISTS mc_leaderboards (kind TEXT PRIMARY KEY, data TEXT NOT NULL, updated_at INTEGER NOT NULL);
-- ALTER TABLE mc_player_stats ADD COLUMN details TEXT;

-- (Migration bestehender DBs, in CREATE enthalten) ALTER TABLE mc_shop_orders_pending ADD COLUMN listing_id TEXT;
-- (Migration bestehender DBs, in CREATE enthalten) ALTER TABLE mc_market ADD COLUMN buy_locked INTEGER NOT NULL DEFAULT 0;
-- (Migration bestehender DBs, in CREATE enthalten) ALTER TABLE mc_market ADD COLUMN sell_locked INTEGER NOT NULL DEFAULT 0;
-- Key/Value-Metadaten (price_reset_at aus dem Ingest, Vorrang vor env PRICE_RESET_AT)
CREATE TABLE IF NOT EXISTS mc_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS feedback (id INTEGER PRIMARY KEY AUTOINCREMENT, discord_id TEXT NOT NULL, mc_uuid TEXT, mc_name TEXT, category TEXT NOT NULL CHECK (category IN ('bug','idea','other')), text TEXT NOT NULL CHECK (length(text) <= 2000), location TEXT, status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','in_progress','done','rejected')), created_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS idx_feedback_status ON feedback(status, created_at);
CREATE INDEX IF NOT EXISTS idx_feedback_discord ON feedback(discord_id, created_at);

-- 0006: Bank-Direktkauf (type='bank_buy') + ausgeblendete Bestellungen pro User
CREATE INDEX IF NOT EXISTS idx_orders_type ON mc_shop_orders_pending(type, status, created_at);
CREATE TABLE IF NOT EXISTS mc_order_hidden (discord_id TEXT NOT NULL, order_id TEXT NOT NULL, hidden_at INTEGER NOT NULL, PRIMARY KEY (discord_id, order_id));
-- Parkour-Bestzeiten (Migration 0005)
CREATE TABLE IF NOT EXISTS mc_parkour (course TEXT NOT NULL, mc_uuid TEXT NOT NULL, mc_name TEXT, time_ms INTEGER NOT NULL, set_at TEXT NOT NULL, PRIMARY KEY (course, mc_uuid));
CREATE INDEX IF NOT EXISTS idx_mc_parkour_course_time ON mc_parkour(course, time_ms);
-- Parkour-Anzeigenamen (Migration 0007)
CREATE TABLE IF NOT EXISTS mc_parkour_courses (course TEXT PRIMARY KEY, course_name TEXT NOT NULL, course_icon TEXT, updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS mc_price_ticks (item TEXT NOT NULL, ts INTEGER NOT NULL, buy_price REAL NOT NULL, sell_price REAL NOT NULL, buy_locked INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (item, ts));
CREATE INDEX IF NOT EXISTS idx_mc_pt_ts ON mc_price_ticks(ts);
CREATE TABLE IF NOT EXISTS mc_economy_daily (day TEXT PRIMARY KEY, money_supply_cp INTEGER NOT NULL, minted_cp INTEGER, burned_cp INTEGER, net_cp INTEGER, updated_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS mc_player_ranks (uuid TEXT PRIMARY KEY, name TEXT NOT NULL, rank TEXT NOT NULL, color TEXT NOT NULL, weight INTEGER NOT NULL, updated_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS mc_pvp_stats (uuid TEXT PRIMARY KEY, name TEXT NOT NULL, wins INTEGER NOT NULL, losses INTEGER NOT NULL, draws INTEGER NOT NULL, matches INTEGER NOT NULL, winrate_pct INTEGER, favorite_kit TEXT, updated_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS mc_vip_commands (
  id TEXT PRIMARY KEY,
  request_id TEXT NOT NULL,
  action TEXT NOT NULL,
  world_id TEXT NOT NULL,
  actor_uuid TEXT NOT NULL,
  actor_name TEXT NOT NULL,
  owner_uuid TEXT NOT NULL,
  discord_id TEXT NOT NULL,
  name TEXT,
  role TEXT,
  visibility TEXT,
  info TEXT,
  world_type TEXT,
  settings TEXT,
  source TEXT NOT NULL DEFAULT 'web',
  created_at INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  reason TEXT,
  acked_at INTEGER,
  ip TEXT,
  ip_hash TEXT,
  UNIQUE (discord_id, request_id)
);
CREATE INDEX IF NOT EXISTS idx_vip_cmd_status ON mc_vip_commands(status, created_at);
CREATE INDEX IF NOT EXISTS idx_vip_cmd_world ON mc_vip_commands(world_id, status);
CREATE INDEX IF NOT EXISTS idx_vip_cmd_ip_hash ON mc_vip_commands(ip_hash, created_at);

CREATE TABLE IF NOT EXISTS blog_posts (
  id TEXT PRIMARY KEY,                 -- random UUID
  slug TEXT NOT NULL UNIQUE,           -- [a-z0-9-]{1,80}
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'withdrawn')),
  category TEXT NOT NULL CHECK (category IN ('bauen', 'server', 'musik', 'notizen')),
  tags TEXT NOT NULL DEFAULT '[]',     -- JSON array of strings
  title_de TEXT NOT NULL,
  summary_de TEXT NOT NULL DEFAULT '',
  body_de TEXT NOT NULL DEFAULT '',    -- Markdown, rendered (sanitised) on the server
  title_en TEXT,
  summary_en TEXT,
  body_en TEXT,
  preview_token TEXT,                  -- secret link for drafts (editor)
  author_id TEXT,                      -- discord id of the admin who wrote it
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  published_at INTEGER                 -- first publish, ms; NULL while never published
);
CREATE INDEX IF NOT EXISTS blog_posts_pub ON blog_posts (status, published_at);

-- One optional JPEG per post. Keep bytes out of the post and metadata queries.
CREATE TABLE IF NOT EXISTS blog_covers (
  post_id TEXT PRIMARY KEY NOT NULL REFERENCES blog_posts(id) ON DELETE CASCADE,
  cover_key TEXT NOT NULL,
  alt TEXT NOT NULL DEFAULT '' CHECK (length(alt) <= 160),
  width INTEGER NOT NULL CHECK (width BETWEEN 1 AND 1440),
  height INTEGER NOT NULL CHECK (height BETWEEN 1 AND 960),
  jpeg BLOB NOT NULL CHECK (typeof(jpeg) = 'blob' AND length(jpeg) BETWEEN 1 AND 393216)
);

-- Reactions: one per kind per account (toggle). Counts are public, who reacted is not.
CREATE TABLE IF NOT EXISTS blog_reactions (
  post_id TEXT NOT NULL,
  discord_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('heart', 'star', 'sun')),   -- migrations/0017
  created_at INTEGER NOT NULL,
  PRIMARY KEY (post_id, discord_id, kind)
);

-- Reading progress per signed-in account (private profile "Weiterlesen").
CREATE TABLE IF NOT EXISTS blog_reads (
  discord_id TEXT NOT NULL,
  post_id TEXT NOT NULL,
  pct INTEGER NOT NULL CHECK (pct BETWEEN 0 AND 100),
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (discord_id, post_id)
);
-- NwebOS profile v3 (migration 0018): settings, game stats, badges per Discord account
CREATE TABLE IF NOT EXISTS user_prefs (
  discord_id TEXT PRIMARY KEY,
  lang TEXT,
  theme TEXT,
  sound INTEGER,
  boot INTEGER,
  reduced_motion INTEGER,
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS game_stats (
  discord_id TEXT NOT NULL,
  game TEXT NOT NULL,
  variant TEXT NOT NULL,
  played INTEGER NOT NULL DEFAULT 0,
  won INTEGER NOT NULL DEFAULT 0,
  best INTEGER,
  streak INTEGER NOT NULL DEFAULT 0,
  best_streak INTEGER NOT NULL DEFAULT 0,
  dist TEXT,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (discord_id, game, variant)
);
CREATE TABLE IF NOT EXISTS user_badges (
  discord_id TEXT NOT NULL,
  badge TEXT NOT NULL,
  earned_at INTEGER NOT NULL,
  PRIMARY KEY (discord_id, badge)
);
CREATE TABLE IF NOT EXISTS site_blocks (
  key TEXT NOT NULL,
  lang TEXT NOT NULL,
  json TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (key, lang)
);
-- The Projekte window, in `sort` order. status: live | neu | bald | idee; progress 0..10. Visibility is separate.
CREATE TABLE IF NOT EXISTS projects (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  sort INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'idee',
  progress INTEGER NOT NULL DEFAULT 0,
  href TEXT NOT NULL DEFAULT '',
  icon TEXT NOT NULL DEFAULT 'about',
  title_de TEXT NOT NULL,
  title_en TEXT,
  text_de TEXT NOT NULL DEFAULT '',
  text_en TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  updated_at INTEGER NOT NULL,
  published INTEGER NOT NULL DEFAULT 1 CHECK (published IN (0, 1))
);
-- Site news (Neuigkeiten). area: website | server | blog; status: draft | live. Server entries also keep coming
-- from mc-changelog.js.
CREATE TABLE IF NOT EXISTS changelog (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  day TEXT NOT NULL,
  area TEXT NOT NULL DEFAULT 'website',
  title_de TEXT NOT NULL,
  title_en TEXT,
  text_de TEXT NOT NULL DEFAULT '',
  text_en TEXT,
  status TEXT NOT NULL DEFAULT 'draft',
  sort INTEGER NOT NULL DEFAULT 0,
  version INTEGER NOT NULL DEFAULT 1,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS changelog_day ON changelog (status, day DESC);
-- Guestbook moderation: hidden entries are not shown publicly (reversible); reported = flagged for a look.
ALTER TABLE entries ADD COLUMN hidden INTEGER NOT NULL DEFAULT 0;
ALTER TABLE entries ADD COLUMN reported INTEGER NOT NULL DEFAULT 0;
-- Every admin write: who, what, and the row before (like vip_admin_log).
CREATE TABLE IF NOT EXISTS admin_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at INTEGER NOT NULL,
  discord_id TEXT NOT NULL,
  section TEXT NOT NULL,
  item TEXT NOT NULL,
  action TEXT NOT NULL,
  before_json TEXT
);
CREATE INDEX IF NOT EXISTS admin_log_at ON admin_log (at DESC);
CREATE TABLE IF NOT EXISTS writing_series (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT NOT NULL UNIQUE,
  title_de TEXT NOT NULL,
  title_en TEXT,
  status TEXT NOT NULL DEFAULT 'live',
  sort INTEGER NOT NULL DEFAULT 0,
  version INTEGER NOT NULL DEFAULT 1,
  updated_at INTEGER NOT NULL
);
-- A chapter (kind story, series_id + chapter set) or a short text (kind short). status: draft | live | archived
-- (archived: off the lists, still reachable by its address — like `archived: true` in the old front matter).
CREATE TABLE IF NOT EXISTS writing_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  series_id INTEGER,
  kind TEXT NOT NULL DEFAULT 'story',
  chapter INTEGER,
  slug TEXT NOT NULL UNIQUE,
  title_de TEXT NOT NULL,
  title_en TEXT,
  body_de TEXT NOT NULL DEFAULT '',
  body_en TEXT,
  tags TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'draft',
  published_at INTEGER,
  version INTEGER NOT NULL DEFAULT 1,
  updated_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS writing_items_chapter ON writing_items (series_id, chapter) WHERE series_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS writing_items_status ON writing_items (status, published_at DESC);
ALTER TABLE changelog ADD COLUMN source TEXT;
ALTER TABLE changelog ADD COLUMN edited INTEGER NOT NULL DEFAULT 0;
ALTER TABLE changelog ADD COLUMN pr_url TEXT;
-- An optional release label, independent of the area. Existing entries stay
-- NULL and retain the title-based RSS identifiers used before this migration.
-- New unlabelled entries use the empty string and stable row-based IDs.
ALTER TABLE changelog ADD COLUMN change_type TEXT
  CHECK (change_type IS NULL OR change_type IN ('', 'new', 'improved', 'fixed'));

CREATE UNIQUE INDEX IF NOT EXISTS changelog_source ON changelog (source) WHERE source IS NOT NULL;

-- Owner-managed releases. Only an explicit publish makes a completed audio item public.
-- Raw media is in the dedicated, unlisted STUDIO_AUDIO binding. No audio in D1.
CREATE TABLE IF NOT EXISTS studio_items (
  id TEXT PRIMARY KEY NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('track','loop','project')),
  state TEXT NOT NULL DEFAULT 'draft' CHECK (state IN ('draft','live','deleting')),
  meta TEXT NOT NULL,
  files TEXT NOT NULL,
  bytes INTEGER NOT NULL CHECK (bytes > 0),
  version INTEGER NOT NULL DEFAULT 1,
  updated_at INTEGER NOT NULL,
  published_at INTEGER,
  CHECK (kind <> 'project' OR state <> 'live')
) STRICT;
CREATE INDEX IF NOT EXISTS studio_public ON studio_items (state, published_at DESC);

-- Shared 128x128 Pixel Wall. History survives account deletion without actor links.
-- An actor key is a random per-member pseudonym. Only the private lookup contains Discord IDs.
CREATE TABLE IF NOT EXISTS pixelwand_members (
  discord_id TEXT PRIMARY KEY NOT NULL,
  actor TEXT NOT NULL UNIQUE,
  created_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  total INTEGER NOT NULL DEFAULT 0,
  blocked_until INTEGER NOT NULL DEFAULT 0
) STRICT;

CREATE TABLE IF NOT EXISTS pixel_log (
  id INTEGER PRIMARY KEY,
  user_id TEXT,
  request_id TEXT,
  x INTEGER NOT NULL CHECK (x BETWEEN 0 AND 127),
  y INTEGER NOT NULL CHECK (y BETWEEN 0 AND 127),
  color INTEGER CHECK (color BETWEEN 0 AND 15),
  prev_color INTEGER CHECK (prev_color BETWEEN 0 AND 15),
  placed_at INTEGER NOT NULL,
  restore_through INTEGER,
  replaces_id INTEGER REFERENCES pixel_log (id),
  correction_generation TEXT UNIQUE,
  CHECK (
    (restore_through IS NULL AND replaces_id IS NULL AND correction_generation IS NULL AND color IS NOT NULL)
    OR (restore_through >= 0 AND restore_through IS NOT NULL AND replaces_id IS NOT NULL
      AND restore_through < replaces_id AND correction_generation IS NOT NULL)
  ),
  UNIQUE (user_id, request_id)
) STRICT;

CREATE INDEX IF NOT EXISTS pixel_log_user_time ON pixel_log (user_id, placed_at DESC) WHERE restore_through IS NULL;
CREATE INDEX IF NOT EXISTS pixel_log_cell_history ON pixel_log (x, y, id DESC);

CREATE TABLE IF NOT EXISTS pixelwand_board (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  generation TEXT NOT NULL,
  frozen INTEGER NOT NULL DEFAULT 0 CHECK (frozen IN (0,1))
) STRICT;

INSERT OR IGNORE INTO pixelwand_board (id, generation) VALUES (1, lower(hex(randomblob(16))));

CREATE TABLE IF NOT EXISTS pixels (
  x INTEGER NOT NULL CHECK (x BETWEEN 0 AND 127),
  y INTEGER NOT NULL CHECK (y BETWEEN 0 AND 127),
  color INTEGER NOT NULL CHECK (color BETWEEN 0 AND 15),
  user_id TEXT,
  placed_at INTEGER NOT NULL,
  placement_id INTEGER NOT NULL REFERENCES pixel_log (id),
  PRIMARY KEY (x, y)
) STRICT;

-- Short-lived admission keys are separate from both placement tables.
CREATE TABLE IF NOT EXISTS pixelwand_admission (
  attempt_id TEXT PRIMARY KEY NOT NULL,
  network_key TEXT NOT NULL,
  placed_at INTEGER NOT NULL
) STRICT;

CREATE INDEX IF NOT EXISTS pixelwand_admission_network_time ON pixelwand_admission (network_key, placed_at DESC);
CREATE INDEX IF NOT EXISTS pixelwand_admission_expiry ON pixelwand_admission (placed_at);

-- A grant follows the Discord session and is revoked when it is deleted.
CREATE TABLE IF NOT EXISTS pixelwand_verified_sessions (
  session_id TEXT PRIMARY KEY NOT NULL REFERENCES sessions (id) ON DELETE CASCADE
) STRICT;

-- Short-lived Siteverify replay claims. Keep no raw token or session/account ID here.
CREATE TABLE IF NOT EXISTS pixelwand_turnstile_tokens (
  digest TEXT PRIMARY KEY NOT NULL,
  claim TEXT NOT NULL,
  expires_at INTEGER NOT NULL
) STRICT;
CREATE INDEX IF NOT EXISTS pixelwand_turnstile_expiry ON pixelwand_turnstile_tokens (expires_at);

CREATE INDEX IF NOT EXISTS pixel_log_links ON pixel_log (placed_at) WHERE user_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS pixels_links ON pixels (placed_at) WHERE user_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS pixels_actor ON pixels (user_id) WHERE user_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS pixels_recent ON pixels (placement_id DESC);

CREATE TABLE IF NOT EXISTS pixelwand_reports (
  placement_id INTEGER NOT NULL REFERENCES pixel_log (id),
  actor TEXT NOT NULL REFERENCES pixelwand_members (actor) ON DELETE CASCADE,
  sent_at INTEGER NOT NULL,
  reviewed INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (placement_id, actor)
) STRICT;
CREATE INDEX IF NOT EXISTS pixelwand_reports_actor ON pixelwand_reports (actor, sent_at DESC);
CREATE INDEX IF NOT EXISTS pixelwand_reports_open ON pixelwand_reports (reviewed, sent_at);

-- Bounded moderation trail, with no network or account fields.
CREATE TABLE IF NOT EXISTS pixelwand_actions (
  id INTEGER PRIMARY KEY,
  action TEXT NOT NULL,
  at INTEGER NOT NULL,
  placement_id INTEGER,
  generation TEXT NOT NULL UNIQUE
) STRICT;
CREATE INDEX IF NOT EXISTS pixelwand_actions_expiry ON pixelwand_actions (at);

-- Recovery snapshots contain only palette indexes, blank = 255.
CREATE TABLE IF NOT EXISTS pixelwand_backups (
  at INTEGER PRIMARY KEY,
  cursor INTEGER NOT NULL,
  pixels BLOB NOT NULL CHECK (length(pixels) = 16384)
) STRICT;

-- Guestbook replies (one level) and hearts. Additive: existing entries keep parent_id NULL.
-- A reply is an ordinary entry, so reporting, hiding, the flood guard, the export and account deletion all apply to it.
-- Deleting an entry deletes its replies and hearts. Counts are public, who left a heart is not.
ALTER TABLE entries ADD COLUMN parent_id INTEGER REFERENCES entries (id) ON DELETE CASCADE;
CREATE INDEX IF NOT EXISTS entries_parent ON entries (parent_id) WHERE parent_id IS NOT NULL;
CREATE TABLE IF NOT EXISTS entry_hearts (
  entry_id INTEGER NOT NULL REFERENCES entries (id) ON DELETE CASCADE,
  discord_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (entry_id, discord_id)
) STRICT;
CREATE INDEX IF NOT EXISTS entry_hearts_owner ON entry_hearts (discord_id);

-- Chirp timeline: hearts and replies on official posts (release notes, Card Bound news, blog, music, writing).
-- Additive only. A reply to an official post is an ordinary top-level guestbook entry that names the post in `about`,
-- so reporting, hiding, the flood guard, the export and account deletion already cover it.
ALTER TABLE entries ADD COLUMN about TEXT;
CREATE INDEX IF NOT EXISTS entries_about ON entries (about) WHERE about IS NOT NULL;
CREATE TABLE IF NOT EXISTS post_hearts (
  post_id TEXT NOT NULL,
  discord_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (post_id, discord_id)
) STRICT;
CREATE INDEX IF NOT EXISTS post_hearts_owner ON post_hearts (discord_id);
-- Cross-device sync for signed-in visitors (achievements found on this device, Chirp follows and saved posts, wallpaper).
-- Additive only. One row per account and namespace ('badges', 'chirp', 'desk'); `json` is validated by src/sync.js,
-- at most 8 KB, and `rev` is the optimistic-lock counter. Read through /api/me?sync=1, written by POST /api/profile/sync,
-- part of the data export and removed by the profile deletion. Never holds drafts, admin keys or window layout.
CREATE TABLE IF NOT EXISTS user_sync (
  discord_id TEXT NOT NULL,
  ns TEXT NOT NULL,
  json TEXT NOT NULL,
  rev INTEGER NOT NULL DEFAULT 1,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (discord_id, ns)
) STRICT;

-- Pictures inside blog posts, short texts and chapters. Additive only.
-- Same rule as blog_covers (0028): the browser recompresses to JPEG, the Worker validates the container and size,
-- the bytes live in their own table so post and text queries never read them.
-- `key` is the SHA-256 of the JPEG (64 hex characters): the same bytes under one owner are stored once, and the key
-- is a safe immutable cache key. A picture is public only while its owner is public (post published, text live or
-- archived in a live or missing series); the key never grants access to a draft. Deleting the owner deletes its pictures.
CREATE TABLE IF NOT EXISTS content_images (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  key TEXT NOT NULL CHECK (length(key) = 64),
  post_id TEXT REFERENCES blog_posts(id) ON DELETE CASCADE,
  item_id INTEGER REFERENCES writing_items(id) ON DELETE CASCADE,
  alt TEXT NOT NULL DEFAULT '' CHECK (length(alt) <= 160),
  width INTEGER NOT NULL CHECK (width BETWEEN 1 AND 1600),
  height INTEGER NOT NULL CHECK (height BETWEEN 1 AND 2400),
  jpeg BLOB NOT NULL CHECK (typeof(jpeg) = 'blob' AND length(jpeg) BETWEEN 1 AND 393216),
  created_at INTEGER NOT NULL,
  CHECK ((post_id IS NULL) <> (item_id IS NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS content_images_post ON content_images (post_id, key) WHERE post_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS content_images_item ON content_images (item_id, key) WHERE item_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS content_images_key ON content_images (key);

-- Version history for blog posts, short texts and chapters. Additive only.
-- Every save that changes the title or text of a language first keeps the text it replaces (src/text-versions.js),
-- at most one snapshot per item and language every five minutes, and only the newest 30 per item and language.
-- `kind` is 'post' (item_id = blog_posts.id) or 'writing' (item_id = writing_items.id as text). There is no foreign
-- key because the owner is in one of two tables; deleting a post or a text deletes its versions in the same batch.
-- Versions are only ever read by an admin (GET /api/blog/admin/versions). A restore is an ordinary save.
CREATE TABLE IF NOT EXISTS text_versions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL CHECK (kind IN ('post', 'writing')),
  item_id TEXT NOT NULL,
  lang TEXT NOT NULL CHECK (lang IN ('de', 'en')),
  title TEXT NOT NULL DEFAULT '',
  body TEXT NOT NULL DEFAULT '',
  saved_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS text_versions_item ON text_versions (kind, item_id, lang, id);

-- Gallery (T-99, migration 0035): see migrations/0035_gallery.sql for the comments.
CREATE TABLE IF NOT EXISTS gallery_collections (
  slug TEXT PRIMARY KEY CHECK (slug GLOB '[a-z0-9]*' AND length(slug) BETWEEN 1 AND 40 AND slug NOT GLOB '*[^a-z0-9-]*'),
  title_de TEXT NOT NULL CHECK (length(title_de) BETWEEN 1 AND 80),
  title_en TEXT NOT NULL DEFAULT '' CHECK (length(title_en) <= 80),
  desc_de TEXT NOT NULL DEFAULT '' CHECK (length(desc_de) <= 400),
  desc_en TEXT NOT NULL DEFAULT '' CHECK (length(desc_en) <= 400),
  sort INTEGER NOT NULL DEFAULT 100,
  hidden INTEGER NOT NULL DEFAULT 0 CHECK (hidden IN (0, 1)),
  created_at INTEGER NOT NULL
);

-- Pictures of the gallery. Same model as content_images (0033): the key is the SHA-256 of the bytes, the bytes live in
-- their own table so list queries never read them, and a picture is public only while an artwork that uses it is public.
-- A table of its own because content_images needs a post or text as owner and only takes JPEG up to 384 KiB, while
-- pixel art needs lossless PNG and animated work GIF or WebP. The Worker strips EXIF/GPS and text chunks before storing.
-- 1,900,000 bytes stays under D1's 2 MB row limit.
CREATE TABLE IF NOT EXISTS gallery_images (
  key TEXT PRIMARY KEY CHECK (length(key) = 64),
  mime TEXT NOT NULL CHECK (mime IN ('image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/avif')),
  width INTEGER NOT NULL CHECK (width BETWEEN 1 AND 8192),
  height INTEGER NOT NULL CHECK (height BETWEEN 1 AND 8192),
  bytes BLOB NOT NULL CHECK (typeof(bytes) = 'blob' AND length(bytes) BETWEEN 1 AND 1900000),
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS gallery_artworks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  collection TEXT NOT NULL CHECK (length(collection) BETWEEN 1 AND 40),
  slug TEXT NOT NULL CHECK (length(slug) BETWEEN 1 AND 80 AND slug GLOB '[a-z0-9]*' AND slug NOT GLOB '*[^a-z0-9-]*'),
  title_de TEXT NOT NULL CHECK (length(title_de) BETWEEN 1 AND 120),
  title_en TEXT NOT NULL DEFAULT '' CHECK (length(title_en) <= 120),
  desc_de TEXT NOT NULL DEFAULT '' CHECK (length(desc_de) <= 2000),
  desc_en TEXT NOT NULL DEFAULT '' CHECK (length(desc_en) <= 2000),
  created_on TEXT CHECK (created_on IS NULL OR created_on GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]-[0-3][0-9]'),
  artist TEXT NOT NULL DEFAULT '' CHECK (length(artist) <= 80),
  provenance_de TEXT NOT NULL DEFAULT '' CHECK (length(provenance_de) <= 400),
  provenance_en TEXT NOT NULL DEFAULT '' CHECK (length(provenance_en) <= 400),
  tags TEXT NOT NULL DEFAULT '' CHECK (length(tags) <= 400),            -- comma separated, lowercase slugs
  links TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(links) AND length(links) <= 2000),   -- [{ href, de, en }]: related texts and projects
  kind TEXT NOT NULL DEFAULT 'illustration' CHECK (kind IN ('pixel', 'illustration', 'animated')),
  width INTEGER NOT NULL CHECK (width BETWEEN 1 AND 8192),
  height INTEGER NOT NULL CHECK (height BETWEEN 1 AND 8192),
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'scheduled', 'published', 'withdrawn')),
  publish_at INTEGER,
  sort INTEGER NOT NULL DEFAULT 100,
  featured INTEGER NOT NULL DEFAULT 0 CHECK (featured IN (0, 1)),
  wallpaper_ok INTEGER NOT NULL DEFAULT 0 CHECK (wallpaper_ok IN (0, 1)),
  download_ok INTEGER NOT NULL DEFAULT 0 CHECK (download_ok IN (0, 1)),
  thumb_key TEXT NOT NULL REFERENCES gallery_images(key),
  display_key TEXT NOT NULL REFERENCES gallery_images(key),
  original_key TEXT REFERENCES gallery_images(key),
  medium_key TEXT REFERENCES gallery_images(key),     -- the copy of at most 960 px phones load (srcset); NULL when the display copy is small
  fallback_key TEXT REFERENCES gallery_images(key),   -- a WebP copy for browsers without AVIF; NULL when no copy is AVIF
  encoding TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(encoding) AND length(encoding) <= 600),   -- formats, quality and SSIM per copy
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  deleted_at INTEGER,
  source_bytes INTEGER NOT NULL DEFAULT 0 CHECK (source_bytes >= 0),
  announce INTEGER NOT NULL DEFAULT 0 CHECK (announce IN (0, 1, 2)),
  CHECK (status <> 'scheduled' OR publish_at IS NOT NULL)
);
CREATE UNIQUE INDEX IF NOT EXISTS gallery_artworks_slug ON gallery_artworks (collection, slug);
CREATE INDEX IF NOT EXISTS gallery_artworks_public ON gallery_artworks (status, publish_at) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS gallery_artworks_thumb ON gallery_artworks (thumb_key);
CREATE INDEX IF NOT EXISTS gallery_artworks_display ON gallery_artworks (display_key);
CREATE INDEX IF NOT EXISTS gallery_artworks_original ON gallery_artworks (original_key);
CREATE INDEX IF NOT EXISTS gallery_artworks_medium ON gallery_artworks (medium_key);
CREATE INDEX IF NOT EXISTS gallery_artworks_fallback ON gallery_artworks (fallback_key);

-- Fünf word of the day + daily streak (migration 0036, src/five-daily.js)
CREATE TABLE IF NOT EXISTS five_daily (
  discord_id TEXT NOT NULL,
  day INTEGER NOT NULL,
  lang TEXT NOT NULL,
  guesses TEXT NOT NULL DEFAULT '',
  solved INTEGER NOT NULL DEFAULT 0,
  done INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (discord_id, day, lang)
);

CREATE TABLE IF NOT EXISTS five_streak (
  discord_id TEXT PRIMARY KEY,
  current INTEGER NOT NULL DEFAULT 0,
  best INTEGER NOT NULL DEFAULT 0,
  last_day INTEGER,
  lang TEXT,
  remind INTEGER NOT NULL DEFAULT 0,
  reminded_day INTEGER,
  stop TEXT,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS five_streak_remind ON five_streak (remind, last_day);
CREATE UNIQUE INDEX IF NOT EXISTS five_streak_stop ON five_streak (stop);

-- Public profile (/u/<handle>, src/public-profile.js, docs/public-profile.md). Additive only.
-- One row per account that opened the "Public" tab of Mein Profil and saved it. Private by default (`public` = 0):
-- /u/<handle> answers 404 until the owner switches it on. `json` holds what the owner chose to show (validated and
-- re-serialised by src/public-profile.js, at most 4 KB). `name` and `avatar` are a copy of the Discord display name
-- and picture at the last save or sign-in, so the page renders without a session; the picture is served through
-- /u/<handle>/avatar, so the Discord ID inside the CDN address never reaches a visitor. user_sync could not hold this:
-- it is keyed by account, and a page needs the lookup by handle (the UNIQUE index below).
-- Part of the data export, removed by the profile deletion.
CREATE TABLE IF NOT EXISTS public_profiles (
  discord_id TEXT PRIMARY KEY,
  handle TEXT NOT NULL UNIQUE CHECK (length(handle) BETWEEN 3 AND 24),
  public INTEGER NOT NULL DEFAULT 0 CHECK (public IN (0, 1)),
  name TEXT NOT NULL DEFAULT '' CHECK (length(name) <= 64),
  avatar TEXT CHECK (avatar IS NULL OR length(avatar) <= 200),
  json TEXT NOT NULL CHECK (length(json) <= 4096),
  updated_at INTEGER NOT NULL
) STRICT;
