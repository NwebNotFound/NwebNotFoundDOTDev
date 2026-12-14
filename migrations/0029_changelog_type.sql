-- An optional release label, independent of the area. Existing entries stay
-- NULL and retain the title-based RSS identifiers used before this migration.
-- New unlabelled entries use the empty string and stable row-based IDs.
ALTER TABLE changelog ADD COLUMN change_type TEXT
  CHECK (change_type IS NULL OR change_type IN ('', 'new', 'improved', 'fixed'));
