# Backend pipeline, retrieval and weekly history

Investigated 2026-11-09. This document describes the current implementation first;
section “Weekly history proposal” is a design checkpoint, **not implemented schema**.
Current setup and operating instructions are in [SETUP.md](SETUP.md) and
[OPERATIONS.md](OPERATIONS.md). Later implementation details supersede this
dated investigation where noted in [PLAN.md](PLAN.md).
See [architecture](ARCHITECTURE.md) for benchmark publication and generation checks.

## Current storage and ownership

| Location | Writer | Contents and lifetime |
| --- | --- | --- |
| `flyers.db` | `flyer_ingest.py` | Latest known flyer/item facts, raw JSON, derived labels, validity windows, locations and fetch-run audit. Old flyers remain by default. |
| `statscan.db` | `grocery_pipeline.statscan` | Products, geographies, monthly observations, source flags and successful ingest provenance. Full source monthly history is retained. |
| `benchmark.db` | `grocery_pipeline.matcher` | Rebuildable matches, comparisons, source identities, seed snapshots and build provenance. Archived matches have bounded retention; this is not flyer price history. |
| `data/raw`, `data/state` (configurable) | Pipeline worker / CLI | Downloaded archives, conditional-request state, locks, job JSON, logs and failed-attempt audit. Jobs/logs are retained for seven days. |
| `data/user.db` (`USER_DB`) | Personal-data API | Cookie-isolated profiles, cart/legacy lists and watches under `flyer:shopping-plan:v1`, preferences and custom libraries; a separate shared namespace holds listing reference choices. WAL transactions and record revisions protect writes. |
| Browser `localStorage` | Legacy import only | Old durable values are imported once without replacing server values, then left untouched as a backup. No new durable writes. |
| Browser `sessionStorage` and memory | Browsing UI | Search, bounded result cache, loaded counts, navigation context and scroll restoration. These are disposable caches, not history. |

Node opens the three SQLite databases read-only through `lib/db.ts` and enables
`query_only`. It detects file identity changes and reopens attachments together.
The flyer connection uses WAL and commits per flyer: a refresh can expose newly
committed flyers before the entire run finishes. Do not describe flyer refresh as
a whole-dataset atomic swap. StatCan and matcher builds use staged databases,
validation and atomic file publication with one previous generation retained.

`FLYER_DB` must point to the same database for Python and Node. Python defaults to
`./flyers.db`; Node uses the same fresh-project default and retains an existing
`../flyers.db` if the root file is absent. Python does not load `.env.local`.
`STATSCAN_DB` and `BENCHMARK_DB` default beside the configured flyer database.
Never copy just a live WAL database file for backup; use SQLite's online backup
API for a consistent snapshot, then validate the backup.

Read-only measurement of the configured flyer database on 2026-11-09: schema
version 1; 9 fetch runs, 1 location, 32 merchants, 65 flyers, 65 flyer/location
links, 12,900 items. Latest run #9: `ok`, 35 flyers fetched, 7,089 item writes,
0 removals, 0 errors. These are observations, not ongoing acceptance targets.

## Flyer ingestion

The original invocation remains supported, for example:

```bash
# Use your configured database and location, not these example values blindly.
FLYER_DB=/absolute/path/to/flyers.db .venv/bin/python flyer_ingest.py --location K1N7K8:ottawa-on
```

1. Acquire the database-specific writer lock; create a `fetch_runs` record.
2. Fetch Flipp flyer listings for each configured postal code. Apply configured
   store/department filters and skip expired/future flyers unless requested.
3. Fetch each unique source flyer's items once per run; link it to each location
   where it was observed. HTTP requests have retries and timeouts.
4. Normalize source fields, keep `raw_json`, infer category/storage with evidence,
   and calculate legacy unit prices. A calculated value is not a source fact.
5. In one flyer transaction, upsert its merchant, flyer, location links and items.
   The item natural key is `(flyer_id, source_item_id)`. Remove stored items that
   are absent from a successful nonempty response. An unexpectedly empty response
   for a populated flyer retains its items and records an error.
6. Optionally prune flyers expired longer than `--keep-days`; default `0` keeps
   them. Pruning cascades to items. Finish run counters/status; exit codes are
   `0` success, `1` partial, `2` failed, `3` overlapping run.
7. Attempt matching when configured and StatCan is available. Flyer ingestion
   must remain useful even if StatCan or matching fails.

