# API reference

Routes run on Node.js and read stored data unless a write is explicitly listed.
See the route implementations in [app/api](../app/api) for complete response
types and validation. Responses extend the original flyer contract additively.
Source APIs do not accept filesystem paths or upstream URLs from clients.

## Browse and item reads

`GET /api/items` returns `{items, total, facets, meta}` with private, no-store
caching. Each item can include a nullable benchmark, source/correction fields,
offer status and analysis provenance.

Before the first flyer download, this route returns 503 with the additive code
`flyer_data_missing` plus `error` and `hint`. Browse uses that code for the
**Fetch your first flyers** setup panel. Other read failures retain their error
state. `GET /api/datasets` remains available without a flyer database so the
guided fetch flow can show capabilities and worker progress.

A flyer refresh saves offers first, then loads missing/empty Statistics Canada
observations and rebuilds comparisons in the worker. Reference failure does not
undo flyer writes. Its public job `flyer_result` adds optional `statscan_status`
(`loaded`, `available`, `failed`); existing source/comparison fields remain intact.
Automatic reference stages use `statscan_checking`, `statscan_downloading`,
`statscan_validating` and `statscan_loading`, distinct from flyer download counts.
Manual loading uses the existing protected `POST /api/datasets/statscan/refresh`
endpoint and can run before any flyers exist. Reads never start downloads.

Merchant facets keep their existing `value` and `count` fields and add nullable
`logoUrl` from stored source artwork. Missing or failed logos use initials in the
UI. Counts, ordering and filter parameters are unchanged.

| Parameter                         | Values or behavior                                                                                                   |
| --------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `q`                               | Search name/brand words; bounded input.                                                                              |
| `product`                         | Repeat for an OR search across up to 20 unique groceries, each up to 100 characters; words within a grocery use AND. |
| `product_focus`                   | Restrict items/facets to an existing grocery; absent or unknown values show their union.                             |
| `category`, `storage`, `merchant` | Existing category/freshness/store selections; multiple values use commas.                                            |
| `postal`                          | Flyer-location filter.                                                                                               |
| `province`                        | Independent reference-region code, such as `ON` or `CA`.                                                             |
| `food=0`                          | Includes non-grocery items.                                                                                          |
| `confident=1`, `strict=1`         | Require confident category or explicitly stated freshness.                                                           |
| `not_expired=1`                   | Known effective end timestamp has not passed; can include upcoming offers.                                           |
| `period`                          | `current` (default) or `past`.                                                                                       |
| `group=week`                      | Browse shopping-week grouping, including ended/upcoming offers overlapping the current week.                         |
| `week`                            | Thursday `YYYY-MM-DD`; takes precedence over `month` in past browsing.                                               |
| `month`                           | Legacy stored-UTC expiry month, `YYYY-MM`.                                                                           |
| `sort`                            | `name`, `store`, `price`, `unit`, `recent`, `benchmark`.                                                             |
| `unit`                            | `per_100g`, `per_100ml`, `per_each`.                                                                                 |
| `average`                         | `any`, `below`, `above`; signed active comparison before filtering/pagination.                                       |
| `benchmark=1`                     | Requires a product match, including non-comparable matches.                                                          |
| `comparison`                      | Comma-separated `below_benchmark`, `near_benchmark`, `above_benchmark`, `not_comparable`, `no_benchmark`.            |
| `benchmark_confidence`            | `high` or `all`; high-confidence restrictions apply by default in comparison/savings views.                          |
| `limit`, `offset`                 | Maximum 200 items; offset clamped to 0–1,000,000,000.                                                                |

`average` results can depend on the request's browser profile and private custom
library; responses vary by cookie. Percent differences use `(flyer-reference) /
reference * 100`. Internal canonical unit fields remain per 100 g, 100 mL or each;
presentation can use the reference's actual published package basis.

For example, `/api/items?product=milk&product=eggs&product=chicken+breast`
returns offers matching any of those groceries. List searches add
`search: {terms: [{value, count}], focus: string | null}`. Each count covers the
full filtered results before pagination, ignoring product focus while retaining
all independent filters, effective corrections and Browse duplicate rules.
Counts can overlap and need not sum to `total`. Normal facets and `total` follow
the union or focused grocery. Matching retains literal escaped substring
semantics in name/brand; it does not infer product identity, quantities or synonyms.

