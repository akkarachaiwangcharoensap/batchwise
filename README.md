# Flyers

A Next.js interface for browsing the flyer data that `flyer_ingest.py` stores in SQLite.
Browse as a product grid with thumbnails, filter by category, freshness, store and keyword,
and open any item for a full page with a cross-store price comparison.

The UI uses Tailwind CSS 4 and Recharts 3. Its design uses warm neutral backgrounds,
bordered cards, teal actions and restrained amber/blue price indicators. Shared controls
and surfaces live in the Tailwind component layer in `app/globals.css`; theme colors and
typography are defined with `@theme`. Tailwind scans only the application, component and
library folders. PostCSS is configured in `postcss.config.mjs`.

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

Open **How it works** at `/welcome` for a four-step guide to location, browsing,
watchlists and checking prices. The Flyers logo opens this page. Browse remains
at `/`, preserving existing links and filters. See [release preparation](docs/RELEASE.md)
for deployment requirements, checks and rollback.

## Using it

- **Refresh flyers** in **Settings → Flyer updates** reruns the existing `flyer_ingest.py`
  pipeline for the server-configured locations. The page shows the current store, fetched-flyer
  and saved-item counts, errors, with **View refresh activity** for the live activity list. Progress updates every two seconds; the activity list stays collapsed until opened. When finished,
  return to Browse to see updated results with your filters intact. Existing running jobs are reused rather than duplicated.
  Remote refresh asks for a temporary token when you click; it is never saved in browser storage.
  Run with `npm run dev:local` / `start:local` for local access and configure
  `FLYER_REFRESH_ENABLED=1` plus `FLYER_LOCATIONS`; remote access retains token protection.
- **Settings** in the header contains location updates and a link to **Manage data**. Product search stays in the sticky navigation on every page. Press Enter or Search to apply a product search on any page, with your browsing filters retained. Typing shows flyer suggestions; Browse results only change after submission. Press `/` to focus search.
- **Categories** run across the top. Pick one or several; counts follow your other filters.
- **Filters** (sidebar on desktop, a bottom sheet on phones): freshness, store, location (when you
  ingest more than one postal code) and three switches:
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

Your choices are saved in your browser, so the page opens the way you left it:

- Filters and sort order are kept in `localStorage` (between visits).
- The search text is kept in `sessionStorage` only, so an old search never silently reappears days later.
- Recent results are cached in `sessionStorage`, so going back from an item page is instant and keeps
  your scroll position and how many items you had loaded.
- Everything also lives in the URL, so a filtered view can be bookmarked or shared. A shared link
  always wins over what's saved.

Use **Reset filters** to return to the defaults; that is remembered too. Nothing is sent
anywhere; this is all stored locally in your browser.

## Reading the labels

What the flyer says (name, price, dates, description, images) is shown as stored. Anything the
ingest script worked out is labelled as such:

- A dashed outline means a best guess: "Fresh (assumed)", "Frozen (from product type)",
  "Category uncertain".
- "about 88¢ per 100 g (calculated)" is computed from the price and a weight or package size.
- The item page lists the basis, the matched word and the confidence for every label.

## Images

Thumbnails load straight from the flyer source's image servers in your browser; the app doesn't
download or store them. If an image is missing or fails to load, a tinted placeholder is shown.

## API

`GET /api/items` returns `{ items, total, facets, meta }`. Parameters: `category`, `storage`,
`merchant` (comma-separated), `q`, `food=0`, `confident=1`, `strict=1`, `postal`,
`sort` (`name|store|price|unit`), `unit` (`per_100g|per_100ml|per_each`), `limit` (max 200), `offset`.

## Project layout

