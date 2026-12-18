-- Gallery (T-99): artwork, extra collections and their pictures. Additive only: three new tables, nothing else changes.
-- The built-in collections (Cyberpunk, Card Bound, NwebOS, Landscapes, Personal, Wallpapers and the hidden placeholders)
-- and the built-in public artwork from repo files live in code (src/gallery.js), not here. These tables hold what Nils
-- adds later through the Verwaltung.
--
-- Visibility (src/gallery.js PUBLIC_SQL): an artwork reaches public pages only when its status is 'published' or
-- 'scheduled', and publish_at (if set, a 'scheduled' row needs it) is in the past. 'draft' and 'withdrawn' never do.
-- deleted_at marks a deleted row that can still be recovered; deleted rows are never public either.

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
  original_key TEXT REFERENCES gallery_images(key),   -- unused by the Verwaltung: originals stay on Nils' PC / Google Drive (free tier)
  medium_key TEXT REFERENCES gallery_images(key),     -- the copy of at most 960 px phones load (srcset); NULL when the display copy is small
  fallback_key TEXT REFERENCES gallery_images(key),   -- a WebP copy for browsers without AVIF; NULL when no copy is AVIF
  encoding TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(encoding) AND length(encoding) <= 600),   -- formats, quality and SSIM per copy
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  deleted_at INTEGER,
  source_bytes INTEGER NOT NULL DEFAULT 0 CHECK (source_bytes >= 0),   -- size of the file Nils picked, before compression (admin only)
  announce INTEGER NOT NULL DEFAULT 0 CHECK (announce IN (0, 1, 2)),   -- Chirp note: 0 none, 1 when it goes public, 2 written
  CHECK (status <> 'scheduled' OR publish_at IS NOT NULL)
);
CREATE UNIQUE INDEX IF NOT EXISTS gallery_artworks_slug ON gallery_artworks (collection, slug);
CREATE INDEX IF NOT EXISTS gallery_artworks_public ON gallery_artworks (status, publish_at) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS gallery_artworks_thumb ON gallery_artworks (thumb_key);
CREATE INDEX IF NOT EXISTS gallery_artworks_display ON gallery_artworks (display_key);
CREATE INDEX IF NOT EXISTS gallery_artworks_original ON gallery_artworks (original_key);
CREATE INDEX IF NOT EXISTS gallery_artworks_medium ON gallery_artworks (medium_key);
CREATE INDEX IF NOT EXISTS gallery_artworks_fallback ON gallery_artworks (fallback_key);