Upserts keep numeric item IDs stable during ordinary updates. They do not provide
stable product identity across weekly flyers, rebuilds or delete/reinsert cycles.
Missing upstream IDs use a content-derived fallback, which can change after edits.
`first_seen_at`, `last_seen_at`, `updated_at`, run IDs and content hashes provide
provenance, but old values of price/name/size are overwritten. `raw_json` is also
the latest payload, not an append-only event log. A flyer no longer returned in
listings is not the same as an item explicitly removed from a fetched flyer;
existing retained rows can remain date-current until their validity ends.

## Refresh workers and monthly reference data

Flyers & analysis calls `POST /api/datasets/{flyers|statscan|matcher}/refresh` with the
existing fixed action and boolean force contract. Security validates origin and
local-launcher or transient token authorization. The server enqueues a detached
Python worker and immediately returns a job ID. Duplicate active requests attach
to one job; OS locks serialize conflicting work. The browser polls job/status
routes; it never supplies filesystem paths or upstream URLs.

For flyer jobs, `grocery_pipeline/flyers.py` launches the existing CLI with additive
`--progress-json`, forwarding bounded store/counter/activity events. The worker
disables the child's automatic matching hook and attempts matching once afterward
when possible. Partial ingest or subsequent matching failure is reported explicitly.
Committed flyer writes are not rolled back merely because matching failed.

StatCan refresh performs conditional download → archive validation → CSV parse →
unit/geography normalization → database validation/publication → matching. Replays
can use a local archived ZIP. The matcher reads pinned source snapshots and tracked
curated seeds, applies conservative rules and publishes a derived generation.
Source changes invalidate old comparisons; the web suppresses mismatched results.
StatCan averages include sales/promotions where applicable. They are monthly
reference observations, not weekly offers or regular-only prices.

## How requests retrieve data

```mermaid
flowchart TD
  Source[Flipp listings and items] --> Ingest[Existing flyer CLI / background worker]
  Ingest --> Flyers[(flyers.db: latest known offers)]
  CSV[StatCan CSV archive] --> Stats[(statscan.db: monthly history)]
  Flyers --> Matcher[Matcher + version-controlled seeds]
  Stats --> Matcher
  Matcher --> Bench[(benchmark.db: derived comparisons)]
  Flyers --> DAL[Read-only lib/db.ts + lib/query.ts]
  Stats --> DAL
  Bench --> DAL
  DAL --> List[GET /api/items]
  DAL --> Detail[Server item page + read-only benchmark lookup]
  DAL --> Cart[GET /api/cart]
  List --> UI[Browser]
  Detail --> UI
  Cart --> UI
  Saved[(user.db: personal profiles and saved snapshots)] --> Personal[Cookie-scoped personal-data API]
  Personal --> UI
```

- **Browse:** `FlyerBrowser` manages URL/preferences and `useFlyerResults` /
  `lib/browse-data.ts` requests `/api/items`. `lib/query.ts` builds a current-items
  relation joining items, flyers and merchants, using item validity dates with
  flyer fallback. Parameterized filters/facets/sorting run before pagination.
  Responses retain `{items,total,facets,meta}`; each page is capped at 200 items.
  Benchmarks are joined in batches, with generation/evidence checks. Existing
  URL fields, sorting and preference behavior remain supported.
- **Item:** `/item/[id]` calls `getItem()` on the server and can retrieve an
  expired row. `findSimilar()` searches current alternatives conservatively.
  `/api/items/:id/benchmark` reads selected products, geography and monthly history;
  listing selections persist in the shared namespace of `user.db` and affect
  item/Browse comparisons, filters and sorting without rewriting source rows.
- **Cart:** `usePlanner()` reads hydrated, validated personal database snapshots
  through `/api/user-data` and synchronizes browser tabs. `/api/cart?ids=…&postal=…&province=…` re-reads saved numeric IDs,
  at most 100 per request, returning live rows (including expired ones),
  `is_current`, benchmark generation and geography scopes. Missing IDs are omitted.
  The cart falls back to saved snapshots when a row is missing and keeps the user's
  selections until they remove them. It refreshes on focus, source-change events,
  relevant browser events and a five-minute timer.
- **Cache:** result previews may appear immediately from memory/session storage;
  unverified cached benchmarks are withheld. Generation changes invalidate caches,
  and pagination restarts when necessary to avoid mixing releases. Cache retention
  is 30 minutes with eight entries; it is not historical storage.

## Old offers in the cart: implemented behavior

