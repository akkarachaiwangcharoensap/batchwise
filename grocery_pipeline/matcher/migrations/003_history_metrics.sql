CREATE TABLE archived_matches(item_key TEXT PRIMARY KEY, missing_since TEXT NOT NULL, expires_at TEXT, match_json TEXT NOT NULL, comparisons_json TEXT NOT NULL);
ALTER TABLE build_runs ADD COLUMN current_items INTEGER NOT NULL DEFAULT 0;
ALTER TABLE build_runs ADD COLUMN current_matched INTEGER NOT NULL DEFAULT 0;
ALTER TABLE build_runs ADD COLUMN current_comparable INTEGER NOT NULL DEFAULT 0;
ALTER TABLE build_runs ADD COLUMN eligible_items INTEGER NOT NULL DEFAULT 0;
ALTER TABLE build_runs ADD COLUMN eligible_matched INTEGER NOT NULL DEFAULT 0;
ALTER TABLE build_runs ADD COLUMN golden_precision REAL;
ALTER TABLE build_runs ADD COLUMN golden_size INTEGER;
