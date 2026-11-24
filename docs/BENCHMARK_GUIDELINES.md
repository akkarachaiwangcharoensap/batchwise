# Agent Instructions: Statistics Canada Benchmark Pipeline + Flyer Price Comparison

> Original implementation brief. Retained as supplied; proposals here are not current behavior. In particular, StatCan averages include promotions and saved data now uses a server database. See [current guides](README.md) and [verified decisions](PLAN.md).

**Audience:** an LLM coding agent working inside the existing project (Python ingest + `flyer-web` Next.js app).
**Goal:** add a Statistics Canada (StatCan) grocery price dataset as a benchmark, and compare every flyer item against the StatCan average price, with a clean architecture, a refetch mechanism, and improved UI/UX.
**Format of this document:** instructions and decisions only. Do not treat anything here as code to paste; write the implementation yourself after investigating the repository.

---

## 0. Working agreement

1. **Investigate first, then plan, then implement.** Do not write code until Phases 1 and 2 are complete and the plan has been written to a file in the repo (`docs/PLAN.md`).
2. **Work in small, verifiable phases.** At the end of each phase, run the checks listed for it, summarize what changed, and note any deviations from this document with reasons.
3. **Never break the existing flyer experience.** Everything described in the existing README (filters, URL state, remembered preferences, item page, API contract, labelling of stated vs. derived values) must keep working. Extend the `/api/items` response additively; do not rename or remove existing fields or parameters.
4. **Honesty in labelling is a project principle.** The README distinguishes "what the flyer says" from "what the ingest script worked out" (dashed outlines, "(calculated)", "(assumed)"). Every new derived value (matched benchmark, converted unit price, % difference) must follow that convention and expose its basis and confidence.
5. **Ask before destructive actions** (deleting `flyers.db`, changing its schema in a non-additive way, force-rewriting history). Prefer additive changes and migrations.
6. **If something in this document conflicts with what you find in the repo, trust the repo, then record the discrepancy** in `docs/PLAN.md` and proceed with the most conservative interpretation.

---

## 1. Phase 1: Investigate (read-only)

Produce a short written findings section (put it at the top of `docs/PLAN.md`). Cover each item below.

### 1.1 Existing project
- Read `flyer_ingest.py` end to end. Document: how flyer data is fetched (source, parameters such as postal code), the tables and columns in `flyers.db`, how categories, storage/freshness, unit prices and confidence labels are derived, how re-runs behave (upsert vs. rebuild), and how often it runs.
- Open `flyers.db` (read-only) and inspect the real schema, indexes, row counts, null rates and sample rows. Pay special attention to: item primary keys and whether they are **stable across weekly ingests**, how merchants/postal codes are stored, validity dates, price fields (stated price, multi-buy deals, "per lb"/"per kg" text), and the derived unit-price fields (`per_100g`, `per_100ml`, `per_each`).
- Read the Next.js app: `lib/db.ts`, `lib/query.ts`, `lib/categories.ts`, `lib/prefs.ts`, `lib/cache.ts`, `app/api/items/route.ts`, `app/item/[id]/page.tsx`, and the components. Document how filters become SQL, how facets are computed, how URL state, `localStorage` and `sessionStorage` interact, and how the cache keys are built (a new field or filter must not silently serve stale cached results).
- Run the app and the existing test suite (if any). Record the baseline: what passes, what's missing.

### 1.2 Reference project
Study `https://github.com/akkarachaiwangcharoensap/statscan-grocery-app`, especially `process_statscan_to_json.py`, `src/utils`, `src/hooks`, `public/grocery-data.json` and `data/`. Extract the *ideas*, not the architecture:
- Its processing steps: product-name cleaning, unit extraction from product names, category inference by keyword, normalization of prices to per-unit, and location parsing (city vs. province).
- Its unit-conversion rules and how it compares a user's local price to the average.
- Its weaknesses to avoid: processed output is a flat JSON file (no history, no provenance, no queryability), the README is thin on data semantics, and category inference is keyword-only with no confidence.

### 1.3 The StatCan source
- The relevant dataset is the StatCan table "Monthly average retail prices for selected products" (table ID **18-10-0245-01**, product ID `18100245`). **Verify this on the StatCan site before relying on it**: confirm the current table ID, whether it was superseded or revised, the available download formats, and the update cadence.
- Determine the supported download methods (full-table CSV zip and/or the Web Data Service) and pick the one that is stable and needs no API key. Check how to detect a new release cheaply (release date/metadata, HTTP `ETag`/`Last-Modified`, or a "last updated" field) so a refetch can be a no-op when nothing changed.
- Download a sample and profile it: columns (reference period, geography, product, UOM, value, status/symbol/terms flags), the number of products, geographies (provinces vs. cities), date range, how missing values and quality flags are encoded, and how units appear (product names often embed "per kilogram", "per 100 grams", "per litre", "dozen", "each").
- Record the **licence** (Statistics Canada Open Licence) and the attribution text that must appear in the UI.