The shared navigation shows Browse, Watchlist, Price trends and Flyers & analysis.
More contains Your data, Settings and How it works; phones use Menu for secondary
destinations. Search suggestions appear while typing; Enter or Search submits the
product search and retains browsing context. The `/` shortcut focuses search.
Session storage preserves disposable navigation state and Back restoration.

The cart now explicitly labels **Expired offer · saved from an older flyer**,
**Upcoming offer**, **Offer no longer in the data**, and **Offer availability
unverified**. Date expiry can be shown even when verification fails. A missing row
is only asserted after a successful lookup. Inactive/missing/unverified offers are
excluded from estimated totals; their historical benchmark is withheld. Saved
snapshots remain visible and removable. A failed lookup does not mean an offer was
removed. Offer age is based on its validity dates, not whether a calendar week
boundary has passed: a multiweek offer may still be active.

Current limitation: lookup trusts numeric item IDs. A database rebuild can reuse
an ID for an unrelated row. Persistent natural identity and price-change evidence
require the following additive design. No historical price can be reconstructed
reliably from an overwritten row, and no added-on date is invented for legacy carts.

## Weekly history proposal — Phases 1–2 checkpoint

**Decision:** keep a single indexed `flyers.db` with append-only offer revisions
and observation provenance, rather than a separate database per week. Week files
duplicate multiweek offers, complicate joins/cart identity and cannot distinguish
an edited price from a new offer. Weekly backup files remain useful for recovery,
but are not the query model. Keep source ownership unchanged; no history writes
belong in `statscan.db`, `benchmark.db` or web request handlers.

Proposed additive tables (names/interfaces are designs):

| Table | Proposed key / role |
| --- | --- |
| `offer_identity` | Opaque stable offer key plus source flyer ID, source item ID and an offer-window version; separate from local integer IDs. A changed validity window must not relabel an old saved offer. |
| `offer_revisions` | Revision ID, offer key, evidence hash, observed-from timestamp/run, source validity dates, immutable source/normalized facts and parsing version. Append only when meaningful evidence changes. |
| `offer_observations` | Unique `(run_id, offer_key, location_id)`, revision ID and observation time. References existing `fetch_runs`; records where an offer was actually seen. |
| `flyer_fetch_outcomes` | Unique run/flyer/location outcome with response completeness and errors. Needed before treating absence as a withdrawal; failed/skipped/empty responses are not negative evidence. |

Write revisions, observations and latest-row updates in the **same flyer-owned
transaction**, before removal. Use deterministic evidence hashes excluding volatile
fetch timestamps and unique keys for idempotent retry. An unchanged observation
reuses a revision. Exact replay of a run cannot duplicate observations; a genuinely
new fetch run can record another observation. A withdrawal is provenance rather
than destructive history deletion. Retain deleted/pruned offers independently of
current-row foreign keys; never cascade live pruning into historical evidence.

Index observations by `(location_id, observed_at, offer_key)`, revisions by
`(offer_key, observed_at, revision_id)`, and validity windows for historical lookup.
Measure representative queries with `EXPLAIN QUERY PLAN` and full-sized fixtures
before choosing any additional indexes or rollup tables. Store currency as integer
cents/explicit decimal evidence in new revisions; preserve legacy price fields and
calculation semantics. Share immutable raw payloads by hash if storage warrants it.

**Define two different questions:** “seen during this week” queries observation
timestamps; “advertised as valid during this week” queries interval overlap. Do
not claim a price was observed on every day in its advertised window. Use an
explicit shopping timezone (initially America/Toronto, with local/location policy
before expanding), Monday local midnight to the next Monday, converted to UTC
half-open bounds. Use week-start dates or ISO week-year together, not week numbers
alone. Preserve exact source validity timestamps and use the existing end-date
semantics for offer eligibility. Test DST transitions, New Year, overlapping flyers,
missing dates, partial runs and multi-location deduplication.

**Proposed cart extension:** optionally save `offer_key`, `revision_id`, `added_at`
and saved evidence hash alongside the existing deal snapshot, without renaming the
storage key or discarding legacy entries. Add a batch identity lookup that returns
`active`, `expired`, `upcoming`, `withdrawn`, `changed`, or `unknown`, original versus
current price/date evidence and lookup generation. Separate temporal availability
from price-change status. Never substitute another week's deal or a reused numeric
ID automatically. For changed offers, show saved/current prices and ask the user to
accept the replacement; only an accepted, verified active price enters totals.
Legacy snapshots need exact evidence validation before attaching a natural identity;
otherwise retain them as unverified. Unknown dates must not imply confirmed validity.