```
app/page.tsx                 the browsing page
app/item/[id]/page.tsx       item page (server-rendered)
app/api/items/route.ts       JSON endpoint
lib/db.ts                    read-only SQLite connection
lib/query.ts                 filters, facets, sorting, item lookup, similar products
lib/prefs.ts, lib/cache.ts   remembered filters and cached results (browser)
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

The app can compare flyer unit prices with Statistics Canada's monthly averages. Matching is deliberately conservative: most offers have no benchmark. Tiles show calculated differences with geography, reference month and confidence; the item page explains the match, conditions and recent monthly prices. **Settings → Manage data** (`/data`) contains source status, storage, deletion and reference refresh controls. Original flyer facts and calculated labels remain separate.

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

Use `npm run dev:local` or `npm run start:local` (after build) to bind Next to 127.0.0.1 and enable local refresh. `npm run dev` also uses the loopback-bound local launcher. `npm start` retains its original behavior and does not assert that refresh is safely local. For remote refresh set `DATASET_REFRESH_ENABLED=token` and a strong `DATASET_REFRESH_TOKEN` on the server. Enter it transiently in Settings; the browser does not persist it. Keep TLS and same-origin access. Do not reverse-proxy/tunnel local mode as a substitute for token mode.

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

## Benchmark units and personal mappings

Normalized prices now use the matched StatCan series' published basis: per kg for meat, or the actual reference package such as 454 g butter, 2 L milk, or a dozen eggs. Unlinked mass/volume prices display per kg/per L. Original flyer-stated prices and existing per-100 g/per-100 mL API fields remain unchanged; only display values are converted. Both the flyer and benchmark use the same basis, including dollar and percentage differences.

On an item page, **Flyer price & market reference** puts the flyer price beside the dated Statistics Canada average and its monthly trend. Use **Change reference** to search the available series. A broader category match, such as split chicken breast to Chicken breasts, is approximate. If quantity is missing or ambiguous, enter the quantity covered by the stated offer price; mass, volume and counts cannot be mixed. The lookup shows conversion, reference month, geography, fallback, quality flags and freshness. Missing observations or incompatible quantities show “No comparable benchmark”.

Personal mappings are stored in localStorage in this browser and appear on item tiles when the source generation and geography are current. Choose “No comparable reference for this item” to remove the reference, or “Reset to suggested reference” in Edit item to clear your personal choice. They do not modify shared curated seeds, source databases, server filters or savings sorting. Changed item evidence invalidates a choice; after a new StatCan release, reopen the item and confirm against the refreshed prices. Browser storage must be available to save choices.

`GET /api/items/:id/benchmark?product=<StatCan member ID>&postal=<postal code>` is a read-only lookup returning products, the selected series and an applicable provincial/national observation. `product=none` explicitly selects no benchmark. It remains available when automatic matching has no result; an unloaded StatCan dataset returns 503.


## Price context and province selection

Statistics Canada data is a historical point of reference, never an offer or retailer listing. The item page shows one comparison panel with the normalized flyer price, the dated StatCan average, the dollar/percentage difference and a twelve-month trend. The dashed chart line represents this flyer’s price; the solid line is the monthly retail average. Missing months remain gaps.

Expand **Average prices for…** on the browse page, or select a **Reference province** on the item page. The browse header separately identifies the available flyer location. This changes the average and trend region without filtering out stores; postal/store location filters remain separate. Choices persist on this device and in `province=ON` (or another province code, or `CA`) URLs. An unavailable provincial value explicitly falls back to Canada for both the reference price and its history.

**Change reference** opens a quick search with keyboard support (↑/↓, Enter, Escape). Selecting a series saves the preference without a confirmation form. Quantity corrections, product relationship details, source methodology, flyer descriptions, other-store prices and label evidence are expandable. Reference data never appears among other-store offers. Personal choices still affect display rather than the server’s shared filters/sorting.

The read-only lookup endpoint also accepts `province`, returns `history` for the displayed geography, and validates province codes. `/api/items` accepts the same independent reference-region parameter. Existing price fields and query parameters remain supported.


## Interactive annual trends and weight units

The monthly trend now shows January–December for a selected year. Select a month by hovering/tapping the plot, clicking its month label, or focusing the chart and pressing ←/→, Home or End. The readout shows that month's reference price, source flags and the difference from this flyer's price. All twelve months remain visible; missing prices break the line and future reference months say “Not published yet”. The year selector uses the full available history for the displayed geography, up to the reference period applicable to the flyer. Changing the chart year does not change the latest-reference price card.

For weight-based series, **per kg / per lb** controls change the comparison cards, dollar difference, chart and monthly table together. The source series unit remains available for fixed-package series. Percent differences stay the same because both prices use the same conversion.

Weight and price conversions run in opposite directions. One pound is exactly 0.45359237 kg, so **$/kg = $/lb ÷ 0.45359237** and **$/lb = $/kg × 0.45359237**. Thus **$4.98/lb ≈ $10.98/kg**, and $10.98/kg rounds back to $4.98/lb. The number 2.20462 is the pounds-per-kilogram factor; it must be multiplied by the original per-pound price. Web calculations retain full precision until display. The ingest's legacy 453.592 g/lb factor is preserved for compatibility; its sub-part-per-million difference does not explain a $2.20/kg result.

Under **Edit item → Quantity & pricing basis**, choose **Per lb, kg, or another unit** and set **Priced per** to **Pound (lb)** for a flyer quoting $4.98/lb. This uses a quantity of **1 lb**. When a reliable quantity is already stored, **Use the flyer’s size or rate** keeps it in both the editor and the comparison. Choose **For the whole package** when correcting the total weight or count covered by the stated price. Explicit package/per-unit choices are now saved, including a package quantity of 1. Entering 4.98 as the quantity in lb means $4.98 for 4.98 lb, which yields $2.20/kg. The flyer comparison card now shows the entered price and quantity alongside the calculated result. Save the corrected basis to update the device’s existing preference.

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

The browse header is compact, and monthly-average settings, comparison filters, price history,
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
storage ownership, ingestion transactions, API reads, browser cart persistence,
and an additive weekly history proposal. Flyer storage currently retains old
flyers by default but overwrites revisions; it is not a complete price history.
The proposed history tables and cart identity migration are not implemented.

Browse, Watchlist and Settings share one main navigation bar across all pages.
The cart explicitly marks expired offers from older flyers, upcoming offers,
missing source rows and unverified availability. These offers stay saved but do
not contribute to estimated totals. A still-valid multiweek offer remains active.

### Correct an item’s category and price options

On an item page, open **Edit item** and choose a category.
Changes save automatically and apply to everyone; a confirmation appears after saving.
Choose **Automatic** to restore the ingest suggestion. Manual labels appear in browsing,
filters and the cart. Corrections are specific to the source item and flyer dates.

Shared editing uses the existing protected refresh access: run `npm run dev:local`
(or `npm run start:local`) for local editing, or configure token-based refresh access
for a remote server. In token mode, enter the editing token and press Enter or leave
the token field to finish saving. Tokens are not persisted in browser storage.

Under **Edit item → Quantity & pricing basis**, price mode, quantity and unit changes save automatically
after a short pause. Reference relationship changes also autosave. These comparison
preferences remain personal to this browser. Incomplete quantities are not saved;
notifications distinguish saved changes from validation or storage errors.

## Deal watchlist and location workflow (November 2026)

**Watchlist** replaces the cart interface at `/plan`. The same browser storage key
and schema are retained: existing groups, quantities, completed items and generic
needs reappear without migration. Old price-watch rules remain stored. Save or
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

**Change location or refresh flyers** opens **Settings → Location & flyers**.
Enter a Canadian postal code and choose **Save location & refresh**. The action
starts the existing worker automatically and updates browsing preferences and links.
No street address is necessary. Errors and live progress share this single workflow;
the administration panel only refreshes reference data and matching.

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
already-ingested flyers; Settings downloads new flyers.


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
an amount and choose **Save price**. Like shared category corrections, the change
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
and `price_basis` (`source|manual`); `price` and calculated unit prices reflect the
applicable correction. Price-seed revisions participate in cache invalidation.


### One place to edit an item

Use **Edit item** beside the watchlist action to open the single editing panel.
It contains **Flyer price**, **Category**, **Quantity & pricing basis**, and
**Market reference** (including province and product relationship). Shared price
and category fields are clearly marked; quantity and comparison preferences are
marked **On this device**. Price changes use **Save price**; category and personal
comparison changes keep their existing automatic saving behavior and feedback.
Source details, monthly price history and other-store offers remain read-only
inspection sections. Open a watchlist product by its name to access the same editor.

### Data overview and group settings

**Settings → Manage data** shows saved item counts, database storage, comparison
coverage and recent flyer, monthly-average and matching updates. Storage includes database files and write
journals, excluding images, raw downloads and logs. Update bars show offers
processed per run, including repeated offers; they are not a price history or a
storage growth chart. Source details and protected reference refresh actions are
expandable below the overview.

In Watchlist, **Group settings** opens a panel beneath the group heading. Rename
with **Save name**, reorder groups, reset checkmarks or delete a group while
keeping its items. The currently displayed offer is dimmed and labelled
**Selected** under **Compare other offers**.

### Delete an update and its data

In **Manage data → Recent flyer updates**, use **Delete** beside an update. Review
the remaining offers and empty flyers that still belong to it, then choose
**Delete update and data**. The original bar shows processed offers, while the
preview shows what is actually left to remove. Offers saved by a newer update
stay. A history-only update removes just its entry.

**Saved comparison updates** shows product links, regional comparison records
and archived products for each matching update, with the same Delete workflow.
**Results by region** expands the comparison-status breakdown. Removing
comparisons keeps source flyer prices, monthly averages and browser watchlists.
Use **Re-run matching** to rebuild deleted comparisons when needed.

Dataset deletions require protected editing access and save a full database backup
before removal. Removed flyer items may lose their product pages and verified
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


Use **Reclaim space** beside any of the three datasets in the storage breakdown
to shrink files left by earlier deletions. This preserves all remaining records.
Empty database files retain schema overhead. Recovery backups are stored separately
and can be removed separately. If an open reader delays reclamation, Manage data
reports it and you can retry after that reader finishes.


### Monthly averages, backups and downloads

**Monthly averages** shows the observations still owned by each import and their
month range. Historical processed counts can be larger because newer imports may
have replaced observations. Delete one import, select several, or clear the full
dataset. Newer observations survive selected-import deletion. Comparison caches
become stale when their reference data changes. A later source refresh can restore
removed observations, and **Re-run matching** rebuilds comparisons.

**Recovery backups** and **Source downloads** show file counts, sizes and dates.
Each supports individual, selected and full removal with a preview and confirmation.
Deleting a dataset creates a recovery backup; deleting a backup or download is
permanent and does not create another backup. Downloads can be removed without
removing imported observations. Only recognized app-owned files are listed;
curated seeds, logs and browser watchlists are separate. Empty database schemas
still occupy some space, and retained backups have their own storage total.


### Location update feedback

Settings has one **Location & flyers** section. **Save location & refresh** saves
browsing preferences after the worker accepts the request. The badge distinguishes
queued/running updates, **Update applied**, updates with errors and failures.
The main **Browse** navigation retains the saved location and filters; the extra
**Browse this location** link is removed. Unavailable controls show the server's
setup reason. Restart the development server after updating the launcher script.