Whitespace is normalized and groceries are deduplicated without regard to case,
preserving the first label and order. If `q` accompanies `product`, it becomes
another grocery in the same OR list. Legacy `q` alone keeps its existing behavior
and response shape. Invalid list limits return 400 with `error`, without silently
truncating groceries. `product=` represents an empty list search and adds empty
`search.terms`; it applies no product restriction. The website keeps list terms
and focus in its URL/session, separate from durable profile filters.

Without `group=week`, current/expired API behavior retains its timestamp-based
semantics. With week grouping, effective item dates override flyer dates; an
unknown start uses the known end. Invalid weeks are ignored. The current week is
excluded from the previous-week index. Week/month apply to past browsing only.

`meta` includes dataset freshness/generations, current/period totals, past-month
and week summaries where applicable. Overlapping week counts cannot be summed
as unique offers. `offer_status` is `active`, `ended`, `upcoming` or `unknown`.

`GET /api/items/:id/benchmark` accepts `product`, `postal` and `province`, and
returns the catalog, selected reference, applicable observation and history.
`product=none` selects no reference. It works without an automatic matcher result;
missing StatCan data returns 503. The server item page is `/item/:id`.

`GET /api/cart?ids=…&postal=…&province=…` re-reads saved listing IDs for availability,
quantity and price estimates. `/api/planner` serves the retained planner search
contract. These reads do not ingest flyers or change saved lists.

`POST /api/planner` keeps the existing `requests`, `ids` and `postal` body and
`results`, `saved`, `stores`, `checkedAt` response fields. Search results group
exact repeated placements within one flyer before the 500-offer limit; requested
saved IDs have priority and remain individually available in `saved`.
Planner items add `items_fetched_at` (ISO UTC or null) and `comparison_group`
with an opaque `key` and `source_item_ids`. Candidate groups enumerate original
item-page IDs for their matching appearances. These fields are live lookup
metadata, not replacements for `item_id` or saved snapshots. Fetch age does not
exclude otherwise-valid offers. Expired saved IDs remain retrievable; the
watchlist filters comparison candidates by their offer dates.

## Statistics Canada explorer

- `GET /api/statscan/products?q=apples&limit=25&offset=0`: product page, total,
  geographies and source metadata. Search is capped at 100 characters; default
  page size 25, maximum 100, and the offset is bounded to one billion.
  Use `labels=1` to include `productLabels`, a map of source IDs to display
  labels independent of the current search and page. The response also includes
  available `categories`. Pass a category key such as `category=produce` to
  filter before pagination. The response lists imported `referenceMonths`
  in descending order.
  Price trends suggestions use the same read with `limit=8` and the active
  category. The endpoint searches only imported Statistics Canada products;
  it does not query flyer offers or start a source refresh.
- `GET /api/statscan/products/:id?geography=6`: exact product/geography history,
  latest usable value and source metadata. Geography defaults to Canada. IDs
  are source member IDs, not province codes. History retains raw/canonical prices,
  flags, comparability reasons, vectors and coordinates.

- `GET /api/statscan/list?products=21,3&geography=6`: one source snapshot for
  1–100 distinct source product IDs in the requested order, with exact geography
  and source metadata. Each `entries` row contains `product_id`, `product`,
  `latest` usable observation and `newest` observation (including withheld flags).
  Unknown products remain entries with a null product; missing/unsafe prices
  remain null. Optional `month=YYYY-MM` restricts the lookup to that exact
  period and is echoed in the response. Missing or unusable observations stay
  unavailable for that period. Geography is required; no regional substitution occurs. The read
  is independent of flyer and matcher databases and returns `Cache-Control: no-store`.

Invalid explorer input returns 400 and unavailable sources return 503. History
lookups return 404 for unknown members; list lookups return 404 for an unknown
geography and retain unavailable product IDs explicitly. An empty loaded source
returns an empty catalog. Missing values remain gaps.

## Personal data and shared reference records

`GET /api/user-data` establishes/loads the browser profile cookie and returns
`{records:[{key,value,version}], migrated}`. `POST` imports legacy values once;
`PATCH` saves `{changes:[{key,value,version,itemEdit?}]}` transactionally. A null
value is a versioned deletion tombstone. No profile ID is accepted from clients.

The additive `flyer:statscan-list:v1` record stores a JSON array of up to 100
unique numeric source product IDs. It is private to the profile and included in
personal-data export/restore. It stores selections; reference prices are read
from the current source when preparing an export.
Print, text download, copy and email drafts are prepared in the browser from
`/api/statscan/list`; the app has no email-delivery endpoint.