**Migration and retention:** backfill retained current/expired rows as “history
first captured at migration,” preserving source first-seen metadata separately;
do not manufacture past revisions. Existing backups can only supply observations
at their known capture times. Start with 13 months of detailed observations as a
proposed operational policy, not an implemented deletion rule. Measure DB growth,
run time and query latency before choosing retention. Keep offer/revision records
referenced by archived history; browser-only carts cannot be enumerated by the
server, so retain snapshots and return explicit unknown after any approved archival.
Compress/archive older observations with a manifest/checksum only after verified
restore tests and a user-approved retention policy. Monthly benchmarks retain their
independent source history.

Implementation order after authorization: (1) additive migration and isolated fixture
backfill; (2) transactional ingest capture with replay/failure tests; (3) read-only
week/as-of and identity lookups; (4) optional cart identity migration and changed-price
review; (5) measured indexes/storage growth, recovery exercise and retention decision.
Acceptance targets include no legacy ingest/API changes, exact replay idempotency,
no history loss on item removal, no incorrect ID reuse, DST/week boundary coverage,
partial fetches never marking missing offers withdrawn, and old carts surviving all
migrations. These targets have not yet been measured. No databases, ingestion jobs,
external schedules or source schemas were changed by this investigation.

## Shared category corrections

The item page’s **Edit item → Category** selector automatically
PUTs to `/api/items/[id]/category`. The protected route invokes the separate
`grocery_pipeline.categories` worker. The worker locks and atomically publishes
`data/curated/item-categories.json` (override with `FLYER_CATEGORY_OVERRIDES`).
It validates category keys, source identity and the previously observed correction
to reject stale concurrent updates. Web SQLite connections and the source databases
remain read-only for this operation. No ingest invocation or schema changes are required.

The query layer applies the shared override before category filtering and aggregation.
Responses include `suggested_category`, `category_key` and a `manual` category basis;
the original ingest category remains in SQLite. An identity includes source flyer/item,
merchant, name, brand and validity dates so reused row IDs cannot inherit corrections.
A changed category suppresses an incompatible automatic benchmark match. The seed
revision participates in dataset cache invalidation. Selecting Automatic deletes the
correction. Deployments must share the configured seed file to share edits across instances.

Comparison settings and listing references use the shared namespace in `USER_DB`.
Debounced autosave validates explicit quantities before saving and reports failures.
Private profile settings and disposable browser caches remain separate.

## Shared flyer price corrections

`PUT /api/items/[id]/price` shares the category editor’s local/token access checks
and bounded requests. A separate `grocery_pipeline.prices` worker verifies listing,
source price, quantity and terms under the flyer lock, checks the previously
observed manual value, then locks/atomically publishes the versioned price seed.
Default: `data/curated/item-prices.json`; override: `FLYER_PRICE_OVERRIDES`.

The read-only DAL overlays corrected amounts and scaled unit prices before SQL
filtering/sorting and includes the seed revision in dataset generations. Original
amount/display fields remain exposed as source facts. Existing comparable benchmark
payloads are recalculated from the same matched product, observation and source
quantity; missing/ambiguous quantities stay uncomparable. No source or benchmark
DB writes occur. Worker failure retains previous corrections; conflicting source
revisions or concurrent edits require a reload. Browser editing carries exact-item
personal quantity choices to the corrected price and clears/recalculates their
cached reference values. Other devices refresh shared facts through existing
source/focus checks.


### Data-management overview

`GET /api/datasets` adds optional `overview.storage` and
`overview.flyerUpdates`. Storage has public dataset labels and measured bytes for
the three databases plus their WAL files; unreadable/missing files return null.
Paths are not exposed. History reads the last eight `fetch_runs` in descending ID
order with timestamps, status, items written and error count. It does not read raw
logs, mutate sources, ingest data, or reconstruct historical prices. Existing
status fields remain intact. The `/data` page, linked from Settings, renders these as summary cards, storage
segments, comparison coverage and labelled update bars with text equivalents.

### Legacy bulk flyer cleanup API

For compatibility, `POST /api/datasets/cleanup` still accepts `{expiredDays, fingerprint}`. The data-management interface uses per-update and clear-dataset removal instead. The
retention value is null (keep expired flyers) or 30/90/180/365 days. A null
fingerprint previews removal and returns duplicate/expired counts plus a source
fingerprint. Apply requires that fingerprint. Both operations use the existing
local/token authorization, same-origin rules and rate limiting. Worker/database
paths are not returned.

