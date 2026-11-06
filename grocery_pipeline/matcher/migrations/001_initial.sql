CREATE TABLE build_runs (
 id INTEGER PRIMARY KEY, started_at TEXT NOT NULL, finished_at TEXT NOT NULL, generation_id TEXT NOT NULL,
 flyer_signature TEXT NOT NULL, statscan_generation TEXT NOT NULL, matcher_version TEXT NOT NULL,
 config_hash TEXT NOT NULL, seed_hash TEXT NOT NULL, rows_read INTEGER NOT NULL,
 matched INTEGER NOT NULL, comparable INTEGER NOT NULL, coverage REAL NOT NULL, reused INTEGER NOT NULL
);
CREATE TABLE matches (
 item_key TEXT PRIMARY KEY, flyer_item_id INTEGER NOT NULL, source_item_id TEXT NOT NULL, input_hash TEXT NOT NULL,
 product_id TEXT, method TEXT NOT NULL, score REAL NOT NULL, confidence TEXT NOT NULL,
 tokens_json TEXT NOT NULL, explanation TEXT NOT NULL, matcher_version TEXT NOT NULL,
 first_matched_at TEXT NOT NULL, last_matched_at TEXT NOT NULL, expires_at TEXT,
 build_run_id INTEGER NOT NULL REFERENCES build_runs(id)
);
CREATE TABLE comparisons (
 item_key TEXT NOT NULL REFERENCES matches(item_key) ON DELETE CASCADE, flyer_item_id INTEGER NOT NULL,
 scope_code TEXT NOT NULL, content_hash TEXT, category TEXT NOT NULL, storage TEXT NOT NULL,
 calc_unit TEXT, calc_unit_price REAL, effective_from TEXT, effective_to TEXT,
 status TEXT NOT NULL CHECK(status IN ('below_benchmark','near_benchmark','above_benchmark','not_comparable','no_benchmark')),
 confidence TEXT NOT NULL, percent_difference REAL, safe_savings INTEGER NOT NULL, payload TEXT NOT NULL,
 PRIMARY KEY(item_key,scope_code)
);
CREATE UNIQUE INDEX comparisons_item_scope ON comparisons(flyer_item_id,scope_code);
CREATE INDEX comparisons_filter ON comparisons(scope_code,status,confidence,percent_difference);
CREATE TABLE curated_overrides(seed_id INTEGER PRIMARY KEY, payload TEXT NOT NULL, seed_hash TEXT NOT NULL);