### 1.4 Deliverable of Phase 1
A findings summary plus a list of open questions you resolved by assumption (state each assumption).

---

## 2. Phase 2: System design (decisions to implement)

### 2.1 Database topology: decision and rationale

**Decision: one SQLite file per source dataset, plus one small derived file for cross-dataset results. Do not merge the datasets into one database.**

| File | Owner / writer | Contents | Lifecycle |
|---|---|---|---|
| `flyers.db` | `flyer_ingest.py` (existing) | Flyer items, merchants, images, derived labels | Rewritten weekly; app is read-only |
| `statscan.db` | new StatCan pipeline | Products, geographies, monthly prices, ingest runs/provenance | Updated when StatCan publishes (monthly) |
| `benchmark.db` | new matcher job | Matches between flyer items and StatCan products, comparison results, curated overrides | Rebuilt after either source changes |

Rationale to record in `docs/PLAN.md`:
- **Different writers and cadences.** Each pipeline owns its file, so a failed or slow StatCan refresh can never lock, corrupt or roll back flyer data (SQLite allows one writer per file).
- **Independent rebuild, backup and replacement.** Each file can be rebuilt from scratch or swapped atomically without touching the others. `statscan.db` is small and could even be committed or shipped as a seed.
- **Clean ownership of derived data.** Matches depend on *both* sources and on a matcher version; they are neither flyer data nor StatCan data. Keeping them separate means a matcher improvement is a re-run, not a migration of a source database.
- **Cross-database queries remain easy.** The web app opens connections read-only and uses SQLite's `ATTACH DATABASE` when a query needs to join across files. Evaluate and document the trade-off (join performance, attach limits, WAL behavior), and pick one of: (a) attach at query time, or (b) have the matcher write denormalized comparison rows into `benchmark.db` so the hot path (`/api/items`) reads one extra file by primary key. **Prefer (b) for list views** because it keeps list queries fast and simple, and use attach only for item-detail extras such as price history.
- **Key stability is the critical risk.** If flyer item IDs are regenerated on each weekly ingest, matches keyed by item ID will dangle. Based on your Phase 1 findings, choose a stable key (source item ID plus flyer validity window, or a content hash) and define the lifecycle of matches whose flyer item has expired (retain for history for a bounded period, then prune).
- Alternative considered and rejected: a single combined database. It couples refresh cadences, makes both ingest scripts share a write lock, and blurs ownership. State that the topology can be collapsed later if requirements change, because the access layer (below) hides file boundaries.