`grocery_pipeline.flyer_cleanup` invokes maintenance owned by `flyer_ingest` in a
separate process. It shares the ingest file lock, so it cannot overlap ingestion
or shared item editing. Preview uses a read-only SQLite connection. Apply uses
`BEGIN IMMEDIATE`, recalculates the plan, validates its fingerprint, takes a
consistent SQLite backup and removes records in one transaction. Successful
changes invalidate comparisons through the existing source signature; re-run
matching under Update reference data when needed.

Duplicates require the same flyer, identical source/derived fields and identical
raw payload excluding only its top-level id. Groups containing a shared category
or price correction are kept. Missing name/price/raw evidence is skipped. Expired
flyers require a known end date before the UTC retention cutoff and no item with
an unknown/newer effective end date. Removing flyers cascades to their items and
location associations. Update history, monthly averages and curated seeds stay.

Backups are kept in `PIPELINE_STATE_DIR/cleanup-backups/<uuid>.db`. They are full
pre-cleanup flyer snapshots, not counted by the three-database storage summary.
They consume storage until explicitly removed through Manage data or by an operator. No automatic backup pruning is performed. Cleanup now compacts database files after removal; future ingestion can still fetch removed upstream records again. Saved browser entries remain, with source
availability checked normally; removed item URLs no longer resolve. Recovery is
an operator action using a backup after stopping source writers and the web app.


### Per-update deletion

Manage data uses `POST /api/datasets/cleanup` with
`{target: {dataset: "flyers" | "matcher" | "statscan", id: <positive integer>}, fingerprint}`.
A null fingerprint previews the target; apply requires the returned fingerprint.
Both paths use protected local/token access, same-origin rules, bounded input,
rate limits, dataset locks and a separate `grocery_pipeline.data_removal` process.

Flyer ingestion owns flyer deletions through `remove_update`: only rows whose
`last_seen_run_id` equals the selected fetch run are deleted. Associated flyers
are removed only when they belong to that run and have no items owned by another
run. The fetch history entry is removed, and surviving flyer counts are updated.
Newer item versions remain. First-seen provenance IDs can reference removed
history; these are metadata, not foreign keys. A backup is taken under the SQLite
write transaction before deletion; failure rolls back.

Matcher-owned removal targets matches/comparisons and archived snapshots assigned
to the chosen build. Publication uses the existing staged atomic replacement.
Migration 004 adds nullable `build_runs.removed_at`; the hidden marker prevents
older history becoming current when the latest build is removed. Existing
readers tolerate the column being absent. The matcher rebuilds after deletion
rather than returning its normal unchanged-source shortcut. Historical builds
usually own no current rows because rebuilds replace active snapshots; Settings
labels such entries history only. Monthly-average observations and flyer source
rows are untouched by comparison removal.

The status endpoint adds `remaining_items`/`remaining_flyers` to flyer history,
`comparisonUpdates` with actual link/record/archive counts, and
`comparisonResults` grouped by stored regional status. All legacy status fields
remain. No general fuzzy deduplication or automatic retention policy is applied.

### Selected update batches and deletion limits

Targeted deletion also accepts `{targets: [{dataset, id}, ...], fingerprint}`.
Selections contain 1–100 distinct positive IDs from the same dataset. Mixed-source
batches are rejected. A preview covers the entire selection; apply revalidates it
and performs one transaction (flyers) or staged publication (comparisons), with
one retained pre-removal backup. Source ownership and single-target fields stay
intact. Selected flyer runs are evaluated together, so a shared flyer is removed
only if no unselected run owns remaining items. Any stale/missing entry rejects
the entire batch.

Preview and confirmation calls have separate targeted-deletion rate limits of
120 and 60 per minute per dataset. They do not consume the refresh bucket, whose
five-per-minute policy is unchanged. Rate-limit responses contain deletion-specific
wording and Retry-After seconds. Selection changes discard client preview state.


### Physical storage reclamation

Deletion now reclaims file storage, rather than leaving SQLite free pages in the
published databases. Flyer-owned deletion commits under the ingest lock, runs
VACUUM outside the transaction, and truncates the WAL before/after compaction.
Comparison removal compacts its staged DELETE-journal database before atomic
publication. Web connections remain read-only. The workers return `compacted`,
`storageBefore`, `storageAfter` and `reclaimedBytes`; measurements count the live
DB and WAL, matching Settings. Source deletion can commit before compaction; an
open reader/disk error is reported separately through `storageWarning`, so the UI
does not misreport committed deletion as failure or claim storage was reclaimed.
A comparison-stage compaction failure prevents publication and retains old data.

