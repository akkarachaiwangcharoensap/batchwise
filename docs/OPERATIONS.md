# Data operations

For installation and initial data, follow [setup](SETUP.md). For production
paths, access controls and backups, follow [deployment](RELEASE.md).

## Refresh source data

Run commands from the repository root with the same exported database paths
used by Next.js. Direct Python commands do not load `.env.local`.

```sh
.venv/bin/python -m grocery_pipeline refresh-statscan
.venv/bin/python -m grocery_pipeline match
.venv/bin/python -m grocery_pipeline status
```

`refresh-statscan` conditionally downloads, validates and publishes monthly data,
then rebuilds comparisons. `--force` downloads again; unchanged bytes do not
require a rebuild. Replay an existing download without network access with
`refresh-statscan --archive /absolute/path/to/18100245-eng.zip`. `refresh-all`
currently runs the same StatCan-plus-matcher sequence; it does not fetch flyers.

The existing flyer CLI remains available:

```sh
.venv/bin/python flyer_ingest.py --location K1N7K8:ottawa-on
```

Replace the example postal code and region slug with your location. Flyer ingest
uses per-flyer transactions and can publish completed flyers during a run.
StatCan and matcher publication use staged files and atomic renames, retaining
one `.previous` generation. Flyer ingestion succeeds independently of StatCan
or matcher availability. Set `BENCHMARK_AFTER_INGEST=0` to disable its matcher hook.

The protected app controls are in **Flyers & analysis**. Workers run separately
from web requests, expose progress and reuse matching active jobs. Settings saves
a location without starting a download. A flyer refresh can use the saved postal
code or server-configured `FLYER_LOCATIONS`. **Fetch Flyers** guides you through
**Postal code → Stores → Flyers → Review & fetch**. Enter the area directly on
this page, choose stores by name/logo, then choose individual flyers with validity
dates and a starting-date filter. **Find stores & flyers** retrieves metadata
only, including upcoming weeks. Confirm with **Fetch selected flyers**. A new area
starts with nothing selected;
empty selections cannot download products. Choices are saved privately by postal
area and included in personal-data exports. The download postal code is remembered
separately from Browse filters. Returning flyer IDs retain individual
choices; new weekly flyers follow the saved store choices. Newly seen stores stay
unselected. Review the current list before each download, or use **Check available
flyers again** to reload it. Browse's store filter is independent of download
choices. Deselection keeps previously stored offers and watchlists.

After the app's flyer worker commits successful offers, it checks for a published
Statistics Canada source with observations. Missing or empty data is loaded
automatically under the existing source writer lock, then comparisons are built
once. Concurrent loads reuse the source published by the first worker. An existing
loaded source is not downloaded again by a flyer fetch.

Reference download or validation failure leaves saved flyers intact and reports
**Flyers saved; averages unavailable**. Use the visible **Load Statistics Canada
data** button on **Fetch Flyers** to retry, or load it before the first flyer fetch.
The button becomes **Update Statistics Canada data** once loaded. Manual loading
needs the same protected access as flyer fetching; token-mode credentials remain
transient. A successful source load with failed matching reports those outcomes
separately; use **Sources & tools → Rebuild comparisons** to retry matching.
The standalone `flyer_ingest.py` invocation and external schedules are unchanged.

**Reload prices** in Price trends rereads the published local source. It does not
check upstream for a release. Source-product searches and shopping-reference
exports also read stored observations without starting workers.

The worker applies selected flyer IDs before product requests and processing;
the displayed count is selected flyers, not an estimate of product counts or API
costs. Metadata is checked again during ingestion, so expired or removed flyers
may no longer download. A different location or flyer selection cannot silently
attach to an active job. Token mode protects discovery as well as downloads, and
the transient token is never saved with choices. Existing external jobs retain
their behavior: saved browser choices do not reconfigure CLI jobs or schedules.
For a selective CLI run, repeat `--flyer-id SOURCE_ID`; the legacy `--stores`
filter is also available. Explicitly selected upcoming flyers may be downloaded;
expired flyers are still excluded. Omitting these filters retains the original current-flyer behavior.

