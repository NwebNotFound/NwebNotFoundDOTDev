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