Protected `POST /api/datasets/cleanup` also accepts `{compact: "flyers" | "matcher" | "statscan"}`
for already-deleted data. This changes no logical records and needs no deletion
preview or extra backup. Dataset-owned workers retain their existing locks;
comparison compaction uses staged publication. Settings refreshes measured file
sizes after completion, including when there are no update entries left. Empty
schemas, comparison removal markers and retained configuration still occupy a
small baseline. Recovery backups, raw downloads and logs remain separate from the
live database storage chart. Backup retention is unchanged.


### Monthly averages and full dataset control

`/data` is the canonical management page. Settings links to it while retaining
Browse return context. `overview.monthlyRecords` counts actual stored prices;
`monthlyUpdates` includes remaining observations and month coverage per import.
Historical processed counts remain unchanged. All status queries use a pinned
read-only connection; existing API fields are retained.

StatCan-owned `statscan.remove.remove_imports` removes only observations whose
`ingest_run_id` belongs to selected imports. It preserves newer observations,
removes orphan product/geography and FTS entries, and uses the source lock,
consistent backup, fingerprint revalidation and compacted atomic publication.
Removing observations rotates the newest retained source generation, invalidating
comparison caches. Conditional-download metadata is invalidated while preserving
its original check timestamp, so a later refresh can restore upstream records.
A failed publication preserves the old database; an already-invalidated download
cache merely causes another source download. Matching an empty monthly source
returns an explanatory unchanged result without failing flyer ingestion.

The cleanup endpoint also accepts `{clear: "flyers" | "statscan" | "matcher",
fingerprint}`. Preview covers the complete dataset, including entries outside the
recent history. Confirmation removes owned records and supporting metadata while
preserving database schemas, other source databases, personal database watchlists and
version-controlled seeds. Each owner backs up and compacts its own dataset.
Deletion can be reversed only through an explicit backup restore or reimport.

### Backup and source-download controls

`overview.files` lists recovery backups and source downloads with opaque IDs,
public names, modification dates and sizes. No operational paths are exposed.
Allowlisted regular files include cleanup-backup UUID databases, each database's
`.previous` snapshot, hashed source ZIPs and temporary `.download` files. Symlinks
and unrelated filenames are excluded.

The same protected cleanup API accepts `{files: {kind: "backups" | "downloads",
ids: [<opaque ID>, ...]}, fingerprint}` or `all: true` in place of `ids`. Explicit
selections contain 1–100 unique IDs. Preview and confirmation use separate deletion
budgets, the existing shared job guard and dataset writer locks. The worker
resolves IDs from its own inventory and fingerprints size, inode and modification
evidence before deleting. A changed inventory rejects stale previews. File removal
is permanent, with no new backup. Partial filesystem failure reports actual removed
counts/bytes and a retry message; the UI reloads the remaining inventory. Source
archives can be removed without deleting normalized observations. Downloads and
backups have separate totals from live database plus WAL storage.

## Personal data persistence (implemented November 13, 2026)

`user.db` is a fourth, independent database. It is writable only through the
personal-data API; it is never attached to `lib/db.ts` or modified by flyer,
StatCan, matching, source deletion or compaction jobs. It is not a source dataset
and is excluded from source-wide Clear all. `USER_DB` defaults inside the app at
`data/user.db`; source path defaults and ingestion invocation remain unchanged.

A 256-bit opaque HttpOnly cookie selects a profile; only its SHA-256 hash is stored.
There is no global fallback profile, client-supplied owner or account sync.
`user_profiles` records creation/import status, and `user_records` uses the
(profile, key) primary key with serialized value, revision and update time. Null
tombstones preserve deletion revisions. Data is loaded before URL preference
restoration; URL parameters still win. Migration uses one transaction and never
replaces existing records, including tombstones. Damaged imports fail atomically
and leave local data intact; the UI provides legacy export and an explicit skip.

Per-record compare-and-set revisions protect saves; a multi-record conflict
rolls back the whole batch. Identical retries are idempotent even if a response
was lost. Browser edits are optimistic in memory until acknowledged; failures and
conflicts are visible, exportable and retryable. Forced closure can lose unsaved
in-memory edits. Cross-tab messages carry only a reload signal; focus/minute
revalidation reads saved records. Temporary result caches and navigation state
remain browser-owned. Exports can be explicitly restored in Your data. Cookie loss
loses profile access, not server records; export/import provides manual recovery
or transfer. Back up `USER_DB` with SQLite's backup API, including it in server
backup policy independently of source dataset backups.
