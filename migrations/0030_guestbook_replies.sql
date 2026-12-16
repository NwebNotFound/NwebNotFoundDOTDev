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
