# Application and benchmark architecture

See [project structure](PROJECT_STRUCTURE.md) for module boundaries and the
container runtime layout, and [deployment](DEPLOYMENT.md) for development and
production commands. Containers retain the existing subprocess worker model;
they do not introduce a separate queue service or change source ownership.

The existing flyer pipeline owns `flyers.db`. StatCan owns `statscan.db`. The matcher owns `benchmark.db`. Independent files isolate writer locks, refresh schedules and failures; a combined database would couple them. Node opens all sources read-only through `lib/db.ts`. Personal records have a separate writable `user.db`, never attached to those connections. It detects inode replacement and reconnects the connection and attachments together.

```mermaid
flowchart LR
  Flipp --> Flyer[flyer_ingest.py]
  Flyer --> F[(flyers.db)]
  StatCan[StatCan CSV ZIP] --> Pipeline[fetch / validate / normalize / load]
  Pipeline --> S[(statscan.db)]
  F --> Matcher
  S --> Matcher
  Seeds[Tracked aliases / overrides] --> Matcher
  Matcher --> B[(benchmark.db)]
  F --> DAL[Read-only data access]
  S --> DAL
  B --> DAL
  DAL --> API[Next.js API and item page]
  API --> Browser
  Browser --> Jobs[Protected refresh routes]
  Jobs --> Worker[Detached Python worker]
  Worker --> Flyer
  Worker --> Pipeline
  Worker --> Matcher
  Browser --> PersonalAPI[Cookie-scoped personal-data API]
  PersonalAPI --> User[(user.db: private profiles and shared references)]
```

StatCan schema migrations describe products (source dimension member IDs and quantities), geography members, complete monthly observations with original values/flags/series identifiers, and successful ingest runs. `latest_prices` and `national_fallback` are indexed lookup views; source observations and monthly history are retained. FTS5 is built when available; indexed text is the fallback. Actual comparisons preload the small product vocabulary and use deterministic token sets instead of issuing one FTS query per flyer item. The candidate generation is bounded by category and unit.

The derived schema stores versioned matches and explanation, one comparison per item/scope, curated seed snapshots, and build provenance. Denormalized comparison JSON accompanies indexed status/confidence/percentage fields. Base list queries join derived records before filtering, facets, sorting and pagination. Active shared selections and valid previews are resolved for comparison views; Price vs average can additionally use the requesting profile's automatic custom references. Resolved comparison inputs are cached by source, scope, pricing and reference revisions. This avoids a separate lookup request per tile. Detail uses bounded queries for history and other geographies.

A benchmark key hashes source flyer ID, source item ID and flyer validity window. Numeric item IDs only accelerate joins within a verified source generation. Inputs include item content/derived values, location context, StatCan generation, settings and seed checksum. Unchanged matches are reused; comparison snapshots are regenerated. Expired source items remain eligible for a bounded 90 days. Removed items move to archived_matches with their explanation and comparison payloads, retained for up to 90 days after expiry or first observed disappearance. Original overrides remain in the tracked seed regardless of rebuilds.

StatCan publishes a staged copy using forward migrations, a transaction, integrity/foreign-key checks, closed DELETE-mode files and a same-filesystem atomic rename. One previous generation remains as `.previous`. A corrupt download or failed build leaves the published file untouched. Source downloads are bounded, checksummed, CRC-validated and restricted to expected ZIP members. Successful runs remain in the source DB; failed attempts are recorded separately in the state directory so the previous good DB stays unchanged.

The flyer DB remains in its existing WAL mode and uses existing upserts. Source reads are pinned to transactions; the matcher checks source identity again before publication. A source change invalidates old benchmark generations. There is no claim of multi-file atomicity across SQLite attachments: source generation checks and per-row content/date/unit/category/storage joins prevent stale comparisons. A concurrent source change aborts a matcher build with an actionable rerun error. SQLite attach limits are not a concern for these two optional attachments.

The client cache uses a new response namespace and withholds cached benchmark values until freshness is checked. Status polling, focus revalidation and successful jobs expose generation changes; in-memory and session caches are invalidated while loaded counts/preferences remain. Filters and sort restore from the hydrated personal database with URL precedence; search and scroll restoration remain session/browser based. Requests beyond 200 loaded items are split into offset pages without increasing the API cap.

