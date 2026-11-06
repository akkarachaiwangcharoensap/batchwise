CREATE TABLE ingest_runs (
 id INTEGER PRIMARY KEY, started_at TEXT NOT NULL, finished_at TEXT NOT NULL, status TEXT NOT NULL,
 source_url TEXT NOT NULL, release_date TEXT, etag TEXT, last_modified TEXT, source_sha256 TEXT NOT NULL,
 pipeline_version TEXT NOT NULL, rows_read INTEGER NOT NULL, rows_inserted INTEGER NOT NULL,
 rows_updated INTEGER NOT NULL, rows_rejected INTEGER NOT NULL, error_message TEXT,
 latest_month TEXT NOT NULL, generation_id TEXT NOT NULL UNIQUE
);
CREATE TABLE products (
 product_id TEXT PRIMARY KEY, original_label TEXT NOT NULL, display_name TEXT NOT NULL,
 source_unit TEXT, unit_quantity REAL, canonical_unit TEXT, category TEXT NOT NULL,
 category_confidence TEXT, category_basis TEXT NOT NULL, normalized_tokens TEXT NOT NULL,
 member_notes TEXT NOT NULL DEFAULT ''
);
CREATE TABLE geographies (
 geography_id TEXT PRIMARY KEY, dguid TEXT NOT NULL, original_label TEXT NOT NULL,
 kind TEXT NOT NULL CHECK(kind IN ('country','province','city')), province_code TEXT NOT NULL
);
CREATE TABLE prices (
 product_id TEXT NOT NULL REFERENCES products(product_id), geography_id TEXT NOT NULL REFERENCES geographies(geography_id),
 ref_month TEXT NOT NULL, value REAL, canonical_price REAL, uom TEXT NOT NULL, uom_id TEXT NOT NULL,
 scalar_factor TEXT NOT NULL, scalar_id TEXT NOT NULL, status TEXT NOT NULL, symbol TEXT NOT NULL,
 terminated TEXT NOT NULL, decimals TEXT NOT NULL, vector TEXT NOT NULL, coordinate TEXT NOT NULL,
 comparable INTEGER NOT NULL CHECK(comparable IN (0,1)), reason TEXT NOT NULL,
 ingest_run_id INTEGER NOT NULL REFERENCES ingest_runs(id), PRIMARY KEY(product_id, geography_id, ref_month)
);
CREATE INDEX prices_geo_product_month ON prices(geography_id,product_id,ref_month DESC);
CREATE INDEX products_category ON products(category,canonical_unit);
CREATE VIEW latest_prices AS SELECT p.* FROM prices p WHERE ref_month=(SELECT MAX(ref_month) FROM prices x WHERE x.product_id=p.product_id AND x.geography_id=p.geography_id);
CREATE VIEW national_fallback AS SELECT p.* FROM latest_prices p JOIN geographies g USING(geography_id) WHERE g.kind='country';
