-- Existing project cards are public. Keep them published when adding independent draft visibility.
ALTER TABLE projects ADD COLUMN published INTEGER NOT NULL DEFAULT 1 CHECK (published IN (0, 1));