Writes require the profile cookie, JSON and same-origin access. Unsupported media
types return 415, oversized requests 413, conflicts 409, malformed values 400 and
missing sessions 401. Limits include 1,000 records, 10 MB per profile and 8 MB per
request. Responses are private/no-store and vary by cookie.

Lists, filters and custom libraries are profile-scoped. Listing reference choices
are stored in a shared namespace and affect Browse and item comparisons. An
`itemEdit` audit scope records supported editor changes. The profile cookie is
HttpOnly, SameSite=Strict, and Secure for HTTPS requests. Proxy configuration must
preserve correct protocol/host behavior.

## Protected shared item writes

These operations use the [local/token controls](CONFIGURATION.md#access-controls).
Always fetch current evidence keys/revisions before a write; conflicts return 409.

| Route                           | Contract                                                                                                              |
| ------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| `GET /api/items/:id/price`      | `{item, mode}` including current `price_key` and source/manual values.                                                |
| `PUT /api/items/:id/price`      | `{price,key,expected}`; null restores source price. Positive prices have at most two decimals and a $100,000 maximum. |
| `GET /api/items/:id/category`   | Current item and editing mode.                                                                                        |
| `PUT /api/items/:id/category`   | `{category,key,expected}`; null restores the automatic category.                                                      |
| `GET /api/items/:id/details`    | Current product correction identity/revision and values.                                                              |
| `PATCH /api/items/:id/details`  | `{key,revision,fields}` for supported product text and quantity corrections.                                          |
| `POST /api/items/:id/activity`  | Protected `{key}` action clearing listed AI activity while keeping evidence/corrections.                              |
| `DELETE /api/items/:id/details` | `{key,event}` removes an event or listed-history cutoff, preserving active corrections.                               |

Price fields include `source_price`, `source_price_display`, `price_key` and
`price_basis` (`source`, `manual`, `analysis`). Effective price/unit values reflect
applicable overlays. Source SQLite rows are not rewritten by these routes.

## Datasets and workers

- `GET /api/datasets`: source status, freshness, capabilities, storage/history and
  recent jobs. Operational paths and tokens are withheld.
- `POST /api/datasets/flyers/catalog?postal=K1A0B1`: protected, rate-limited
  metadata discovery. With no postal code, uses server-configured locations.
  Returns `{locations, flyers}`; each flyer has `id` (source ID), `store`
  (merchant key), `merchant`, `name`, optional `logoUrl`, `validFrom` and `validTo`.
  The list includes non-expired current and upcoming grocery flyers and deduplicates
  IDs across locations.
  It fetches no products and opens no source databases. Responses are private
  and uncached; discovery failures never fall back to downloading all flyers.
- `POST /api/datasets/{flyers|statscan|matcher}/refresh`: protected enqueue;
  accepts `{"force":false}`, an optional `postal` for flyer refresh, and optional
  `flyerIds` containing 1–2000 source flyer ID strings. IDs restrict product
  requests to selected non-expired flyers (including explicitly selected upcoming
  weeks); explicit empty/invalid lists are rejected.
  Omitting `flyerIds` preserves the legacy all-eligible-flyers behavior.
  Other datasets reject flyer IDs. Returns
  202 with the job. Duplicate compatible active jobs are reused.
- `GET /api/jobs/:id`: progress/result of a known job.
- `POST /api/datasets/cleanup`: protected, validated preview/confirmation actions
  for source groups, derived data and recognized backup/download files. Use the
  app's reviewed preview flow; confirmations reject stale fingerprints.

Errors use `{error,hint?}` where supported, with validation, authorization,
conflict, rate-limit and availability status codes. Writes run in workers,
separate from read-only source connections. See [operations](OPERATIONS.md).

Flyer jobs may add `flyer_result` when the worker recorded a source outcome:
`source_status` is `ok` or `partial`; `comparison_status` is `checked`, `failed`
or `not_run`. Checked means matching ran against the available reference data,
not that every offer matched or any prices changed. The object is omitted when
unknown. Raw matching errors and worker result internals remain private. Existing
fields and routes are unchanged.

## Optional analysis

`GET /api/enrichment/overview` returns a read-only inventory summary using the
worker’s eligibility rules: active week, eligible/stored totals, stores with source
logos, flyers, categories and mutually exclusive exclusion counts. It also returns
allowlisted saved result metadata and progress for the latest weekly report.
Additive `selectableFlyers` entries provide source `id`, `merchant`, `name`, source
`logoUrl`, validity dates, `recent` and `offersByCategory` for active product offers
across all known categories. `latestFetch` identifies the latest source fetch with
`flyers_fetched > 0`; its retained active flyers are the UI defaults. A missing
fetch history leaves choices unchecked. Saved failed/reviewable products may add
`phase`, `reason`, `code` and `recovery: {scope, snapshot}`. The snapshot is an
opaque identifier for the originating saved run, never a client-supplied path.
The overview never captures offers, performs inference, or exposes raw OCR,
runtime paths or diagnostic settings. Like Browse, this metadata is public;
responses are uncached. Concurrent inventory reads share one subprocess.

`GET /api/enrichment` reads status. New activity events optionally include
`item_id`, `name` and `merchant` for the human-readable timeline. Protected `GET`
with `download=results|evidence`
downloads saved results. Protected `POST` accepts `{action:"start"|"resume"|"restart"}`.
For explicit `start` or `restart`, optional `selection: {flyerIds: string[],
categories: string[]}` restricts weekly work to those stored flyers and known
category keys. Both lists must be nonempty; IDs are limited to 2000 and request
bodies to 64 KiB. Unknown fields, URLs, paths and unknown category keys are rejected.
The job and report save canonical selections. Resume uses the report's original
selection; sending `selection` with resume is rejected. Status adds optional
`job.analysis_selection` and `run.selection`; compact downloads include selection.
Omitted selection and an empty body preserve the older default category scope
and all-active-flyer behavior. Individual analysis keeps its prior contract.
Starting over while another analysis is active returns 409. `/api/enrichment/cancel` stops an
owned job through the protected cancellation contract.

`/api/items/:id/analysis` exposes individual-item status, lifecycle and activity
actions; `/api/items/:id/reference-history` exposes the listing-reference timeline.
These contracts validate source identity and supported actions rather than
accepting paths, URLs or arbitrary model settings. Read their route files before
writing an external client. [Analysis](ANALYSIS.md) documents eligibility and limits.

`GET /api/items/:id/analysis/recovery` reads the latest source-current recovery
record. Optional paired `scope=weekly|item` and `snapshot` parameters select the
originating latest run. It returns `recovery` (or null with a reason), capability
and lock status. The record includes the offer `key`, current clarification
`revision`, saved `clarification`, failed `phase` and `reason`. Additive outcome
fields `clarification_applied`, `applied_fields` (changed or confirmed fields)
and `review` describe whether the current saved clarification reached application
and which checks remain unresolved. Optional `reference_query` identifies a separately
requested reference. `reference_result` reports `pending`, `updated`, `confirmed`,
`review` or `kept`, with a reason and optional source (`statscan`/`custom`), product
ID and label. These profile-bound responses are private, no-store and vary by
cookie. Completion checks the bound job/revision, tries Statistics Canada before
the submitting profile’s compatible custom library, and retains newer choices.

An eligible item with a source-current audit result and no retryable snapshot
can return `scope: "item"` and `fresh: true`. Submit the returned snapshot and
revision with nonblank clarification through the same POST. This starts an
individual analysis with the saved clarification and keeps manual corrections.

Protected `POST` to that route accepts
`{key, scope, snapshot, revision, clarification}` with optional `postal` and
`province` for the reference area. Clarification is at most 2,000
characters; bodies retain the 8 KiB item-action limit. Current source identity,
saved selection, active dates and optimistic clarification revisions are checked
before writing. Python saves source-bound clarification revisions before queuing
a targeted retry. Success returns 202 with `{job, saved:true}` and a sanitized
job. An optional `referenceWarning` reports a reference-intent save/read failure
while allowing the product update to run. If enqueue fails after saving, the error includes `saved:true`; GET returns
the saved revision for a safe retry. Another analysis, stale source/revision or
changed run prevents recovery. No URLs, filesystem paths or model settings are
accepted. Existing individual Resume and Analyze again contracts are unchanged.

Resume keeps completed product records and reuses independently saved OCR,
extraction, reference and validation outputs. Interrupted operations restart at
the unfinished step. Source/model/runtime/prompt changes still require a fresh
run; catalog changes invalidate reference decisions without rerunning extraction.
Reference or application errors remain failed/retryable; a valid abstention or
no suitable reference is a terminal outcome. Item provenance may add explicit
`automatic.stages`, and proposals may add separately labelled `clarification`.
Compact downloads include phase, stage outcomes and any user clarification.