The public dataset registry in `lib/datasets/registry.ts` declares names, sources, refresh actions and suggested check intervals; status derives last-success/next-check timestamps from provenance. Dataset jobs use atomic JSON records and process-held OS locks, shared between CLI and UI processes; the DB helper uses `flock` on POSIX and the Windows locking implementation on Windows. Enqueue returns immediately, identical concurrent active requests attach to one job, and workers survive Node restarts. Process death releases locks; orphan jobs are detected and retryable. Logs and completed job records are retained for seven days. There is no network requirement for matching. Refresh endpoints accept fixed dataset names, a boolean force, an optional flyer postal code and selected flyer IDs, and spawn Python without a shell or user paths. See [API contracts](API.md#datasets-and-workers) for validation and selection limits.

Local refresh requires the provided launcher to bind the process to loopback. Behind a proxy or for remote access use explicit token mode. Do not expose the loopback service through a tunnel/reverse proxy while treating its refresh capability as local-only. This project requires a persistent writable disk and a Python executable; workers do not run on a stateless serverless host.

To add a dataset, give it a source-owned DB and migrations, validation/publication stage, registry/status/action entry, fixtures, source attribution, and generation-aware DAL integration. Cross-dataset derivations belong in benchmark storage, never in a source DB. File boundaries are hidden in the DAL and could be consolidated later if ownership requirements change.

For the complete flyer pipeline, current source-table semantics, cart persistence,
retrieval paths and the proposed weekly history model, see
[Backend pipeline, retrieval and weekly history](DATA_PIPELINE.md). Retained
flyers and archived matches do not constitute immutable flyer price revisions.

## Personal records

The cookie-scoped `/api/user-data` API owns a separate `USER_DB` (default
`data/user.db`). It stores profile hashes and versioned personal records;
source workers and source-removal jobs never write it. Client state hydrates before
preferences restore, and legacy localStorage imports once atomically. Plans,
watchlists, reference geography and custom libraries use validated serialized
formats. Listing reference choices and comparison settings use a shared namespace
in the same database, and affect item/Browse comparisons, filters and sorting.
Earlier profile-specific records remain supported until superseded by a shared
choice. A chosen Custom reference shares only its selected snapshot; the library
remains private. Optimistic memory state is acknowledged by WAL
transactions with per-key revision checks, tombstones and idempotent retries.
Conflicts require an explicit reload; unsaved values remain exportable.
Cross-tab signals/focus polling reload records without uploading browsing caches.
See the [user guide](USER_GUIDE.md#saving-and-privacy) for cookie identity limits
and export/restore, [API reference](API.md) for contracts and limits, and
[deployment](RELEASE.md#backups-and-rollback) for backup instructions.

## Shared corrections and analysis

Node reads price/category overlays from the configured JSON seed paths and shared
product details from `PIPELINE_STATE_DIR/product-details.json`. Protected actions
run the owning Python helper with source evidence/revision checks; original source
rows and matcher seeds are preserved. Manual or verified analysis overlays can
change effective prices, quantities, classification and comparisons without
rewriting source databases. These mutable overlays require persistent storage.

Optional analysis captures the exact source offer, runs OCR and installed local
CPU inference, validates evidence and applies corroborated fields. Weekly runs
preserve manual edits; explicit item reanalysis can replace supported fields
while preserving edits made during the run. See [analysis](ANALYSIS.md).

## Standalone monthly prices

`lib/statscan.ts` reads `statscan.db` directly through the read-only
`getStatscanDb` connection. Product search, series history and shopping-reference
reads do not require `flyers.db` or `benchmark.db`. Search suggestions use the
same bounded catalogue endpoint with the selected category. The explorer reads
stored data for searches, product/region selections and explicit **Reload prices** actions; it does not poll or
download a new source release while idle.

Shopping-reference selections use the profile-scoped
`flyer:statscan-list:v1` record in `USER_DB`. Prices come from a generation-checked
source snapshot for the exact selected region and optional month. Missing or
unsafe observations remain unavailable. Browser-side print, copy, text download
and native email drafts share that snapshot and its attribution. These selections
do not create flyer matches, change shared listing references or send email.