## Optional scheduling

The repository installs no external schedules. Keep existing flyer jobs intact.
If an operator chooses to schedule monthly-data checks, a weekly check is usually
sufficient. For example, after replacing every path and exporting the same
configuration used by the app:

```cron
0 7 * * 1 cd /absolute/path/to/flyer-web && FLYER_DB=/absolute/path/to/flyers.db /absolute/path/to/flyer-web/.venv/bin/python -m grocery_pipeline refresh-statscan >> /absolute/path/to/pipeline.log 2>&1
```

Python does not load Next.js environment files. A job in another checkout must
explicitly use this checkout's matcher and the same configured database paths.

## Stored data and groups

**Flyers & analysis** uses **Fetch Flyers**, **Offer Analysis**, **Stored data**, and
**Sources & tools** tabs. Tabs retain Browse context, support the keyboard's
arrow/Home/End keys and browser Back, and keep in-progress controls intact.
Use the **Stored data** tab and
the visible **Flyer fetch groups** and **Monthly-average import groups** to
review individual or selected groups, or clear a source directly. A single confirmation covers the
source records and their dependent comparisons. Each group uses the fetch/import
ID recorded at ingestion and the comparisons' retained source provenance, even
when matching finishes later. Group rows show retained records and dependent
comparison counts; the confirmation includes archived copies. **Delete group →
Delete entire group** removes the group together. Optional sections use explicit
**Show / Hide** labels, with compact spacing and newest fetches first.
**Calculated comparisons · advanced**
keeps independent cache deletion available. **Storage by category** appears above
the group lists, showing Flyers, Monthly averages, Price comparisons, Recovery
backups and Retained downloads with sizes and shares of the measured total.
Database sizes include write journals. Unavailable categories are labelled and
excluded from the total; analysis artifacts, personal data and logs are outside
this breakdown. Browsing images load from source servers. Comparison coverage
has its own disclosure below the group lists. The overview shows saved item
counts, database storage and recent updates. Update bars show offers
processed per run, including repeated offers; they are not a price history or a
storage growth chart. Source details and protected reference refresh actions are
in the **Sources & tools** tab.

Flyer fetch and monthly-average import sections also show their measured source
database size in MB/GB. Each group shows an **Estimated retained size**, split
between source data and dependent comparisons. Estimates allocate each whole
database's bytes by the group's fraction of retained records, using all records
regardless of pagination. Shared indexes, metadata and any archived comparison
storage are part of those database bytes. Comparison dependencies can overlap
between source groups, so do not add their estimates across sections. Backups,
downloads and analysis files are excluded; actual reclaimed space can differ.
Missing counts or measurements show **Unavailable**. Groups with zero retained
records show zero estimated retained storage even though their history remains.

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

### Location settings and progress

Settings has one **Location** section. **Save location** validates and saves your
browsing preference independently of refresh availability. The sole operational
flyer refresh form lives in **Flyers & analysis → Update flyers**. The badge
distinguishes queued/running updates, **Update applied**, updates with errors and
failures. The main **Browse** navigation retains location and filters. Unavailable
refresh controls show the server's setup reason.

The **Prepare your weekly flyers** panel groups **Update flyers** and optional
**Analyze weekly flyer offers** as separate numbered steps. Updating never starts
AI analysis automatically. A running analysis blocks flyer updates, and an active
data update blocks starting/resuming analysis.

The update breakdown shows the recorded phase/store and this run's fetched
flyers, saved offers, removed listings and download errors. Saved counts include
inserts and updates, not just new/unique groceries. Removed listings disappeared
from a refreshed flyer's source response; this count does not measure storage
freed. Missing counters remain unavailable. No total flyer count is reported, so
the UI does not estimate a completion percentage. Expand **View update activity**
for timestamped events; scroll up to read without auto-scrolling, or choose
**Jump to latest**. Public status retains at most 30 events.

When recorded, flyer data and comparison outcomes appear separately. A failed
comparison update can leave downloaded flyers saved and usable. **Review
comparison tools** opens Sources & tools while retaining Browse context. Legacy
jobs without recorded outcomes do not infer comparison success.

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
