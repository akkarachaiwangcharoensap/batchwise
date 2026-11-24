# Flyers

A Next.js interface for browsing the flyer data that `flyer_ingest.py` stores in SQLite.
Browse as a product grid with thumbnails, filter by category, freshness, store and keyword,
and open any item for a full page with a cross-store price comparison.

The UI uses Tailwind CSS 4 and Recharts 3. Its design uses warm neutral backgrounds,
bordered cards, teal actions and restrained amber/blue price indicators. Shared controls
and surfaces live in the Tailwind component layer in `app/globals.css`; theme colors and
typography are defined with `@theme`. Tailwind scans only the application, component and
library folders. PostCSS is configured in `postcss.config.mjs`.

Reusable UI primitives live in `components/ui`: `Button` accepts native button
props plus `variant` and an optional `icon`; `IconButton` requires a `label`;
`PageHeader` standardizes utility-page headings. Use `Icon` with a typed semantic
name for decorative icons and keep control text or accessible labels. Existing
links and native disclosures share the same CSS control tokens. Icons use a
self-hosted, 2.6 KB subset of free, MIT-licensed
[Bootstrap Icons](https://github.com/twbs/icons/tree/v1.13.1), with no new runtime
dependency. See [font maintenance](app/fonts/README.md) before adding glyphs.

`ReferenceTrend` is the shared Recharts chart for both reference views. It keeps missing
months as gaps, a dashed flyer-price line, a persistent monthly readout, keyboard/month
controls and a monthly values table. Animations are disabled so inspecting a value and
switching units stays immediate.

## Set up

Needs Node.js 22 or newer (check with `node --version`).

```bash
cd ~/flyers                 # the folder that contains flyers.db
# unzip this project here so it becomes ~/flyers/flyer-web, then:
cd flyer-web
npm install
cp .env.local.example .env.local      # then edit FLYER_DB if flyers.db is elsewhere
npm run dev                           # http://localhost:3000
```

For a faster, production-style run: `npm run build && npm start`.

`FLYER_DB` is the path to the SQLite file. If it isn't set, the app looks for `../flyers.db`.
The database is opened read-only, so the weekly ingest job can keep writing to it.

`better-sqlite3` is a native module, but it ships prebuilt binaries for macOS, Linux and Windows
(x64 and arm64), so no compiler is needed. The included `.npmrc` skips install scripts so npm never
tries to compile it. On an unusual platform with no prebuilt binary, delete `.npmrc`, install your
platform's build tools, and run `npm install` again.

## Start here

Open **More → How it works** at `/welcome` for three getting-started steps and six feature
summaries: current offers, weekly history, price comparisons, Watchlist, item
corrections and data updates. The Flyers logo returns to Browse with your remembered filters. Browse remains
at `/`, preserving existing links and filters. See [release preparation](docs/RELEASE.md)
for deployment requirements, checks and rollback.

## Using it

- **Refresh flyers** in **Flyers & analysis → Update flyers** reruns the existing `flyer_ingest.py`
  pipeline for your saved postal code or the server-configured locations. The page shows the current store, fetched-flyer
  and saved-item counts, errors, with **View refresh activity** for the live activity list. Progress updates every two seconds; the activity list stays collapsed until opened. When finished,
  return to Browse to see updated results with your filters intact. Existing running jobs are reused rather than duplicated.
  Remote refresh asks for a temporary token when you click; it is never saved in browser storage.
  Run with `npm run dev:local` / `start:local` for local access and configure
  `FLYER_REFRESH_ENABLED=1` plus a saved postal code or `FLYER_LOCATIONS`; remote access retains token protection.
- **More → Settings** saves your browsing location without downloading flyers. **Flyers & analysis** owns flyer refresh, optional AI analysis and stored source data. **More → Your data** groups personal export/restore and custom references. Product search stays in the sticky navigation on every page. Press Enter or Search to apply a product search on any page, with your browsing filters retained. Typing shows flyer suggestions; Browse results only change after submission. Press `/` to focus search.
- **Current flyers** on Browse groups offers whose effective dates overlap the
  current Thursday–Wednesday shopping week in Eastern time. Ended offers are
  labelled **Past price · Ended**; future offers show **Starts**, and active offers
  show their end date. Item-specific dates override flyer dates. A store appears
  only if retained offers overlap that week; refresh flyers to fetch missing new
  offers. This does not extend a sale or change active-only search/watchlist checks.
- **Previous flyers** on Browse includes a **Browse by week** list. Each date range
  shows its retained offer, flyer and store counts. Open **View week**, jump with **Flyer week**,
  or use **Newer week / Older week**. Weeks run Thursday–Wednesday in Eastern time; an offer
  appears in each week its dates overlap. Counts follow your product/store filters.
  **Other date options** keeps the expiry-month filter available. The archive starts with a week list; choosing a week replaces it with a compact
  week picker and newer/older controls. **All weeks** returns to the list. Selecting a week clears the
  month, and selecting a month clears the week. Past prices show end dates; item-page Back
  restores your week, filters and loaded items. The active week appears under
  **Current flyers**, rather than in the previous-week index.
  This uses retained expired records, not snapshots of each ingestion; overwritten or deleted
  data cannot be reconstructed. Week links are bookmarkable and choices are remembered.
- **Categories** run across the top. Pick one or several; counts follow your other filters.
- **Filters** (sidebar on desktop, a bottom sheet on phones): freshness, store, location (when you
  ingest more than one postal code) and four switches:
  - *Not Expired* keeps offers whose known end timestamp has not passed, using item dates with flyer fallback. It applies alongside your other filters and selected flyer period, includes upcoming offers in that period, and hides unknown end dates. Shared URLs and saved preferences retain it (`not_expired=1`).
  - *Groceries* hides recognized clothing, household and similar items. On by default; unclassified offers remain included.
  - *Confident categories* hides items whose category was a low-confidence guess.
  - *Freshness stated in the flyer* hides items where freshness was only assumed.
- **Search** with the box at the top, or press `/` from anywhere. Search words can appear in any order across the name and brand. Use **Find a store** inside Filters to narrow the store list.
- **Sort by unit price**: choose one unit (per 100 g, per 100 mL, each). Only items priced in the
  same unit are compared.
- **Item page**: click any product. It shows the larger image, the price as the flyer states it,
  how each label was decided, and the same product at other stores (matched by name, same freshness
  and unit basis).

## What the app remembers

Your watchlists, shopping lists, filters, reference area and personal comparison
choices are saved in a separate SQLite database on the app server. Existing
localStorage data is imported once, without replacing server records; the old
browser values remain untouched as an import backup. New changes do not write to
localStorage. A shared URL still takes precedence over remembered filters.

A random HttpOnly, SameSite cookie identifies each browser’s separate profile.
Keep this site’s cookies to retain access. Clearing localStorage or temporary
caches does not remove database records. Clearing the cookie loses access to that
profile; it does not delete its records. There is no sign-in or automatic
cross-device synchronization. Use **More → Your data → Export personal
data**, and **Restore personal data from an export** to transfer or recover data.
Import explicitly replaces matching personal records in the current profile.

Changes save in the background. The app shows pending saves and failures, retains
unsaved edits in the current tab for retry/export, and detects conflicting changes
rather than overwriting another tab’s saved data. Wait for saving to finish before
closing. Unsaved edits are not durable after a forced tab close. On a conflict,
export the tab’s data or choose to discard its unsaved edits and load the saved
version. Lists synchronize across tabs and revalidate on focus and every minute.
If a legacy import is malformed, nothing is imported or overwritten; export it for
repair, or choose **Use database data without importing old browser data**.

Search text, recent result caches, loaded counts and back-navigation context remain
in sessionStorage/memory. These disposable caches preserve fast navigation and
scroll restoration; they are not the source of flyer or personal records.
**Reset filters** saves the defaults too.

### Personal database configuration and backup

`USER_DB` defaults to `data/user.db` inside this app, independent of `FLYER_DB`.
Set it to a persistent writable path on the Node host. The personal-data API is
the only writer; flyer ingest and source-cleanup jobs do not touch it. All flyer,
StatCan and benchmark connections remain read-only in Node. `USER_DB` must be a
separate file, including from source backups, sidecars, symlinks and hard links.
No source schemas, ingestion invocations or external schedules change.

Include `USER_DB` in SQLite-aware server backups. For example, with the server
path substituted explicitly:

```bash
python3 - <<'PYBACKUP'
import sqlite3
with sqlite3.connect("/absolute/path/to/user.db") as source:
    with sqlite3.connect("/absolute/path/to/user-backup.db") as destination:
        source.backup(destination)
PYBACKUP
```

Do not copy only a live WAL database file. Server backups include profile hashes
and records, but do not recover a lost browser cookie. Keep a personal export for
that purpose. Use HTTPS for remote hosting. Persistent writable disk is required;
stateless serverless deployments need a separately designed hosted data store.

`GET /api/user-data` establishes/loads the cookie profile and returns
`{records:[{key,value,version}],migrated}` with private, no-store caching.
`POST /api/user-data` imports legacy records once; `PATCH /api/user-data` saves
`{changes:[{key,value,version}]}` transactionally. Values retain their existing
serialized formats. A null value is a deletion tombstone, not a missing revision.
No profile ID is accepted in request bodies. Wrong-origin requests are rejected;
writes require the cookie and JSON. Conflicts return 409; malformed data returns
400; missing sessions return 401. Limits are 1,000 records, 10 MB per profile,
8 MB per request, and the existing 3-million-character plan limit. Source APIs
and their parameters remain unchanged.

## Reading the labels

What the flyer says (name, price, dates, description, images) is shown as stored. Anything the
ingest script worked out is labelled as such:

- A dashed outline means a best guess: "Fresh" with freshness information, "Frozen (from product type)",
  "Category uncertain".
- "about 88¢ per 100 g (calculated)" is computed from the price and a weight or package size.
- The item page lists the basis, the matched word and the confidence for every label.

## Images

Thumbnails load straight from the flyer source's image servers in your browser; the app doesn't
download or store them. If an image is missing or fails to load, a tinted placeholder is shown.

## API

Returning focus to the browser checks personal saved data for cross-tab changes.
Flyer lists refresh on focus when their last successful fetch is at least one
minute old (five minutes for suggestions), without restarting an in-flight fetch.
Visible Browse also checks on its one-minute timer; explicit dataset-change
events refresh immediately. These requests read stored data; they do not download
new flyers. Browse does not poll the Flyers & analysis status endpoint. Item-list
requests time out after 15 seconds and expose the existing retry/error state.

`GET /api/items` returns `{ items, total, facets, meta }`. Parameters: `category`, `storage`,
`merchant` (comma-separated), `q`, `food=0`, `confident=1`, `strict=1`, `postal`,
`sort` (`name|store|price|unit|recent`), `unit` (`per_100g|per_100ml|per_each`), `limit` (max 200), `offset`.

Add `period=past` for retained expired offers (current offers remain the default). Use
`week=YYYY-MM-DD`, a Thursday date, for offers overlapping that Thursday–Wednesday shopping
week in America/Toronto. Item dates take precedence over flyer dates; an unknown start uses
the known end date. Invalid weeks are ignored. A valid week takes precedence over the legacy
`month=YYYY-MM` stored-UTC-expiry filter; week/month are ignored for current browsing.
`sort=recent` orders by flyer start date, newest first, and defaults for previous flyers.

Browse additionally requests `group=week`. For current browsing this selects offers
whose effective dates overlap this Eastern shopping week, including ended and
upcoming offers. For previous browsing it keeps retained expired offers overlapping
earlier weeks and excludes the active week from the index. A selected current/future
archive week returns no items. Existing API requests without `group=week` retain
their exact active/expired timestamp semantics; search suggestions and watchlist
checks use those defaults. Items add `offer_status` (`active|ended|upcoming|unknown`);
weekly metadata adds `grouping: "week"` and `currentWeek`. `totalCurrentItems`
still counts offers valid right now, independently of this weekly grouping.

Metadata adds `period`, `totalPeriodItems`, and, for past views, `pastMonths`
(`{month, items}` across retained data before filters), `selectedWeek`, and `pastWeeks`
(`{start, end, items, flyers, stores}`). Week summaries follow search/store/category/location
and comparison filters, independently of the selected week/month. Multiweek offers appear in
several summaries, so week counts must not be summed as unique offers. `totalCurrentItems`
always counts current items, including in a past view. Existing facets and pagination apply
to the selected date range. No new source tables or ingestion snapshots are created.

## Project layout

```
app/page.tsx                 the browsing page
app/item/[id]/page.tsx       item page (server-rendered)
app/api/items/route.ts       JSON endpoint
lib/db.ts                    read-only SQLite connection
lib/query.ts                 filters, facets, sorting, item lookup, similar products
lib/prefs.ts                 database-backed remembered filters
lib/user-data/              profile contracts, SQLite API storage and client state
lib/cache.ts                disposable browsing caches (browser)
lib/categories.ts            category labels and vocabulary
components/FlyerBrowser.tsx  filters, state in the URL, loading and restore logic
components/FiltersPanel.tsx  sidebar / bottom sheet
components/ItemTile.tsx      product tile
components/Thumb.tsx         image with fallback
```

## Deploying

Because the data is a local SQLite file read by a native module, run this on a normal Node host
(your laptop, a VPS, a container with the database mounted). Serverless platforms with no persistent
disk won't work without moving the data to a hosted database.

## Statistics Canada benchmarks

The app can compare flyer unit prices with Statistics Canada's monthly averages. Matching is deliberately conservative: most offers have no benchmark. Tiles show calculated differences with geography, reference month and confidence; the item page explains the match, conditions and recent monthly prices. **Flyers & analysis** (`/data`) contains source status, storage, deletion and reference refresh controls. Original flyer facts and calculated labels remain separate.

StatCan averages include sales and promotions; a flyer price below average is not a guarantee of exceptional savings. Ambiguous sizes, conflicting product qualifiers and incompatible units are excluded. Some existing flyer unit calculations misread decimal commas or ranges; those calculations are preserved for compatibility and excluded from benchmarking. Image-only conditions cannot be reconstructed from stored text.

### Build the additional databases

```bash
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt
# Export the same FLYER_DB path configured in .env.local; Python does not load Next's env files.
export FLYER_DB="$PWD/flyers.db"
# If flyer data is missing, fetch it using your own postal code:
.venv/bin/python flyer_ingest.py --location K1N7K8:ottawa-on
.venv/bin/python -m grocery_pipeline refresh-statscan
.venv/bin/python -m grocery_pipeline status
npm run dev:local
```

`refresh-statscan` fetches, validates and atomically publishes `statscan.db`, then builds `benchmark.db`. Both default to the directory containing `FLYER_DB`. Repeat runs use conditional HTTP requests and report “Already up to date”. `--force` re-downloads; identical bytes do not require rebuilding. Replay without network: `refresh-statscan --archive /path/to/18100245-eng.zip`. Rebuild matches independently with `python -m grocery_pipeline match`; `refresh-all` is equivalent to StatCan refresh plus matching. Flyer ingest triggers matching when a StatCan DB is available; its success never depends on matching. Set `BENCHMARK_AFTER_INGEST=0` to disable that hook.

Downloaded archives and generated databases/jobs are ignored by Git; tracked curated overrides and small test fixtures are retained. Publication preserves one `.previous` generation. A failed source refresh leaves previous good data live; if source publication succeeds but matching fails, source data remains live and stale comparisons are suppressed until matching succeeds.

### Refresh and deployment

Use `npm run dev:local` or `npm run start:local` (after build) to bind Next to 127.0.0.1 and enable local refresh. `npm run dev` also uses the loopback-bound local launcher. `npm start` retains its original behavior and does not assert that refresh is safely local. For remote refresh set `DATASET_REFRESH_ENABLED=token` and a strong `DATASET_REFRESH_TOKEN` on the server. Enter it transiently in Flyers & analysis; the browser does not persist it. Keep TLS and same-origin access. Do not reverse-proxy/tunnel local mode as a substitute for token mode.

Refresh runs in a detached Python background worker and returns a job ID immediately. Progress and errors appear in Data; duplicate active requests attach to one job. Failed worker details are in `data/state/jobs/<id>.log` and the CLI failure audit. Refresh uses process locks, token/origin checks and a small rate limit. Python and writable persistent storage are required; unsupported hosts show disabled controls. Paths and upstream URLs cannot be supplied by clients. Optional flyer refresh also needs `FLYER_REFRESH_ENABLED=1` and server-owned `FLYER_LOCATIONS`.

Flyer refresh launches the original CLI with `--progress-json`, an additive option that streams
structured status without changing ordinary CLI output or stored calculations. The worker publishes
committed progress and the latest 30 activity messages through the existing dataset/job APIs;
full ingest logging stays in the worker log. Partial fetch failures are reported explicitly.
Worker-owned ingestion disables the child's automatic benchmark hook and runs matching once after
fetching, when StatCan data exists. Missing StatCan data never blocks flyer fetching; a matching
failure reports that flyers were saved. The original CLI's automatic matching behavior is unchanged.

See [.env.python.example](.env.python.example) and [.env.local.example](.env.local.example). New thresholds: near ±3%, stale after 120 days, expired match retention 90 days, maximum row drop 20%, malformed numeric share 0.5%, compressed/uncompressed size limits 20/100 MB. Shared raw/state directories default to `data/raw` and `data/state`. Python supports POSIX process locks; Windows refresh workers are not currently supported. The web UI remains usable when optional benchmark DBs are absent.

A weekly StatCan check is sufficient (cron uses the host's timezone):

```cron
0 7 * * 1 cd /absolute/path/to/flyer-web && FLYER_DB=/absolute/path/to/flyers.db /absolute/path/to/flyer-web/.venv/bin/python -m grocery_pipeline refresh-statscan >> /absolute/path/to/pipeline.log 2>&1
```

Keep the existing flyer schedule. A job in another checkout must explicitly run this checkout's matcher against the same DB; this implementation does not change external jobs or crontabs.

### Flyer screenshot pilot

The optional capture pilot opens original Flipp item links in Chromium and saves
the offer popup, including visible price, description and expanded source terms.
It uses a fresh browser context, one offer at a time; screenshots are not taken
from this app's item pages. The pilot does not apply categories, quantities or
reference matches. All captures require review, and missing or unreadable evidence
is reported as a failure rather than filled in from a product photo.

After the existing Python/Node setup, install Chromium once if needed:

```bash
npx playwright install chromium
npm run capture:flyers -- --db /absolute/path/to/flyers.db --limit 12 --flyers 3
```

The terminal reports progress and a run UUID. Open the printed `review.html` path
to inspect screenshots and source text; it reloads while the run is active.
The default output is `data/raw/enrichment/captures/<run UUID>/`, containing PNGs,
`manifest.json`, `events.jsonl` and the review page. These are private local
artifacts ignored by Git. Source flyer images remain third-party content.
`ENRICHMENT_CAPTURE_DIR` or `--output` changes the output root.

```bash
npm run capture:status -- --run RUN_UUID
npm run capture:flyers -- --db /absolute/path/to/flyers.db --run RUN_UUID --retry-failed
npm run capture:review -- --run RUN_UUID --item-id ITEM_ID --decision accepted --note "Correct offer; text is readable."
```

Use the same `--output` when inspecting/resuming a nondefault output root.
Python uses an exported `FLYER_DB` or defaults to `./flyers.db`; it does not load
Next's `.env.local`. Always pass `--db` if those locations differ. Resume verifies
source fingerprints and screenshot checksums; unchanged captures do not launch
Chromium. Source changes require a new run. Failed items retry only with
`--retry-failed`. Ctrl+C checkpoints pending work for resume. A process-held lock
prevents two writers working on the same run.

The pilot is bounded to 1–100 offers across 1–3 flyers (12 by default). Repeated
`--item-id` selects exact listings within those limits; `--scope retained` includes
past listings. `--timeout` bounds each item to 5–90 seconds (default 45).
`capture:review` accepts `accepted` or `rejected` with a note and binds the review
to exact screenshot bytes; acceptance does not certify extracted facts or publish
a benchmark. Popup captures may omit conditions present elsewhere in the flyer,
so provenance keeps `conditions_complete: false`. Full-flyer canvas fallback and
automatic reference population remain subsequent, evaluated phases. Scrollable
popup terms are captured at overlapping native scroll positions, with checksums
for every image. Narrow images retain their actual dimensions; legibility still
requires review. See the
[implementation plan](docs/ITEM_ENRICHMENT_PLAN.md).

Run the capture checks offline after installing Chromium:

```bash
.venv/bin/python -m pytest -q tests/test_enrichment_capture.py
npm run test:capture
```

### CPU extraction evaluation

The separate evaluation tool reads saved captures, runs English/French OCR or a
small local vision model, and saves a report alongside the screenshots. It never
applies prices, quantities, categories or reference choices to the app. Outputs
remain proposals requiring review. Valid JSON and agreement with source text are
not independent accuracy measurements.

For the fast OCR baseline, Tesseract must be installed as a command-line tool.
This setup downloads only the pinned English/French language data (about 5 MB),
leaving system language data unchanged:

```bash
npm run enrichment:setup -- --ocr-only
npm run enrichment:evaluate -- --run RUN_UUID --engine ocr --limit 50 --include-unreviewed
```

Omit `--include-unreviewed` to process only accepted capture reviews. Rejected or
damaged screenshots are always excluded or reported invalid. The explicit flag
allows exploratory evaluation of pending captures; it does not approve their facts.
Results appear under the capture run's `evaluations/<engine>/<settings hash>/`,
with `report.json`, a local `review.html` showing images/results, and progress logs.
An identical rerun reuses checksummed results without calling OCR/the model.
Changes to images, model, prompt, preprocessing or relevant settings invalidate
the corresponding cache. Reports retain run history and original extraction times;
cached times are not the time spent reading a cached result.

Optional vision experiments use the same pinned CPU runtime as weekly analysis
on macOS, Windows and compatible Linux systems. Python 3.12+ is recommended for
safe tar extraction. See the cross-platform setup instructions below:

```bash
.venv/bin/python -m pip install -r requirements-enrichment.txt
npm run enrichment:setup -- --model smol500m
npm run enrichment:evaluate -- --run RUN_UUID --engine vision --model smol500m --limit 3 --include-unreviewed --timeout 90
# Larger comparison candidate; downloads about 2.3 GB of additional model files:
npm run enrichment:setup -- --model qwen2b
npm run enrichment:evaluate -- --run RUN_UUID --engine vision --model qwen2b --image-edge 768 --limit 3 --include-unreviewed --timeout 90
```

Model files are checksum-pinned in ignored `data/state/enrichment-runtime/`.
`--runtime` overrides that folder. Setup and inference share a process lock.
The tool launches its own authenticated loopback server, disables GPU offload for
both model and projector, verifies CPU placement, samples server RSS, and closes
the owned server on completion/cancellation. No existing Ollama service is changed.
`--budget` limits each evaluation run (default 900 seconds); repeated failures
defer remaining work. `--threads` supports 1–4 CPU threads and `--image-edge`
supports 512/768/1024-pixel bounds. The browser is closed before evaluation.

The initial 50-offer pilot produced 47 capture candidates. OCR processed them in
28 seconds. The 500M model needed about 4½ minutes and had eight invalid/truncated
responses plus clear factual mistakes. The 2B model also made errors and consumed
about 5 GB server RSS in small tests. These results do not support automatic
classification/reference population or certify operation on a 4 GB host. Prefer
OCR and review for the next iteration; model outputs remain research evidence.
See the [measured checkpoint](docs/ITEM_ENRICHMENT_PLAN.md#14-authorized-phase-3b-extraction-evaluation).

### Extended API

`GET /api/items` retains its previous contract and parameters. It adds each item's nullable `benchmark`, `facets.comparison`, and `meta.datasets` (freshness and generation). New parameters:

- `benchmark=1`: only items with a product match, including not-comparable matches.
- `comparison`: comma-separated `below_benchmark`, `near_benchmark`, `above_benchmark`, `not_comparable`, `no_benchmark`.
- `benchmark_confidence=high|all`: high is the default in comparison/savings views and excludes conditional/stale/cautionary comparisons. `all` includes explicitly labelled tentative results.
- `sort=benchmark`: increasing signed percent difference; old sorts and the 200-item response cap remain. Offset is clamped to 0–1,000,000,000. The browser requests offset pages to restore more than 200 loaded items.

`GET /api/datasets` reports dataset status, freshness, available refresh capabilities and recent jobs. `POST /api/datasets/{statscan|matcher|flyers}/refresh` accepts only `{"force":false}` and returns 202 with a job ID. `GET /api/jobs/{id}` reports progress/result. Refresh errors use `{error,hint?}` with appropriate 400/401/403/404/429/503 status codes. Operational paths and tokens are never included in public status.

New filters persist through the existing URL/preferences mechanism. Old saved preferences default safely; response caches use generation checks. Cached flyer content may display immediately while benchmark values await a freshness check. Loaded counts and back-navigation remain intact.

### Offline checks

Install test tools once (network required for installation and Chromium, not tests):

```bash
.venv/bin/python -m pip install -r requirements-dev.txt
npx playwright install chromium
```

```bash
.venv/bin/python flyer_ingest.py --selftest
.venv/bin/python -m pytest -q
.venv/bin/python -m ruff check grocery_pipeline tests
.venv/bin/python -m ruff format --check grocery_pipeline tests
npm test
npm run typecheck
npm run lint
npm run format:check
npm run build
npm run test:e2e
```

Tests build isolated temporary SQLite fixtures; they never ingest live flyer data or use the network. E2E checks desktop/mobile filtering, detail/back-navigation, pagination past 200, and background matching. See [architecture](docs/ARCHITECTURE.md), [matching and overrides](docs/MATCHING.md), and [implementation plan/results](docs/PLAN.md).

Adapted from Statistics Canada, *Monthly average retail prices for selected products*, reference month shown with each comparison. This does not constitute an endorsement by Statistics Canada of this product. [Source table 18-10-0245-01](https://www150.statcan.gc.ca/t1/tbl1/en/tv.action?pid=1810024501), [Statistics Canada Open Licence](https://www.statcan.gc.ca/en/terms-conditions/open-licence). Prices are normalized calculations; source values and flags remain in the source database. Flyer images remain third-party content loaded directly from the source's servers.

## Search Statistics Canada prices

Open **Price trends** in the navigation, or follow **Explore Statistics Canada
price trends** from an item comparison. Search the imported monthly retail-price
products by name or package size, press Enter or **Search**, then choose a series.
This searches the existing StatCan price table; it does not search every StatCan
dataset or download new data.

Choose a **Geography** and **Trend year**, inspect months with the chart or keyboard,
and expand **View all monthly values** for the table. Published package sizes are
kept distinct; compatible mass series also support per kg/per lb display. The
latest available average keeps its own reference month when you inspect an older
year. Missing or unusable observations stay gaps, with source values and flags
available in the monthly table. No other region is substituted. Whitehorse and
Yellowknife are labelled city series, not territorial averages.

Search, product, geography, year and result page are bookmarkable. **Clear search**
keeps the selected product. Without an explicit geography, the saved reference
province supplies the default when available, otherwise Canada. Explorer choices
do not change flyer filters or personal comparison mappings. The source explorer
can read `statscan.db` without a flyer or benchmark database. Missing source data
links to Flyers & analysis; visiting this page never starts a refresh.

Monthly averages include promotions and reflect changes in the mix of products
sold. The chart gives historical context and is not an inflation index. Source
quality flags are separate from flyer-match confidence. Release date, reference
month, import time, source links and licence attribution remain available.

New read-only, uncached endpoints:

- `GET /api/statscan/products?q=apples&limit=25&offset=0`: product page, total,
  retained geographies and source metadata. Search is limited to 100 characters;
  the default page size is 25, maximum 100. Offset is bounded to one billion.
- `GET /api/statscan/products/:id?geography=6`: selected product, exact geography,
  complete retained history, latest usable observation and source metadata.
  Omitting geography selects Canada. IDs are source member IDs, not province codes.
  History preserves raw/canonical prices, reference month, flags, comparability
  reasons, vector and coordinate. Invalid input returns 400, unknown members 404,
  unavailable sources 503; an empty loaded source returns an empty catalog.

Supporting panels throughout the app use the same **Show / Hide** treatment, with
native keyboard disclosure behavior. Navigation links, selected filter controls,
primary/secondary actions and destructive actions retain distinct roles. Existing
automatic option saves, explicit price/name saves, confirmation previews and
Watchlist Undo continue to work as before.

## Benchmark units and listing references

Normalized prices now use the matched StatCan series' published basis: per kg for meat, or the actual reference package such as 454 g butter, 2 L milk, or a dozen eggs. Unlinked mass/volume prices display per kg/per L. Original flyer-stated prices and existing per-100 g/per-100 mL API fields remain unchanged; only display values are converted. Both the flyer and benchmark use the same basis, including dollar and percentage differences.

On an item page, **How this price compares** highlights the calculated dollar/percentage difference, with the flyer price beside the dated Statistics Canada average and visible monthly history. Use **Edit item → Comparison → Change reference** to search the available series. A broader category match, such as split chicken breast to Chicken breasts, is approximate. If quantity is missing or ambiguous, enter the quantity covered by the stated offer price; mass, volume and counts cannot be mixed. The lookup shows conversion, reference month, geography, fallback, quality flags and freshness. Missing observations or incompatible quantities show “No comparable benchmark”.

Listing references are stored in a shared namespace in the server database and appear in item details, Browse comparisons, filters and sorting when the source generation and geography are current. Use **×** to remove a reference, or **Reset to suggested reference** to restore the current automatic suggestion. They do not modify source databases or curated matcher seeds. Changed source evidence invalidates stale choices. The app database and browser session must be available to save changes.

`GET /api/items/:id/benchmark?product=<StatCan member ID>&postal=<postal code>` is a read-only lookup returning products, the selected series and an applicable provincial/national observation. `product=none` explicitly selects no benchmark. It remains available when automatic matching has no result; an unloaded StatCan dataset returns 503.


## Personal custom references

Use **More → Your data → Custom references** to open the dedicated `/references`
page and add, edit, search or delete your own
average unit-price estimates. Enter a name, CAD amount, quantity and unit; date,
area and source notes are optional. Your profile can hold up to 100 references.
They are included in personal-data exports and restores.

On an item, choose **Change reference → Custom**, then select a saved entry.
**Manage custom references** opens the library with a return link to that product’s
Comparison tab. The library uses compact Edit/Delete row actions, with confirmation
for deletion. Switching between Custom and Statistics Canada in the picker does
not change the saved reference until you select a product.
Comparisons explicitly identify **Custom · Estimate** or **Statistics Canada**.
Custom values are approximate personal points of reference, not published monthly
averages, and have no fabricated price history. They work without StatCan access.
Weight, volume and count must remain compatible; existing quantity corrections
and assumed-price labels still apply.

Editing an entry updates all your linked items. Deleting it asks for confirmation
and removes their custom comparison without substituting an automatic reference.
**Remove reference**, beside **Change reference**, removes only that item's selection and persists
across reloads. **Reset to suggested reference** restores its automatic suggestion.
Selected reference snapshots and removals are shared listing settings, including
Browse comparison filters. The rest of your Custom library remains private.
Editing or deleting a selected library point updates its linked shared snapshot
when that snapshot still agrees with the previous point. Source databases stay
unchanged.

Custom selection uses a searchable dropdown, like the StatCan picker. Focus the
search to open it, type to filter, use ↑/↓ and Enter to select, and Escape to close
the dropdown while keeping the editor open.

## Print, PDF and email shopping lists

On **Watchlist**, expand **Print and share** using its Show/Hide disclosure.
Choose the current group or all groups; completed items are excluded by default.
Each grocery shows its name, quantity/store, flyer price, expiry and a compact
reference comparison when available. Statistics Canada and Custom sources are
explicit, with concise provenance and necessary offer/availability caveats.
Long descriptions and custom source notes are omitted.

**Print / PDF** opens the browser print dialog; choose **Save as PDF** as the
destination. The printed view hides navigation and editing controls.

**Email list** opens a draft in your configured email app for review and sending.
Use **Copy list** or **Download text** with webmail or long lists; these preserve
the complete checklist when it exceeds email-link limits. PDFs can be attached
manually. No SMTP configuration is needed.

## Price context and province selection

Statistics Canada data is a historical point of reference, never an offer or retailer listing. The item page shows one comparison panel with the normalized flyer price, the dated StatCan average, the dollar/percentage difference and a twelve-month trend. The dashed chart line represents this flyer’s price; the solid line is the monthly retail average. Missing months remain gaps.

Expand **Average prices for…** on the browse page, or select a **Reference province** on the item page. The browse header separately identifies the available flyer location. This changes the average and trend region without filtering out stores; postal/store location filters remain separate. Choices persist on this device and in `province=ON` (or another province code, or `CA`) URLs. An unavailable provincial value explicitly falls back to Canada for both the reference price and its history.

**Change reference** opens a quick search with keyboard support (↑/↓, Enter, Escape). Selecting a series saves the preference without a confirmation form. Quantity corrections, product relationship details, source methodology, flyer descriptions, other-store prices and label evidence are expandable. Reference data never appears among other-store offers. Personal choices still affect display rather than the server’s shared filters/sorting.

The read-only lookup endpoint also accepts `province`, returns `history` for the displayed geography, and validates province codes. `/api/items` accepts the same independent reference-region parameter. Existing price fields and query parameters remain supported.


## Interactive annual trends and weight units

The monthly trend now shows January–December for a selected year. Select a month by hovering/tapping the plot, clicking its month label, or focusing the chart and pressing ←/→, Home or End. The readout shows that month's reference price, source flags and the difference from this flyer's price. All twelve months remain visible; missing prices break the line and future reference months say “Not published yet”. The year selector uses the full available history for the displayed geography, up to the reference period applicable to the flyer. Changing the chart year does not change the latest-reference price card.

For weight-based series, **per kg / per lb** controls change the comparison cards, dollar difference, chart and monthly table together. The source series unit remains available for fixed-package series. Percent differences stay the same because both prices use the same conversion.

Weight and price conversions run in opposite directions. One pound is exactly 0.45359237 kg, so **$/kg = $/lb ÷ 0.45359237** and **$/lb = $/kg × 0.45359237**. Thus **$4.98/lb ≈ $10.98/kg**, and $10.98/kg rounds back to $4.98/lb. The number 2.20462 is the pounds-per-kilogram factor; it must be multiplied by the original per-pound price. Web calculations retain full precision until display. The ingest's legacy 453.592 g/lb factor is preserved for compatibility; its sub-part-per-million difference does not explain a $2.20/kg result.

Under **Edit item → Price & size**, choose **Per lb, kg, or another unit** and set **Priced per** to **Pound (lb)** for a flyer quoting $4.98/lb. This uses a quantity of **1 lb**. When a reliable quantity is already stored, **Use the flyer’s size or rate** keeps it in both the editor and the comparison. Choose **For the whole package** when correcting the total weight or count covered by the stated price. Explicit package/per-unit choices are now saved, including a package quantity of 1. Entering 4.98 as the quantity in lb means $4.98 for 4.98 lb, which yields $2.20/kg. The flyer comparison card now shows the entered price and quantity alongside the calculated result. Save the corrected basis to update the device’s existing preference.

## Deal watchlist

Open **Watchlist** to organize saved flyer products into reusable groups, check off
purchases, and review current offers. Existing saved cart/list data is retained.
See **Deal watchlist and location workflow (November 2026)** below for matching,
location updates, persistence and management details. Detailed market-reference
comparisons remain available by opening each product.

The price-details editor defaults to **Use the flyer’s size or rate** when reliable stored quantity evidence exists. Otherwise it defaults to **Per lb, kg, or another unit**. Existing saved package choices remain intact.

Per-unit comparison defaults now use **one selected unit** when there is no reliable stored
unit price, so the price card, chart, differences and saved reference calculate immediately.
Explicit source rate labels such as `/lb` initialize the unit selector. Default assumptions
are labelled; reliable stored package calculations stay in use until explicitly overridden.
An empty package quantity remains incomplete, and incompatible source/reference dimensions
remain unavailable with an explanation. Previously saved empty-quantity references are
recalculated and repaired when the item is opened.

For weight prices without an explicit flyer rate or saved choice, **Priced per** defaults
to **Pound (lb)**. Stated flyer units and saved choices take precedence; comparisons still
normalize to the benchmark unit.


## Everyday shopping improvements

The browse header is compact, and monthly-average settings, comparison filters,
conversion evidence and update administration are expandable. Product details have a labelled
**Add to watchlist** button; cards retain the compact cart toggle with visible feedback. Assumed
pricing units are explicitly marked as estimates and remain labelled after saving/reloading.

Name sorting puts named, priced offers first and keeps incomplete/image-only offers available.
The Groceries filter also applies narrow, version-controlled wording exclusions from
`data/curated/browse-exclusions.json` (for example rice cookers and cookware). These rules do
not rewrite source categories or quantities; `food=0` includes the excluded offers. Uncertain
items are not silently treated as non-food. Cross-store comparisons retain decisive qualifiers
such as fat percentages, organic/lactose-free wording and meat cuts; other-offer links retain
postal/reference-province context. Always check brand and size.

Flyer browsing does not depend on the optional dataset administration endpoint. Loading more
results requests only the additional page within the existing 200-item API cap. If the dataset
generation changes between pages, the view reloads consistently. Cached comparisons stay
hidden until refreshed; browsing and administration still observe external data changes.


## Backend data flow and weekly history

See [Backend pipeline, retrieval and weekly history](docs/DATA_PIPELINE.md) for
storage ownership, ingestion transactions, API reads, database-backed personal persistence,
and an additive weekly history proposal. Flyer storage currently retains old
flyers by default but overwrites revisions; it is not a complete price history.
The proposed history tables and cart identity migration are not implemented.

Flipp sometimes republishes an edition with new flyer and item IDs. Browse,
search suggestions and offer comparisons show one copy when the store, edition,
dates, locations, product facts, page position and all offer terms agree. Changed
terms or incomplete evidence stay separate. A shared correction takes priority
when the effective values agree; conflicting corrections remain separate. Both
source records and their item links stay available for saved watchlist entries.
Flyers & analysis continues to count retained source records.

Browse, Watchlist, Price trends and Flyers & analysis share one main navigation
bar across all pages. More contains Your data, Settings and How it works; phones
use Menu for secondary destinations while keeping Browse and Watchlist visible.
The cart explicitly marks expired offers from older flyers, upcoming offers,
missing source rows and unverified availability. These offers stay saved but do
not contribute to estimated totals. A still-valid multiweek offer remains active.

### Correct an item’s category and price options

On an item page, open **Edit item → Category** and choose a category.
Changes save automatically and apply to everyone; a confirmation appears after saving.
Choose **Automatic** to restore the ingest suggestion. Manual labels appear in browsing,
filters and the cart. Corrections are specific to the source item and flyer dates.

Shared editing uses the existing protected refresh access: run `npm run dev:local`
(or `npm run start:local`) for local editing, or configure token-based refresh access
for a remote server. In token mode, enter the editing token and press Enter or leave
the token field to finish saving. Tokens are not persisted in browser storage.

Under **Edit item → Price & size**, price mode, quantity and unit changes save automatically
after a short pause. Reference relationship changes also autosave. These comparison
preferences remain personal to this browser’s database profile. Incomplete quantities are not saved;
notifications distinguish saved changes from validation or storage errors.

## Deal watchlist and location workflow (November 2026)

**Watchlist** replaces the cart interface at `/plan`. The existing data format and
key are retained in the personal database: existing browser groups, quantities,
completed items and generic needs are imported automatically once. Old price-watch rules remain stored. Save or
unsave a flyer with its bookmark button; new saves go into the selected group.
Create groups under **New group**, rename or reorder them under **Group settings**, and move items
with the group selector on each row. Deleting a group moves its items into the first
remaining group; removing an individual item offers Undo. Checkmarks persist until
unchecked, including across flyer refreshes.

Current offers are checked on opening a group, window focus, source changes and
every five minutes. Automatic new-flyer matching requires identical normalized
name, nonempty brand, store, known storage, reliable quantity evidence, description
and offer terms. An expired saved offer remains the baseline; a matching new offer
is displayed separately without overwriting it. Price differences compare the same
stated offer against that baseline, not a complete historical price series. Other
search results require **Use this deal** and are explicitly labelled alternatives.
Unknown, expired and upcoming deals remain saved. Failed checks show saved copies
with unverified availability. Detailed StatCan comparisons remain on item pages;
checkout totals and store subtotals are no longer the watchlist's main interface.

**Update flyers or change location** opens **Flyers & analysis** at `/data`.
Use **Change location** to open Settings, enter a Canadian postal code and choose
**Save location**. Saving updates browsing preferences without starting a download.
Return to Flyers & analysis and choose **Refresh flyers** to start the protected
worker. No street address is necessary. With no preferred postal code, refresh
retains the existing server-configured location behavior. Your watchlist stays saved.

The protected flyer refresh endpoint now additionally accepts `postal` (normalized
Canadian postal code). It overrides `FLYER_LOCATIONS` only for that worker process;
server defaults, external schedules and the ingest CLI remain unchanged. Existing
requests with only `force` still refresh server-configured locations. Explicit
flyer opt-in and local/token authorization remain required. A supplied postal code
does not require configured default locations; requests without one still do. Requests for a different location cannot silently attach to an existing
flyer job; wait for that job to finish and retry. No live ingest is required by the
offline test suite.


### Watchlist interaction refinements

When multiple groups exist, **Save to…** on a flyer card or item page saves directly
into the chosen group and opens that group when you visit Watchlist. The bookmark
button still saves to the selected group in one click. Selecting the same group
again keeps the existing quantity and checkmark.

Watchlist rows show quantity, unit, group and removal controls directly. Open the
product name to edit its flyer details; **Compare other offers** selects a replacement. **Search for deals**
has been removed. Product search applies with Enter or the Search button.

Watchlist pricing uses the latest saved source row and the exact item's personal
price-detail edits when available. It recalculates from the price and quantity,
independently of cached StatCan observations. Corrections are specific to the same
item evidence; they are not copied to different flyer listings. **Price breakdown**
shows the offer's price/size, calculated unit price, requested quantity and estimated
cost, including whole-package rounding. Conditional or incompatible calculations
show an explanation. Expired/unverified prices are labelled saved-price estimates.
Info icons explain price checking, estimates and groups. **Check prices** checks
already-ingested flyers; Flyers & analysis downloads new flyers.


### Flyer suggestions in both search fields

**Add a grocery** now searches current flyer items. Choose a suggestion to save the
exact offer (including its store, price and source identity) into the selected
group. Existing selections are not duplicated. **Add item** or Enter without a
highlighted suggestion still saves a grocery without linking an offer.

**Search products** uses the same dropdown. Select an offer to open its details,
or press Enter/Search to apply the full Browse search. Arrow keys highlight offers,
Enter selects the highlighted offer, and Escape dismisses the list. Browse URL,
filters and back navigation remain intact.

Both fields reuse `/api/items`, `loadItems` and `useFlyerResults`, including cached
responses, cancellation, source generation checks, loading/error handling and
focus/dataset refresh events. Suggestions wait 250 ms after typing and show up to
eight offers. An open list also refreshes every five minutes. Stale results from an
older query are withheld. Watchlist suggestions use the saved flyer location and
reference province; header suggestions also honor the current Browse filters.
Saved price-detail corrections appear with the corresponding exact item evidence.

### Narrow the Browse grid

Use **Filter flyer products** below the Browse heading to narrow the displayed
flyer products by name (the existing search also recognizes brands). Press Enter
or **Filter** to apply it, and **Clear** to remove it. Category, store, location,
reference province and sorting remain selected. The header’s **Search products**
dropdown remains available for opening an individual offer.

### Correct a flyer item’s price

On an item page, open **Edit item** beside the watchlist button and use **Flyer price**, enter
an amount; valid changes save automatically after a short pause. Like shared category corrections, the change
applies to everyone for that exact flyer listing. Prices accept positive amounts
up to $100,000 with at most two decimal places. Use **Restore source price** to
remove a correction. Source price, offer terms and quantity evidence are retained.

Corrected prices are labelled **edited** in Browse and watchlists. Reliable unit
prices, sorting, watchlist estimates and existing comparable market references
recalculate using the corrected amount. Uncertain quantities remain uncomparable.
Personal quantity/reference selections on this device carry forward when you edit
or restore the same listing’s price; their cached comparisons are recalculated.
Corrections do not transfer to another flyer or changed source-price evidence.

Shared editing uses the same local/token protection as category editing. The web
connection stays read-only; `grocery_pipeline.prices` locks and atomically publishes
`data/curated/item-prices.json` (override with `FLYER_PRICE_OVERRIDES`). The source
and benchmark databases are unchanged. Keep this seed with the deployment to retain
corrections. Refreshing unchanged flyers preserves them; a revised source price or
quantity invalidates the old correction rather than applying it blindly.

`GET /api/items/:id/price` returns `{item, mode}`. Protected `PUT` accepts
`{price, key, expected}`: price is a valid amount or null to restore, key is the
returned `price_key`, and expected is the previous manual price or null. Conflicting
edits return 409. Item APIs add `source_price`, `source_price_display`, `price_key`
and `price_basis` (`source|manual|analysis`); `price` and calculated unit prices reflect the
applicable correction. Price-seed revisions participate in cache invalidation.


### One place to edit an item

Use the pencil-labelled **Edit item** action on the **Overview** tab. Under
**Price & size**, edit the name, description and explicit flyer quantity, with Store shown from the source retailer,
then choose **Save product details**. Choose whether the quantity describes a
package or the advertised price per unit. Shared flyer details, price and category
corrections, comparison settings and reference choices apply to this listing
throughout the application.
The shared **Flyer details** section includes the price and preloads the listing's
available fields, including an unambiguous recorded package size or rate. When
the listing lacks a description, verified capture text can be opened separately.
**Close** or Escape closes the panel and returns focus to its trigger.
Arrow keys navigate the tabs. Editing preserves the Browse back destination.

**Change reference** opens the Comparison editor directly. It includes the reference
product, region and relationship, along with the action to remove the reference.
Profile-backed edits show Saving… followed by a brief Saved confirmation only
after the server acknowledges them. Save errors stay visible with recovery actions.
Price edits autosave after 600 ms or on leaving the field; invalid values stay in
the editor with an explanation. Restore source price remains an explicit action.

**How this price compares** starts with the reference, the two prices and their
calculated difference. Open **View monthly price history** for the chart and
weight display units, or **About this reference & calculation** for the source
series and conversion. Open a watchlist product by its name to access the same
item page and editor.

**Change history** shows when each manual or AI change was saved and the previous
and new values. Choose **Delete entry** or **Clear history** to remove entries
from this timeline while retaining the active corrections and saved AI evidence.
New changes can appear after a clear. Legacy price and category events are
retained in their seed files and hidden from the product timeline when deleted.

The worker stores shared product details and their history in
`PIPELINE_STATE_DIR/product-details.json`. Include it in backups with the price
and category correction seeds. The web app reads corrections alongside the
original flyer. Source revisions invalidate stale overlays. The protected
`PATCH /api/items/:id/details` saves `{key, revision, fields}` using the item’s
returned `product_correction.identity` and `product_correction.revision`.
The protected `DELETE` route accepts `{key, event}` with an event ID or a
`through:<timestamp>` cutoff for the listed history.

### Data overview and group settings

**Flyers & analysis** separates **Update & analyze**, **Stored data**, and
**Sources & tools**. Use
the visible **Flyer fetch groups** and **Monthly-average import groups** to
review individual or selected groups, or clear a source directly. A single confirmation covers the
source records and their dependent comparisons. Each group uses the fetch/import
ID recorded at ingestion and the comparisons' retained source provenance, even
when matching finishes later. Group rows show retained records and dependent
comparison counts; the confirmation includes archived copies. **Delete group →
Delete entire group** removes the group together. Optional sections use explicit
**Show / Hide** labels, with compact spacing and newest fetches first.
**Calculated comparisons · advanced**
keeps independent cache deletion available. Storage and comparison coverage have
their own disclosure below the source sections. The overview shows saved item
counts, database storage and recent updates. Storage includes database files and write
journals, excluding images, raw downloads and logs. Update bars show offers
processed per run, including repeated offers; they are not a price history or a
storage growth chart. Source details and protected reference refresh actions are
expandable below the overview.

In Watchlist, **Group settings** opens a panel beneath the group heading. Rename
automatically, reorder groups, reset checkmarks or delete a group while
keeping its items. The currently displayed offer is dimmed and labelled
**Selected** under **Compare other offers**.

### Delete an update and its data

In **Flyers & analysis → Recent flyer updates**, use **Delete** beside an update. Review
the remaining offers and empty flyers that still belong to it, then choose
**Delete update and data**. The original bar shows processed offers, while the
preview shows what is actually left to remove. Offers saved by a newer update
stay. A history-only update removes just its entry.

**Calculated comparisons · advanced → Saved comparison updates** shows product links, regional comparison records
and archived products for each matching update, with the same Delete workflow.
**Results by region** expands the comparison-status breakdown. Removing
comparisons keeps source flyer prices, monthly averages and personal watchlists.
Use **Rebuild comparisons** to rebuild deleted comparisons when needed.

Dataset deletions require protected editing access and save a full database backup
before removal, including a matcher backup when a cascade changes it. Removed flyer items may lose their product pages and verified
availability, but saved watchlist entries remain. Backups are retained under
`PIPELINE_STATE_DIR/cleanup-backups` and use additional disk space. After deletion, database files are compacted and the flyer write journal is truncated so the displayed storage reflects reclaimed space.
Each dataset also has **Clear all** with a preview covering records beyond the recent-update list.

**About the data** explains matching and the three parts of the storage breakdown.
Matching links a flyer item to a monthly-average product; a comparable price also
needs a clear quantity and an available reference value.

Select several flyer, monthly-average or comparison updates with their checkboxes, or use
**Select all shown**, then **Delete selected**. Review the combined counts and
confirm once. Each section deletes its selected updates together with one backup;
unselected entries remain. Single-entry Delete still works. Normal one-by-one
deletion no longer shares the five-request refresh limit or counts preview and
confirmation against the same small bucket.


Database space is reclaimed automatically after each successful deletion. There
are no manual Reclaim space buttons. If an open reader delays flyer WAL cleanup,
a detached worker retries automatically and Flyers & analysis displays the pending
cleanup state. Cleanup status/attempts are recorded in
`PIPELINE_STATE_DIR/storage-cleanup.json`; it does not change ingestion schedules.
Empty database files retain schema overhead. Recovery backups remain separately
listed and take additional space; deleting source data does not permanently
remove its recovery copies.


### Monthly averages, backups and downloads

**Monthly averages** shows the observations still owned by each import and their
month range. Historical processed counts can be larger because newer imports may
have replaced observations. Delete one import, select several, or clear the full
dataset. Newer observations survive selected-import deletion. Dependent product links, regional comparison records, archived copies and empty
comparison-update entries are removed automatically. Comparisons using newer
retained observations stay stored; source-generation checks still suppress stale
calculations until matching runs again. A later source refresh can restore
removed observations, and **Rebuild comparisons** rebuilds comparisons.

**Recovery backups** and **Source downloads** show file counts, sizes and dates.
Each supports individual, selected and full removal with a preview and confirmation.
Deleting a dataset creates a recovery backup; deleting a backup or download is
permanent and does not create another backup. Downloads can be removed without
removing imported observations. Only recognized app-owned files are listed;
curated seeds, logs and personal watchlists are separate. Empty database schemas
still occupy some space, and retained backups have their own storage total.


### Location update feedback

Settings has one **Location** section. **Save location** validates and saves your
browsing preference independently of refresh availability. The sole operational
flyer refresh form lives in **Flyers & analysis → Update flyers**. The badge
distinguishes queued/running updates, **Update applied**, updates with errors and
failures. The main **Browse** navigation retains location and filters. Unavailable
refresh controls show the server's setup reason.


### Cascading source deletion

The protected cleanup worker includes both source and comparison evidence in one
preview fingerprint. It acquires the source writer lock before the matcher lock,
rejects stale previews, and preserves offers/observations owned by newer updates.
Flyer dependencies use stable source flyer/item identities and match keys rather
than treating a reused SQLite row ID as the same offer. Monthly dependencies use
product, geography and reference month; removing the last observation for a product
also removes its links. An affected item's entire cached comparison set is removed,
including its regional copies. Empty affected build entries are hidden with removal
markers so earlier calculations cannot become current accidentally.

Each dataset retains its existing writer. Derived deletions publish before source
removal; this is ordered publication across separate databases, not a distributed
transaction. If source removal then fails, source facts remain and some rebuildable
comparisons may already be gone. Review again and use Rebuild comparisons if needed.
No source deletion can leave newly dangling live comparisons. Browser watchlists,
personal choices, curated seeds, downloaded archives and recovery copies remain
independently managed.


### Paged data history

Flyers & analysis displays three entries per page in flyer groups, monthly imports,
comparison updates, backups and downloads. Previous/Next controls show the item
range and page count. Complete retained update history is available, including
groups older than the eight-entry summary. Selection applies to the visible page
and clears when changing pages; Clear all still covers the entire source. Deleting
the final entry on a page returns to the last available page. File lists start
collapsed under Browse files, with file counts and Delete all still visible.
The status API adds `overview.history` (`flyers`, `statscan`, `matcher`) while
keeping the legacy update arrays limited to eight entries. Pagination renders
these metadata arrays locally; source/database records remain server-owned.

## Run weekly OCR + local model analysis

Open **Flyers & analysis → Analyze weekly flyer offers**, then select
**Start analysis**. Weekly and individual item analysis use the same worker:
open the original offer, capture its title/text and screenshots, run English/French
OCR, extract details with a small local model, verify the reference family against
the current catalog, and apply only corroborated fields. Weekly analysis covers
eligible offers in Produce, Meat and poultry, Seafood, Dairy and eggs, and
Canned and jarred whose own dates and parent flyer dates are active now.
Expired, upcoming and undated offers are excluded from weekly and individual
analysis, even when they appear in Browse’s shopping-week grouping. Saved
category corrections determine eligibility. Promotion text, page labels, unsupported links and unpriced
annotations are skipped. Missing prices remain eligible for extraction.

Analysis uses CPU text inference and closes Chromium before loading the model.
`ENRICHMENT_TEXT_MODEL=auto` prefers the installed Qwen 2B model, otherwise uses
Smol 500M. Set `qwen2b` or `smol500m` explicitly to select one. Checksums are
verified before use; analysis never downloads a model. To install the 2B option,
run `npm run enrichment:setup -- --model qwen2b`. Both models can make mistakes;
identity, category, quantity, price and source evidence checks remain mandatory.
The app stays available while analysis runs.

Analysis is optional and covers eligible offers across all stored locations, not
only the postal code most recently refreshed. You can analyze already stored
offers without downloading again. After fetching more offers in the same week,
use Restart for a fresh snapshot; Resume retains the existing snapshot.

The page polls progress every two seconds and shows processed/passed/flagged/failed
counts, estimated remaining time and the latest 30 meaningful events. Progress names
the product and store being processed, with a link that opens the item in another
tab. **Cancel analysis** stops the job's owned browser/OCR/model operations; completed
results remain saved. The page shows **Cancelling…** until the worker confirms it,
then **Resume analysis**. Cancellation errors never imply the job has stopped.

**Download results & log** is a compact summary of extracted fields, checks and
activity. It omits repeated counters/settings/hashes and raw OCR from log events.
**Results & downloads → Download evidence (larger)** retains the original diagnostic
payload, including raw OCR and source fingerprints. Verified details are saved to
the shared offer overlay; ambiguous quantities, unsupported changes and conflicting
prices remain for review. Weekly processing preserves manual product edits and
reference selections. **Analyze again** on an individual item explicitly replaces
supported fields from original flyer evidence. It keeps any edits made after the
run started and retains unsupported fields. If an eligible grocery offer is
verified as non-food, explicit reanalysis removes its grocery reference. Offers
classified outside the five supported categories cannot start or resume analysis. Evidence checks are not an
independent accuracy measurement.

Each parameter uses its own evidence checks. A specific electronic identity in
the verified title and OCR takes precedence over a conflicting model category;
French accents omitted by OCR do not prevent that verification. The original
model values and correction reasons remain visible. An exact nominal package fit
can support reference replacement even when the generic StatCan relationship is
labelled approximate. Uncertain quantities or purchase terms stay flagged and do
not block a separately verified non-food reference removal.

Use `npm run dev:local` or `start:local` for local authorization. Remote persistent
hosts require the existing refresh-token setup. The optional dependencies/runtime
must already be installed; clicking the button does not download models:

```bash
.venv/bin/pip install -r requirements-enrichment.txt
brew install tesseract
npx playwright install chromium
npm run enrichment:setup
```

The installer selects a verified CPU package for macOS, Windows or Linux
(x64 or ARM64). Successful, intact captures and
extractions are reused. Weekly analysis has no automatic session time limit: it continues until eligible
offers are processed or you click Cancel analysis. Reopening Flyers & analysis reconnects
to its background progress. Completed work can be resumed after cancellation or a
worker interruption. The old `ENRICHMENT_SESSION_SECONDS` setting is ignored.
`ENRICHMENT_RUNTIME_DIR` defaults to `PIPELINE_STATE_DIR/enrichment-runtime`.
Results, per-item files and full logs are in `PIPELINE_STATE_DIR/enrichment/`;
background job metadata/logs use its existing `jobs/` directory. The weekly snapshot
is invalidated when source fingerprints, week, selected model, runtime/OCR or
prompt change. Use **Restart analysis** for older produce-only runs; previous
evidence and history remain saved.

A three-offer saved-image smoke test took 11.926 seconds including OCR/model startup,
with 1.06 GiB peak sampled model-server RSS on the development M1 Max (32 GiB RAM).
The model still made factual errors. This is not a 4–8 GiB whole-app measurement
or a full-week runtime guarantee. The earlier development inventory contained
8,076 weekly offers before the produce-only restriction. This is not a current
offer count; runtime depends on the number of eligible offers and
screenshot time. The background worker preserves progress and runs continuously; it does not impose
an automatic 15-minute pause. The separate evaluation pilot retains its explicit
`--budget` option.

### CPU setup on macOS, Windows and Linux

No GPU is required. The app starts its own loopback-only llama.cpp server with
GPU layers and operation/projector offload disabled. Weekly extraction sends OCR
text only, with no vision projector. Setup downloads platform-specific packages
from the [pinned official b12359 release](https://github.com/ggml-org/llama.cpp/releases/tag/b12359),
verifying their recorded SHA-256 digests and executable version. Existing Apple
Silicon installations remain usable without reinstalling or losing Resume caches.

Install Node.js, Python 3.12+, and [Tesseract for your OS](https://tesseract-ocr.github.io/tessdoc/Installation.html).
On macOS, use `brew install tesseract`; on Debian/Ubuntu, use
`sudo apt install tesseract-ocr`. On Windows, follow Tesseract's linked Windows
installation instructions and either add its installation folder to PATH or set
`ENRICHMENT_TESSERACT="C:/Program Files/Tesseract-OCR/tesseract.exe"` in `.env.local`.
The setup command installs pinned English/French language data separately.
The Python requirements include [IANA timezone data](https://docs.python.org/3/library/zoneinfo.html#data-sources)
for weekly Eastern-time selection on Windows, where a system timezone database
is usually unavailable.

For macOS/Linux:

```bash
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt -r requirements-enrichment.txt
npx playwright install chromium
npm run enrichment:setup
```

For Windows PowerShell:

```powershell
py -3 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt -r requirements-enrichment.txt
npx playwright install chromium
npm run enrichment:setup
```

Linux hosts may also need Playwright's system libraries; follow
`npx playwright install-deps chromium` if browser startup reports missing libraries.
The npm enrichment commands load `.env.local`, select `.venv/Scripts/python.exe`
on Windows or `.venv/bin/python` on Unix, and enable UTF-8 text handling. An explicit
`PIPELINE_PYTHON` executable path takes precedence, including paths with spaces.
Python commands run directly outside the npm launcher still require exported
environment variables; Python does not load dotenv files itself.

For a different architecture or incompatible Linux system libraries (for example,
musl-based distributions), build a CPU server from the pinned b12359 source using
the [upstream build instructions](https://github.com/ggml-org/llama.cpp/blob/b12359/docs/build.md).
Disable Metal/CUDA/Vulkan when configuring a CPU build. Set
`ENRICHMENT_LLAMA_SERVER` to its executable path, then run `npm run enrichment:setup`.
This checks the version and records the local binary's hash; inference still
requires verified CPU placement. This is a local executable, not a remote LLM URL.
Prebuilt availability does not guarantee compatibility with every OS release or
CPU instruction set. Windows/Linux package and lifecycle tests are simulated;
native execution has been measured on the development Mac only.

Optional settings in `.env.local` (also export them for direct Python CLI use):

```dotenv
ENRICHMENT_INFERENCE_SECONDS=180
ENRICHMENT_STARTUP_SECONDS=180
ENRICHMENT_THREADS=2
# ENRICHMENT_TESSERACT=/absolute/path/to/tesseract
# ENRICHMENT_LLAMA_SERVER=/absolute/path/to/llama-server
```

Inference allows 30–600 seconds per offer; startup allows 15–600 seconds; model
threads allow 1–4. These are individual operation limits, not a session deadline.
A timed-out model server is closed before another offer is processed, preventing
abandoned work from backing up its queue. The item is logged as timed out and
analysis continues; **Resume analysis** retries failed offers using saved capture
and OCR evidence. Ordinary OCR, extraction, validation and transport failures
are recorded per offer and never stop the run just because several occur in a
row. The log explicitly says processing is continuing. A completed run with
failed offers remains resumable. Critical worker failures—such as a CPU model
that cannot start safely, a broken capture worker, exhausted memory/process
resources, or unavailable storage—stop with a specific, sanitized explanation.
Failure messages no longer assume missing dependencies.
The optional `psutil` dependency provides portable process-memory measurements;
unavailable measurements are reported as unknown, not zero.


### Item origin and history

Cards show **AI extracted** (purple) only after completed extraction, and
**Manual price** (amber) next to an overridden price. Manual categories keep their
amber category tag. Imported values, keyword-rule classifications and failed or
unfinished AI attempts have no origin badge. Rules are existing keyword heuristics,
independent of OCR/LLM. AI extracted means suggested details were read; it does not
claim independent verification or approval.

On an item page, the **AI analysis** tab shows applied changes and details that
need review. **AI results & activity** keeps suggested details and the
collapsed timestamped activity list. **Clear activity** clears the currently listed
events after confirmation; it keeps current corrections, extracted suggestions,
caches and raw run evidence. New events can appear afterward, including during
analysis. Clearing works without model assets. Hidden manual events are recorded
in the item's audit sidecar; the correction seed files stay unchanged.
**Suggested details** shows the verified title and price, original model title
when it differs, a collapsible OCR excerpt, and purchase-condition decisions.
Excluded validity dates show how often the model reported them. Explicit item
analysis also asks the pinned local model to classify the verified product name
against a short compatible StatCan catalog list. The matcher selects the series
using the offer's explicit basis, including package-size ties such as the 10 lb
potato bag and the 4.54 kg StatCan series.

**Use source price** appears beside the item actions when its price was manually
changed. It reuses the protected price-reset endpoint and preserves personal
comparison preferences. **Analyze item** / **Analyze again** runs capture, OCR,
the CPU model and validation for that one offer in any category, even if its flyer has
expired. The section shows current progress and offers Cancel and Resume. Item
snapshots live in `PIPELINE_STATE_DIR/enrichment/item-runs/<item-id>/`; they do not
replace weekly snapshots or downloads. Item and weekly runs share one worker/CPU
slot. A blocking run has a link to its controls. Item actions use the existing
local/token authorization and do not save tokens in browser storage. Explicit
item analysis saves corroborated product details and can correct a recorded
quantity or add the verified description. A conflicting price requires a recent
capture and confirmed purchase terms. Explicit reanalysis replaces only supported
fields and preserves edits made after the run started.
The automatic comparison can use the model-confirmed StatCan family when the
matcher identifies a compatible series and the current catalog supports it.
Shared reference selections take precedence during weekly processing. Explicit
reanalysis can replace them after verification; removed references stay removed
until a supported replacement is ready. **What changed** and **Change history**
show saved updates. Weekly analysis uses the same verified application stages.

Automatic classification and OCR/LLM extraction can be inaccurate or wrong. The app
keeps the explanation in the weekly action’s information control and in item evidence. Passing
schema/evidence checks does not establish category accuracy or approve a match.
Automatic audit files live in `PIPELINE_STATE_DIR/enrichment/item-history/` and
are matched against current offer identity, source hash and source price. Changed
source versions are archived. Manual edit history is committed atomically in the
existing category/price seed files. Cached browse responses withhold extraction
metadata until a fresh response verifies it; optional history files never gate
source browsing. A stopped worker cannot keep an item labelled as working.


### Start, resume and restart

The analysis controls have distinct labels and colors: **Start analysis** (teal),
**Resume analysis** (blue), **Cancel analysis** (red), and **Restart analysis**
(amber). Cancel an active run and wait for confirmation before restarting.
Resume reuses its saved screenshots/OCR/extraction. Restart creates a fresh run,
recaptures eligible item pages and repeats OCR/model extraction, preserving prior
run directories and item history. Resume rejects changed weekly source/policy
settings rather than silently mixing different runs. Older saved runs should use
Restart after this policy update. The legacy empty POST still resumes matching
saved state for existing callers; the app sends explicit lifecycle actions.

**Results & downloads** below progress contains both downloads. The main controls
remain focused on running/stopping analysis. Progress includes skipped-entry counts
and a **View original Flipp item** link for the current product. Captures always
come from the exact stored HTTPS `/item/<source-id>...` link, with matching live
item/flyer/title/merchant/price/dates; there is no full-flyer-page or cutout fallback.
A shared versioned policy in `data/curated/extraction-policy.json` checks both the
weekly inventory and live item dialog. Display types are treated conservatively:
some annotation-style entries are genuine priced products, so the policy does not
blanket-reject them or all missing prices. These are conservative selection rules,
not a guarantee that every possible promotion is recognized; proposals still need
review. Skipped entries and reasons are included in the compact result export.


### Browse comparisons and origin colors

Browse comparisons show the percentage above/below the StatCan average and name
the reference product, with geography, month and match confidence. Paired
horizontal bars compare the flyer and reference prices on a shared scale, with
numeric amounts and a single comparison-unit caption instead of repeated unit
phrases. The same chart is available on item pages.
Teal indicates below average, amber above average, and blue the near-average band;
the words and percentage retain the actual direction. Generic StatCan
estimate/reference suffixes are omitted. The item page highlights the selected
product and links directly to its product/geography selection on Statistics
Canada; source attribution and the app's price-history link remain available.

Browse shows a reference preview when the matched product
has current StatCan data but no stored numeric comparison is available. It uses
the same calculation and default pricing unit as the item view, including a visible
**Assuming $… per …** label. For example, item 97490's $0.99 squash
listing has no stored quantity; its item view assumes a per-pound rate for the
estimate. The preview does not approve a package size or change source quantities,
benchmark records, comparison-filter membership or SQL facets. Ambiguous and
conditional offers do not receive automatic previews. Personal references/removals
still take precedence; stale generations and mismatched areas remain withheld.
Cached previews are hidden until current data is retrieved.

Origin labels use **purple** for completed **AI extracted** suggestions and
**amber** for **Manual price** / manual category corrections. Imported values and
keyword rules have no origin badge. Attempt outcomes stay in the item's activity;
AI suggestions remain separate from live values and require review.

If an item's analysis fails before OCR, **AI results & activity** explains the
capture problem (for example, an obscured popup, changed listing or loading
timeout). It states when OCR/AI did not run. Capture waits briefly for temporary
obstructions to clear, but continues rejecting persistent overlays, incomplete
terms and mismatched offers. Use **Resume analysis** to retry a failed capture;
this does not change the source price or automatically apply suggestions.


### Reference fallback after analysis

For an analyzed Produce offer, comparison defaults prefer an existing **Statistics
Canada** product match. Without one, Browse and the item page try your current
**Custom** library. A unique match must have a compatible product identity and
known units. Curated
French aliases recognize equivalent bilingual titles such as **AIL BIOLOGIQUE |
ORGANIC GARLIC**. All pipe-separated parts must identify the same product. A
specific Organic Garlic reference wins; otherwise a general Garlic reference can
be used with an explicit organic-versus-general approximation note. Organic
status is never inferred for a general offer; dried/roasted/frozen conflicts,
alternative products and tied matches still remain empty. Analysis must have
completed validation against the current verified source, with the Produce
category agreeing. Reference identity uses that verified flyer title, so a model
mistake such as reading the merchant name does not replace it. For new runs, a mistaken product name is corrected only when the verified source
title is also present in OCR. The original model fields stay in the run evidence,
and the proposal explains evidence-based corrections. Duplicate conditions and
OCR-confirmed validity-date-only entries are removed; purchase restrictions stay
subject to validation. Category conflicts still block reference fallback.
A missing quantity may still allow a product reference. A numeric Custom
comparison requires a reliable flyer quantity or an explicit personal input.
An item run can supply a corroborated quantity for that comparison.

The item page labels this **Automatic Custom reference**. It remains a personal,
approximate estimate. A saved selection stays active until you edit it or **Analyze
again** verifies a compatible Statistics Canada replacement for that offer and
area. **Change history** shows the previous and new reference and other saved
changes. Reference entries are visible to the profile that made the request.
Manual item edits are recorded when saved, including personal comparison
settings changed from the item editor. Refreshing a cached comparison does
not create a history entry.
**AI analysis** shows the run steps, model output, flyer evidence, and validation
decisions. Failed or uncertain
runs keep your selection, as do edits you make during analysis. Your Custom
reference stays in your library. **Remove reference**
stays empty while browsing or running weekly analysis. Explicitly running
**Analyze again**/**Resume analysis** on that item restores automatic suggestions
after a removal, while retaining your quantity/pricing settings. A failed start
does not change that choice. **Use suggested reference** restores it without a
new run; **Reset to suggested reference** in the editor resets the full default. Defaults are computed from the current profile library; edits or deletions
update them without copying Custom prices or choices into shared worker files.
Browse shows the selected Custom product even when a numeric comparison is
unavailable, with a reminder to confirm the price/quantity. If neither source has
a suitable product, no reference is selected. This adds no LLM calls and does not
alter source prices/categories, shared comparison filters
or sorting, existing StatCan matches, or another user's profile.


Item reanalysis uses an additive personal `referenceMode` setting for automatic
selection, distinct from a manual selection/removal. Automatic mode follows current
StatCan/Custom suggestions while preserving your entered quantity. Selecting or
removing a reference afterward takes precedence; another profile or weekly run
cannot restore a removed reference for you. OCR/source reconciliation also runs on
valid saved extraction caches, so old merchant-name mistakes can be repaired on
Resume without another model call. Applied values appear in the product’s change
history and the original flyer records remain available.

### Shared listing corrections and compact item controls (November 20, 2026)

The item editor shows **Store** from the source retailer. Product name,
description, price, quantity and category corrections are durable shared listing
values. Reference selections, comparison settings and the compact **×** removal
control also apply across the application, including item responses and Browse
comparison filters. Existing source rows and ingestion invocations are preserved.
Private shopping lists, custom-reference libraries and area/filter preferences
retain their browser profiles. Selecting a Custom reference includes a snapshot of
that chosen reference with the shared listing; the rest of the library stays private.
Earlier profile-specific choices remain available until a shared choice supersedes
them. Conflicting saves are rejected rather than silently overwriting newer edits.

Freshness details and other secondary explanations use hover/click information
controls. Item section navigation scrolls smoothly and respects reduced motion.
**Browse** preserves the previous list's filters, loaded results and scroll position.
The curated electronics identity rules are in `data/curated/product-identities.json`;
they also protect against stale source classifications and brand keyword overlap.

### Filter offers above or below a reference

In Browse → Filters, **Price vs average** offers **Any**, **Below average**, and
**Above average**. It uses the item's active StatCan or custom comparison, including
valid previews and private automatic custom matches for this browser's profile.
Below/above use the actual percentage sign, including differences inside the
near-average color band. Equal prices and offers without a comparable price appear
under Any. The choice is remembered and shareable as `average=below|above`; it
applies before pagination, totals and facets. Private custom-library choices can
produce different results for another browser profile. Legacy comparison status
filters remain available; this selector clears them when changed.

Price-vs-average queries reuse resolved comparisons until source, reference or
pricing inputs change, with expiry checks for offer/date boundaries. Switching
above/below, sorting and paging reuse that snapshot. The average view refreshes
on actual reference changes, explicit dataset-change events, filter/paging
requests or reload; it does not poll full results or reload them on window focus.
Unrelated filter/Watchlist saves do not invalidate comparisons. A cold server or
new source/scope still needs an initial comparison build. For updates made by an
external process while this view is idle, reload or make a new filter request.