### 2.2 `statscan.db` schema (design, then implement as migrations)
Design these concepts (exact column names are yours to choose, but follow the repo's existing naming style):
- **Provenance/ingest runs**: run ID, started/finished timestamps, source URL, source release date, source checksum or ETag, rows read/inserted/updated/rejected, status, error message, pipeline version.
- **Raw layer (optional but recommended)**: keep the downloaded CSV on disk under a `data/raw/` folder (git-ignored) named by release date/checksum, so reprocessing never requires re-downloading.
- **Products**: stable product ID from StatCan, the original product label, a cleaned display name, the extracted base unit (kg, 100 g, L, 100 mL, each, dozen) and unit multiplier, an inferred category with confidence and the basis for it, and search-friendly normalized tokens.
- **Geographies**: StatCan geography label, a type (country, province, city), and the province code it rolls up to.
- **Prices**: product × geography × reference month → value, with StatCan quality flags preserved, plus a normalized comparable price in the same canonical units the flyer app uses (per 100 g, per 100 mL, per each). Keep the full monthly history (needed for trends), not just the latest value.
- **Convenience view or table**: "latest price per product per geography" and "national fallback", so the app never recomputes this per request.
- Add the indexes the lookups need (product + geography + month; normalized name tokens or an FTS table for search). Use SQLite's FTS5 if the build supports it; otherwise document the fallback.
- Enforce integrity: primary keys, foreign keys, `NOT NULL` where meaningful, unique constraints that make re-ingest idempotent, and a schema-version record with forward-only migrations.

### 2.3 `benchmark.db` schema (design)
- **Matches**: flyer item key → StatCan product ID, with match method (exact alias, token match, curated override), score, confidence band, the matched tokens, matcher version, and timestamps.
- **Comparison snapshot**: for each matched item, the flyer's normalized unit price, the benchmark price actually used, which geography was used (province or national fallback) and the reference month, the absolute and percentage difference, and a comparison status (see 3.4).
- **Curated overrides/aliases**: human-maintained mappings (force-match, force-no-match, alias) that always win over automatic matching. The *source of truth* for these is a version-controlled seed file in the repo (CSV or YAML), loaded into the DB on build. Never lose overrides when the DB is rebuilt.
- Provenance: which `flyers.db` ingest and which `statscan.db` run each snapshot was built from, so the UI can say "compared against StatCan data for <month>".

### 2.4 Code organization (Python side)
Reorganize the ingest code into a small package rather than adding another monolithic script. Target structure (adapt names to the repo):
- A shared **`common`** module for: configuration and paths, SQLite connection helpers (WAL mode, foreign keys on, busy timeout), logging, HTTP client with timeouts/retries/backoff and a descriptive User-Agent, and the unit-parsing/normalization logic **shared by both pipelines** (flyer and StatCan must convert units identically, or comparisons will be wrong). If unit logic already lives in `flyer_ingest.py`, extract it and keep flyer behavior identical (prove with before/after output comparison).
- A **`statscan`** pipeline with distinct stages: *fetch → validate → parse → normalize → load*, each independently testable and re-runnable.
- A **`matcher`** stage: *normalize → candidate generation → scoring → decision → persist*.
- A single **CLI entry point** with subcommands (e.g. fetch/refresh StatCan, rebuild matches, run both, show status). Existing `flyer_ingest.py` invocation must keep working (leave a thin compatibility wrapper if you move it).
- Pipeline principles: **idempotent** (safe to re-run), **atomic** (build into a temporary file or transaction, validate, then swap/commit), **observable** (structured logs and a run record), **fail safe** (a failed run leaves the previous good data in place), and **configurable** via environment variables with documented defaults.

### 2.5 Web app organization (Next.js side)
- Keep one **data-access layer** in `lib/` that owns all database connections (flyers, statscan, benchmark) as read-only, handles reconnect when a file is atomically replaced (detect by file change, not only at startup), and exposes typed query functions. Components and routes must not talk to SQLite directly.
- Add typed response shapes shared between API routes and components. Validate and clamp all query parameters (extend the existing pattern; use parameterized SQL only).
- Dataset management lives in a clearly separated module (status, refresh, history) behind its own API routes (see Phase 5).

### 2.6 Deliverable of Phase 2
`docs/PLAN.md` containing: findings (Phase 1), the topology decision and rationale above (adjusted to what you found), the table/column design, module layout, the matching approach, the refresh design, the UI change list, the test plan, and an ordered task list with acceptance criteria. **Stop and present this plan before implementing**, unless instructed to proceed automatically.

---

## 3. Phase 3: Build the StatCan pipeline

### 3.1 Fetch
- Download the full table from the source verified in Phase 1. Use a conditional request (ETag / Last-Modified / release metadata) and exit early with a "no new data" result when unchanged (unless a force flag is given).
- Download to a temporary path, verify size and checksum, check that the zip/CSV is well-formed, then move it into `data/raw/`. Never parse a partially downloaded file.

### 3.2 Validate
- Fail the run (without touching the live DB) if: expected columns are missing or renamed, row count drops sharply compared with the last run (set and document a threshold), the latest reference month regressed, or the share of unparseable values exceeds a threshold. Log each rejection reason.

### 3.3 Parse and normalize
Reuse the *ideas* from the reference repository's processing script, but improve them:
- Clean product names (strip units and boilerplate into structured fields rather than discarding them).
- Extract the unit basis from each product label and convert to the canonical comparable units used by the flyer app (per 100 g, per 100 mL, per each). Document each conversion rule (kg ↔ g, L ↔ mL, dozen → each, etc.). Where a product's unit is ambiguous, mark it non-comparable rather than guessing.
- Parse geography into country/province/city and map cities to their province.
- Preserve StatCan status/quality flags and expose them downstream (an estimate flagged as unreliable must not be treated as authoritative).
- Infer a category using the **same category vocabulary as the flyer app** (`lib/categories.ts`) so the two datasets can be gated against each other. Store the confidence and basis, consistent with how the flyer ingest labels its guesses.

### 3.4 Load
- Load inside a transaction into a new temporary database file, run integrity checks and row-count sanity checks, record the run in the provenance table, then atomically replace the live `statscan.db` (keep the previous file as a rollback copy for at least one generation).
- Keep the full price history, deduplicate on the natural key (product, geography, reference month) so reruns are idempotent.

### 3.5 Acceptance criteria
- A fresh clone can build `statscan.db` from nothing with one command.
- Running it twice in a row produces identical data and the second run reports "no changes".
- A deliberately corrupted download leaves the previous DB intact and reports a clear error.
- Unit tests cover unit parsing, geography mapping, validation thresholds and idempotency, using small fixture files committed to the repo (never depend on the network in tests).

---

## 4. Phase 4: Matching and price lookup

The core value: for each flyer item, find the corresponding StatCan product (if any) and compare unit prices fairly.

### 4.1 Be realistic about coverage
StatCan covers only a limited list of staple products (on the order of dozens, not thousands). **Most flyer items will have no valid benchmark, and that is the correct outcome.** A wrong match is worse than no match. Optimize for precision; report coverage as a metric, but do not inflate it.

### 4.2 Matching approach (layered, deterministic, explainable)
1. **Gate by category and food flag.** Only consider flyer items in food categories that exist in StatCan. Use the existing category/confidence fields; treat low-confidence categories with extra caution.
2. **Normalize both sides** the same way: lowercase, strip brand names and marketing words, remove packaging/size tokens, singularize, and apply a maintained synonym/alias list (e.g. cut/part names for meat, produce varieties, "2%" milk variants).
3. **Generate candidates** from `statscan.db` using the product tokens/FTS index.
4. **Score candidates** on weighted evidence: key-noun agreement, qualifier agreement (e.g. fat percentage, cut, type), category agreement, and unit compatibility. **Hard rules** override scores: incompatible unit dimensions (mass vs. volume vs. count) or a conflicting qualifier (e.g. the wrong cut or fat level) disqualify a candidate.
5. **Decide** with explicit thresholds and a margin over the runner-up. Below threshold: no match. Between thresholds: a low-confidence match that is visibly labelled and excluded from default "savings" views.
6. **Apply curated overrides** last, so they always win.
7. Record the matched tokens, score, method and matcher version for every decision, so the item page can explain "why this benchmark".

### 4.3 Unit-aware comparison
- Compare only after converting both prices to the same canonical unit basis. If the flyer item has no derived unit price, or the units are incompatible with the benchmark, the status is "not comparable" and the reason is shown.
- Multi-buy deals, "from" prices, ranges, member-only prices and loss-leader limits must be handled according to what the flyer ingest already captures. Document how each is treated. When the stated price is conditional, flag the comparison as conditional rather than hiding it.
- **Geography selection:** use the province implied by the user's/flyer's postal code (map by the first letter of the Canadian postal code; verify the mapping against official Canada Post FSA rules), falling back to the national figure, and tell the user which one was used. If both are missing, no comparison.
- **Reference month:** use the latest available month, show it, and flag when it is older than a threshold relative to the flyer's date.

### 4.4 Comparison statuses and semantics
Define a small, fixed vocabulary: below benchmark, near benchmark, above benchmark, not comparable, no benchmark. Pick and document a tolerance band for "near" (e.g. a few percent, configurable). State plainly in the UI and docs that the StatCan figure is an average regular retail price across retailers, while flyer prices are promotional; so "below average" is expected to be common and does not by itself mean the item is an exceptional deal. Do not use language that overclaims ("best price", "guaranteed savings").

### 4.5 Run mode
- The matcher is a separate job: runnable after any flyer ingest or StatCan refresh, incremental where possible (only re-match items that are new or whose inputs changed, or when the matcher version changes), and safe to re-run.
- Wire it so the flyer ingest and the StatCan refresh can each trigger it, but do not make flyer ingest *depend* on StatCan being available.

### 4.6 Acceptance criteria
- A **golden test set** of at least 50 hand-labelled flyer items (clear matches, near-misses, and items that must not match) committed as fixtures, with a test asserting precision and no regressions. Track coverage and precision as numbers in the run log.
- Unit tests for every conversion and for the hard disqualification rules.
- A written explanation of "why matched" is available for every match in the data.

---

## 5. Phase 5: Refetch / dataset management

### 5.1 Behavior
- Provide a **"Refresh StatCan data"** action and a **"Re-run matching"** action, and (if the flyer ingest can be safely triggered from the app given its CLI and parameters) a **"Refresh flyers"** action. Treat the three as entries in a small dataset registry (name, source, last successful run, status, next-suggested update) so adding a dataset later is declarative.
- Refresh runs the Python pipeline as a **background job**, not inside the request. The route returns immediately with a job identifier; the UI polls (or streams) job status and shows progress stages (checking for updates → downloading → validating → loading → matching → done/failed) and a human-readable result ("Already up to date", "Loaded March 2026 data: 1,234 new rows", or the error).
- **Single-flight:** only one refresh per dataset at a time (use a lock that survives crashes, e.g. a lockfile with a stale-lock timeout). A second request while one is running attaches to the existing job.
- **Force option:** "Re-download even if unchanged".
- On success the app must see the new data without a restart (reconnect on file change; see 2.5) and must **invalidate client caches** (the `sessionStorage` result cache keyed in `lib/cache.ts`) so no stale benchmark values appear.
- Surface the last-updated date and source release month for each dataset in the UI at all times (footer or a data-status panel).

### 5.2 Safety
- The refresh endpoints change server state: restrict them. Default to enabled only when the app runs on localhost, or require a token from an environment variable; document both. Add basic rate limiting and never accept URLs or file paths from the client.
- Document clearly that the refresh feature requires a persistent-disk Node host (consistent with the README's Deploying section), and that it is disabled or hidden on environments where the pipeline can't run (detect and show a clear message instead of failing).
- Also provide an equivalent **CLI command** and a documented **scheduling** recipe (cron/systemd/launchd or a container scheduler) so refreshes can run without the UI. StatCan updates roughly monthly, so a weekly check is sufficient; flyers follow the existing weekly job.

### 5.3 Acceptance criteria
- Clicking Refresh with no upstream change completes quickly and reports "already up to date".
- A simulated failure shows an actionable error and leaves the old data live.
- Two simultaneous clicks start one job.
- The status panel shows accurate timestamps and row counts from the provenance table.

---

## 6. Phase 6: API changes

Extend, do not break, the existing contract.

- `GET /api/items`: add per-item benchmark fields (match status, benchmark product name, benchmark price in the comparable unit, geography used, reference month, absolute and percent difference, confidence) and facets for comparison status. Add filter parameters (e.g. only items with a benchmark, only below/above benchmark, minimum confidence) and a sort option by percent difference/savings. Include a `meta` entry describing data freshness for each dataset.
- Item detail data (server side for the item page): the match explanation, the benchmark's recent monthly history for the chosen geography, and other geographies for the same product.
- New routes for dataset status, refresh trigger, and job status (Phase 5), with consistent error shapes and correct HTTP status codes.
- Update the README's API section to match. Keep parameter validation and the `limit` cap behavior.

---

## 7. Phase 7: UI/UX improvements

Use the existing visual language; improve where it clearly helps. Verify every change at phone width (bottom-sheet filters already exist) and in desktop layout. Meet accessibility basics: keyboard operability, visible focus, sufficient contrast, labels for icon-only controls, and **never rely on color alone** to communicate above/below benchmark (pair color with an icon and text).

### 7.1 Product grid
- Add a compact **benchmark badge** to tiles that have a comparison (e.g. "12% below StatCan avg"), visually distinct from flyer-stated facts and following the dashed-outline convention for low-confidence matches. Tiles with no benchmark show nothing extra (avoid clutter), but the item page explains why.
- Show the normalized unit price on the tile when available, so tiles are comparable at a glance.

### 7.2 Filters, sort and search
- Add a "Compared to StatCan" filter group: has benchmark, below / near / above, and a "high-confidence matches only" switch (default on for savings views). Include counts that follow other filters, like existing facets.
- Add sort by "Biggest savings vs. average". Keep the existing rule that only items priced in the same unit are compared when sorting by unit price.
- Persist the new filters through the existing mechanisms (URL first, `localStorage` for filters/sort, nothing sensitive in `sessionStorage` beyond what exists). Include the new fields in the cache key and the Reset/Clear-all behavior. Provide a defined default and a safe migration for previously saved preferences that lack the new keys.

### 7.3 Item page
- Add a **"Compared to Statistics Canada"** section: the benchmark product and why it matched (tokens, score, method, confidence), the flyer's unit price vs. the benchmark in the same unit, the percent difference, the geography and reference month used, and a small **price-history chart** of the benchmark (server-rendered or lightweight client chart; avoid heavy dependencies; handle missing months gracefully).
- Explain the caveat (average regular price vs. promotional price) in one short, plain sentence, and link to the StatCan source and licence attribution.
- If there is no match or it isn't comparable, say so and say why in plain language.
- Add a way for a user to **flag a wrong match** only if you can store it safely (e.g. appends to a local review file that feeds the curated overrides). If this adds too much scope, leave it as a documented follow-up.

### 7.4 Data status and refresh
- A discreet **"Data" panel** (header menu or footer link) showing each dataset's last update, source release month, row counts, and the Refresh controls from Phase 5 with clear progress, success and error states. Disable controls while a job runs and explain why.
- Required attribution to Statistics Canada appears here and on the item page.

### 7.5 General polish (only where it clearly improves things)
- Loading skeletons and stable layout while data loads; useful empty states ("No items match these filters" with a one-click reset); consistent error messages with a retry.
- Don't regress performance: keep list queries paginated, avoid N+1 lookups (the benchmark data must arrive in the same query/response as the items), and measure the list endpoint before and after.
- Preserve scroll restoration and "how many items loaded" behavior on back-navigation.

---

## 8. Cross-cutting engineering standards

- **Testing:** Python unit tests (pytest) for parsing, units, validation, matching, and idempotency using committed fixtures; TypeScript tests for query building, comparison logic and the preference/migration code; at least one end-to-end test of the browse → filter by benchmark → open item flow (Playwright) if feasible. Add the commands to the README. All tests run offline.
- **Quality gates:** formatters/linters/type checks run clean for both languages; strict typing on new TypeScript; type hints on new Python.
- **Security:** parameterized SQL only; read-only connections in the web app; validated and clamped inputs; no secrets in the repo; refresh endpoints protected as in 5.2; sanitize anything from external data before rendering.
- **Performance:** use WAL mode where appropriate, add and verify indexes with `EXPLAIN QUERY PLAN` on the hot queries, and set a sensible target (e.g. list endpoint remains responsive on the full flyer dataset). Record before/after numbers in `docs/PLAN.md`.
- **Observability:** structured logs per pipeline run and per stage with counts; a readable `status` CLI command.
- **Configuration:** all paths, URLs, thresholds and tokens come from environment variables with documented defaults; update `.env.local.example` and add an example for the Python side.
- **Git hygiene:** git-ignore raw downloads and generated `.db` files (but keep curated override seed files and test fixtures tracked); commit in logical steps with clear messages.
- **Legal:** include Statistics Canada Open Licence attribution wherever the data is shown and in the README; note that flyer images remain third-party content loaded from the source's servers.

---

## 9. Documentation to deliver

Update or create, keeping the existing README tone:
1. **README**: new setup steps (Python deps, building `statscan.db`, first match run), the new UI features, the refresh feature and its safety/deployment limits, the extended API, and scheduling recipes.
2. **`docs/ARCHITECTURE.md`**: the topology decision and rationale, data flow diagram in text/Mermaid, schemas at the concept level, the matching algorithm, key stability rules, and how to add another dataset.
3. **`docs/MATCHING.md`**: how matching works, how to read confidence, how to add aliases/overrides, how to extend the golden test set.
4. **`docs/PLAN.md`**: kept up to date as the working log of decisions and deviations.

---

## 10. Suggested order of work and checkpoints

1. **Investigate and plan** (Phases 1-2) → present `docs/PLAN.md`.
2. **Refactor shared Python code** (units, DB helpers, config) with zero change in flyer output → verify with a before/after diff of `flyers.db` on a fixture.
3. **StatCan pipeline** (Phase 3) → `statscan.db` builds, tests pass.
4. **Matcher and `benchmark.db`** (Phase 4) → golden-set precision report.
5. **Data-access layer and API** (Phase 6) → existing UI still works, new fields present.
6. **Refresh/job system** (Phase 5) → single-flight, atomic swap, cache invalidation verified.
7. **UI/UX** (Phase 7) → accessibility and mobile checks.
8. **Docs, tests, final verification.**

### Definition of done
- Fresh clone + documented commands produce all three databases and a working app.
- Flyer behavior and API are backward compatible; existing features and saved preferences still work.
- Every benchmark shown in the UI states its basis, geography, reference month and confidence, and carries the StatCan attribution.
- Refresh works from both UI and CLI, is safe under failure and concurrency, and is protected from unauthorized use.
- Tests, linting and type checks pass offline.
- Final report lists: what changed, metrics (match coverage, golden-set precision, endpoint timings), known limitations, and recommended follow-ups.
