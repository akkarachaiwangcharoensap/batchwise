# Statistics Canada benchmark: findings and implementation plan

> Working history and measured checkpoints. Entries are dated and may describe superseded behavior or proposed interfaces. Use the [documentation index](README.md) for current instructions; retain earlier evidence when recording new results.

## 109. Commas and contextual tag creation — December 16, 2026

The user requested replacing the dedicated list-search entry point with comma
separators and tag creation from the search field. Authorized review checkpoint:
the existing mode switch, separate paste form and header replacement behavior
split one search task into multiple flows. The shared suggestion component is
also used by watchlist entry, whose save semantics must remain intact.

Implemented one Browse field, with the same comma-separated input and contextual
Create tag action in the header. Commas immediately commit products; direct
clipboard paste also accepts newline-separated groceries, respecting selected
text and preserving complete input on validation failure. Hover or focus reveals
the action; explicit click/tap or Tab/Enter creates the tag. Hover alone does not
change filters. Existing offer keyboard/pointer selection remains separate, and
composition defers tokenization until committed text is available.

Removed the mode switch, paste form and obsolete styles. Both fields append to
existing tags; a new tag restores the combined view. Browse retains counts,
individual focus/removal, Clear, filters, URL/session state and item return.
Normal single-product submission remains available without tags, and raw API
`q`/`product` values retain literal comma semantics. A shared draft helper handles
input splitting and limits. Watchlist entry continues to save its typed grocery
or exact selected offer. Updated the user guide. Source schemas, ingestion and
schedules are unchanged.

Measured verification: 48 targeted offline tests passed in 5.1 seconds across
`tests/product-search.test.ts` and `tests/web.test.ts`. Added coverage for direct
comma/newline draft splitting, preserving multiword names and independent
filters, complete 20-product input and unchanged literal API query semantics.

All 21 distinct browser scenarios passed across the main run and targeted
retries. Coverage includes phone/desktop hover, focus, Tab/Enter, comma entry,
direct clipboard paste and selection replacement, full-list validation,
composition deferral, rapid additions, limits, counts, filters, profile/session
isolation and exact offer/Back navigation. Existing watchlist suggestions and
single-product search scenarios passed. Reviewed phone/desktop search controls
and the contextual Create tag popup; automated width checks found no overflow.

An additional continuous-typing regression initially exposed a delayed URL
render clearing characters from the next grocery. Local updates now acknowledge
their URL changes without resetting newer input, and submission reads the
current URL while React catches up. The final case verifies uninterrupted
typing in both fields, removal of every tag followed by a normal search, and
long whitespace input retaining all words. One existing header navigation
assertion timed out during the slow development-server run; it passed on the
targeted retry alongside the expanded typing case. The main run passed 20/21
in nine minutes; both targeted cases passed in 1.8 minutes. Tests used an
external temporary 20-second assertion budget and 90/120-second test budgets;
repository timeout defaults were not changed.

TypeScript, changed-file ESLint/Prettier, repository hygiene and Git whitespace
checks passed. Browser runs used isolated fixtures and elevated loopback-port
permission. The full Node/browser suites, production build and live ingestion
were not rerun for this interaction change.

## 108. Grocery-list search tags — investigation and design (2026-12-15)

Phases 1–2 investigation checkpoint, retained below. The user requested temporary
search tags for checking several groceries against flyers. The original proposal
is followed by the subsequently authorized implementation and measured checks.

### Findings from the current code

- `components/FlyerBrowser.tsx` keeps committed filters in the URL, holds typed
  search text separately, requests 48 cards initially and groups Browse by week.
  Search submission replaces `q`; selecting a suggestion opens the exact item.
  Current-week results can include ended or upcoming offers overlapping the week;
  the separate Not Expired filter does not exclude upcoming offers.
- `lib/query.ts` accepts one `q`, up to 100 characters. Every whitespace-separated
  word must appear in the effective product name or brand. Thus `milk eggs`
  requires both words in one listing; it does not search for two groceries.
  Matching is escaped, parameterized substring matching, not product identity or
  an assurance that an offer satisfies a grocery need.
- Counts, pagination and category/store/storage/comparison facets are calculated
  on the server. Filtering the loaded cards in the browser would miss later
  pages and cannot establish that a grocery has no matching offers.
- `components/FlyerItemSearch.tsx` is shared by Browse, the navigation search and
  the watchlist's Add a grocery form. It debounces suggestions by 250 ms and
  fetches eight suggestions, retaining exact-offer selection, arrow keys,
  Escape, composition handling, retries and stale-query protection.
- `lib/prefs.ts` saves ordinary filters in the private profile, but stores `q`
  in session storage. New search parameters must be removed before saving
  durable filters: the current save path strips only `q`, `limit` and `offset`,
  whereas restoration allowlists filter keys. Cache and loaded-count keys
  already use the query string. Navigation also remembers the Browse URL;
  `components/BackLink.tsx` uses history to restore filters and scroll position.
- The watchlist already stores grocery needs without offers and selected exact
  offers. Temporary search tags should not create or change those saved entries.
  Existing planner matching/grouping has different semantics and bounded
  candidate lists; it is not a replacement for Browse counts and facets.

### Recommended interaction

Add **Search a list** next to the existing Browse product field. It explicitly
switches that field into a tag composer; ordinary one-product search and its
suggestion-selection behavior stay available. Present a small illustrative row:

```text
Search a list
[milk · 12 offers ×] [eggs · 4 offers ×] [tofu · No matches ×]
[Add another grocery…                         ] [Add]
Showing offers for any of your 3 groceries · All groceries
```

Counts above are illustrative, not measurements. Start with one combined grid,
deduplicated by the existing Browse policy, rather than a separate repeated grid
per grocery. Each tag has distinct **Show offers for milk** and **Remove milk**
controls; choosing a tag narrows the grid and **All groceries** restores the union.
Keep all tag counts visible when one is selected. A listing can match several
tags and appears once in the combined grid; tag counts need not sum to its total.

- Enter or Add commits the typed grocery when no suggestion is selected. An
  active offer suggestion still opens that item. After adding, clear the draft
  and keep input focus. Never turn a highlighted offer into a grocery silently.
- Support a visible **Paste a list** textarea with one grocery per line and an
  optional comma-separated mode. Preview the resulting tags before applying;
  spaces never delimit groceries, so `chicken breast` stays together. Commas
  remain literal in ordinary entry and newline paste mode.
- Normalize surrounding/repeated whitespace and deduplicate case-insensitively,
  preserving the first label and input order. Proposed limits: 20 unique tags,
  100 characters per tag, with visible validation and no silent loss of pasted
  groceries. Do not infer quantities, spelling corrections or synonyms in v1.
- Retain zero-match tags. Say **No matching offers in the selected flyers**;
  selected stores, category, freshness, location and date filters still apply.
  Offer a way to review filters, and keep flyer dates visible. Do not claim
  store inventory availability or that every text match is a suitable product.
- Use wrapping chips on phones, visible focus, labelled removal buttons and
  text status announcements. Backspace from an empty draft focuses the last tag
  before removal. Escape dismisses suggestions; composition input cannot submit
  a tag. Clearing the list preserves other filters; Reset filters keeps its
  existing whole-view reset behavior.
- Navigation search remains a one-product entry point. Submitting it explicitly
  replaces the list with that single search, removing list/focus parameters;
  offer selection preserves the existing return-to-list URL. Give the active
  list a compact visible summary/link in navigation so this transition is clear.
  The watchlist Add a grocery form retains its existing save behavior.

### Proposed additive contract and implementation

Use repeated `product` URL parameters, for example
`/?product=milk&product=eggs&product=chicken+breast&merchant=Metro`.
Keep legacy `q` unchanged when no products are present. If both are supplied,
normalize `q` as another grocery in the same OR list, rather than silently
discarding it or applying it as an extra AND restriction. Entering list mode
converts an existing `q` into the first product tag.

An optional `product_focus=eggs` narrows the displayed items to an existing tag;
an absent or unknown focus means all groceries. Removing that tag clears focus.
Changing products/focus resets offset and loaded count. The SQL predicate is an
OR across groceries, with the existing AND-across-words predicate inside each
grocery, followed by the existing independent filters. Reuse that predicate for
listing, facets and full-result counts, with bound parameters and the existing
LIKE escaping. Keep substring semantics explicit; for example `milk` can also
match `buttermilk`. Search relevance improvements need a separate precision
review, not a hidden change to legacy `q`.

Extend `Filters` and `ItemsResponse` additively. An optional `search` response
object carries normalized terms and per-term counts under all active non-search
filters, before pagination and ignoring product focus. The normal `total` and
facets follow the displayed union or focused term. Counts use the same effective
product fields, Browse duplicate rules, week scope and comparison projection as
the grid. Compute term counts within the same read transaction and shared source
projection; avoid one complete API query per tag. Failed or superseded lookups
must show unavailable/loading counts, never false zeroes or current-looking old
results. Record baseline and changed query timings on the same offline fixture.

Keep product tags and focus in the URL and browser session, like current search
text, rather than adding them to durable profile preferences. Extend
`loadPrefs`/`savePrefs`/`clearPrefs` together, explicitly stripping those parameters
before durable writes. Verify URL-first restoration, blocked session storage,
cache invalidation, loaded-count restoration and item/back navigation. No source
database schema, ingestion command, refresh job or schedule change is needed.

Suggested implementation stages after authorization:

1. Query contract, normalized terms, full-result counts and session restoration.
   Add offline coverage for OR-between/AND-within terms, escaped characters,
   mixed legacy/new URLs, duplicates/limits, focus, facets, pagination, comparison
   filters and corrections. Preserve old single-query response fields.
2. Browse list mode, paste preview, accessible tag controls and navigation
   integration. Verify keyboard/composition, stale responses/errors, filters,
   zero matches, clearing, 320/390/1280 px layouts, reload and exact item/back
   restoration. Rerun existing flyer-search and watchlist suggestion scenarios;
   run type/lint/format/repository checks on implementation changes.
3. Consider an explicitly requested **Use watchlist groceries** import later.
   This should create temporary terms, preserve the saved lists and handle the
   search limit visibly. Saved recurring lists, fuzzy matching, quantities and
   cheapest-basket optimization are separate features.

Measured verification: `node --import tsx --test tests/web.test.ts
tests/duplicates.test.ts tests/watchlist-comparison.test.ts` passed all 53 tests
in 63.8 seconds using isolated offline fixtures. This establishes the existing
query, escaping, facets, pagination, preferences, duplicate policy and planner
baseline; it does not test the proposed tag feature. Existing flyer-search
browser scenarios were reviewed, not executed. The illustration and limits are
design choices, not validated UX/performance results. No application
implementation or live data changes were made. Repository hygiene and Git
whitespace checks passed for this documentation-only checkpoint.

### Authorized implementation — December 15, 2026

The user authorized implementation after the checkpoint. Added the shared
normalization/URL contract, repeatable `product` and optional `product_focus`,
full-result per-grocery counts and explicit 400 validation. Counts aggregate
the term predicates over the same materialized source projection in the listing
transaction, retaining comparison filters, corrections and duplicate policy.
Legacy query fields/response shape remain available without list parameters.

Browse now has an optional Search a list composer, wrapping removable tags,
focused/all-grocery views, keyboard offer selection and tag removal, list-paste
preview with optional comma separation, visible validation, scope guidance and
filter review. Draft suggestions ignore committed terms/focus. Tag edits use
Next's documented native History integration so the client-fetched page updates
without a server navigation for each tag; edits still replace the same history
entry. Add/remove actions read the current URL to retain rapid successive edits.
Item selection and the existing Back/loaded-count behavior are preserved.

Tags/focus are stored only in the URL and browser session. They are explicitly
removed from durable filter writes and restored alongside session search text.
An explicit empty-list URL preserves list mode after clearing; the header's
single-product submission removes list/focus parameters and displays an active
list notice. Watchlist saving, source schemas, pipelines and schedules are
unchanged. Updated the user guide and API reference.

Query timing probe: five interleaved warm samples on the same isolated 350-row
offline fixture, fetching 48 weekly cards. Median query times were 606.2 ms for
the original single-query code from commit `ca258ec`, 623.2 ms for the updated
single-query code and 721.1 ms for 20 groceries (apples plus 19 unmatched terms),
including the new full-result counts. This is a small synthetic measurement,
not a production latency guarantee or a benchmark of arbitrary 20-term lists.
Temporary baseline/measurement source files were removed after the probe.

Initial default-concurrency `npm test`: 208/209 passed. An existing product-edit
test returned 503 from a worker with a 10-second timeout during the loaded run;
all eight tests in that file passed on isolated retry, including the write case
in 4.2 seconds. The full rerun with
`node --import tsx --test --test-concurrency=4 tests/*.test.ts` passed all 209
tests in 225.5 seconds. This includes the new term validation, matching,
full-result/focused counts, literal escaping, corrections, comparisons,
duplicate policy and session-preference regressions.

Browser measurements: all 14 existing/new flyer-search scenarios passed on the
first complete rerun (5.3 minutes). The initial run had nine five-second
assertion failures waiting for data, saves or route transitions. The rerun used
an external temporary configuration with a 20-second assertion budget and a
120-second test budget; repository defaults were not changed. It covered
320/1280 px tag views, keyboard/pointer offer selection, no matches, paste
validation, session-only storage, URL precedence, clearing, storage denial,
composition input, stale/error counts and exact item/Back/loaded-count behavior.
The final expanded run passed all 16 scenarios in 1.9 minutes, including the
eight grocery-search cases plus store/category/filter behavior at 320/390/1280 px,
average-filter persistence/invalidation and focus/refresh/item navigation. New
checks confirm rapid additions preserve earlier tags, duplicate input creates no
saved shopping entries, invalid limits return 400, focus changes reset loaded
count and returning from an item restores the loaded count. Across both passing
runs, 23 distinct browser scenarios passed. Reviewed the 320px and 1280px search
control captures; tag wrapping, text, focus rings and removal targets remain
visible, and page-width checks found no horizontal overflow.

Final TypeScript, changed-file ESLint/Prettier, repository hygiene and Git
whitespace checks passed. Browser checks used isolated fixtures and elevated
local-port permission. The full browser suite, production build and live source
refresh were not run. The temporary browser assertion budgets and bounded Node
concurrency are verification choices, not changes to repository test defaults.

## 107. Reference overrides through clarification — December 10, 2026

Review/design checkpoint: clarification currently corrects product fields but
keeps shared reference selections. The Python reference stage uses Statistics
Canada only; custom-reference libraries are private to a browser profile in
USER_DB. Existing reference-replacement intents already provide durable job
tracking, revision checks and shared selection/history writes. “User-defined
category” is implemented using that existing saved custom-reference library.

Authorized plan: recognize explicit reference requests in ordinary text and an
optional `Reference:` line without treating them as product names or quantities.
After the requested clarification finishes, try a unique compatible StatCan
catalogue identity first, then a unique compatible saved custom reference from
the submitting profile. Reuse protected reference-selection writes and persist
private intent metadata additively in USER_DB. Keep newer reference, area, library
and product edits; share only the selected custom snapshot. Unavailable, ambiguous,
incompatible and absent references must receive distinct review feedback, never
an invented reference or price. Keep the existing one-textarea workflow and show
the reference result with its source. Cover precedence, privacy, reload/retry,
stale intents, missing quantities and no-match feedback with offline and browser
checks. Source databases, ingestion jobs and external schedules remain untouched.

Implemented explicit reference sentences and `Reference:` / `Reference category:`
lines as separate targets. Reference quantities and prices cannot alter flyer
arithmetic. Explicit targets bypass optional model family classification; matching
uses the existing StatCan rules in a read-only worker, then a unique compatible
reference from the submitting profile’s private library. Plain product corrections
use the corrected name when no reference target is specified. No match creates
neither a reference nor a price. A selected identity without a reliable quantity
remains non-comparable.

An additive nullable `clarification` column on the existing USER_DB replacement
table stores private job/revision intent metadata. Reconciliation after job
completion is transactional and idempotent, works for weekly and individual
recovery, and runs on recovery/profile reads after reload. It checks source
identity and choice, area, library and manual-field revisions; later removals
also supersede an old confirmation. Only the chosen custom snapshot is shared.
Reference-intent storage failures can warn without preventing the product update.
Existing source schemas and flyer/refresh invocation contracts are unchanged.

The form shows the selected reference and source or an amber **Reference needs
review** message with a **Review reference** link. It distinguishes absent,
ambiguous, incompatible and unavailable references. Reference-only success is a
compact **Reference selected** receipt. Current saved mappings also take priority
over older model candidates in the analysis summary. The review link preserves
the item’s province, and the workflow keeps one primary action.

Measured checks: 182 Python tests and 55 Node tests passed. Eight Playwright
clarification scenarios passed in 23.1 seconds; the three final reference-feedback
cases were also rerun after the link/copy refinement. Coverage includes catalogue
precedence, private-library isolation, selected snapshots, persisted API intents,
real worker matching, no-match feedback, missing quantities, duplicate references,
stale revisions, later manual edits/removals, reload and phone/desktop layouts.
TypeScript, changed-file ESLint/Ruff, formatting, repository hygiene and whitespace
checks passed. Mobile success/review screenshots were inspected. Browser model
inference remains mocked; no model-accuracy measurement or live data correction
is claimed. Initial new browser cases lacked the saved audit required to expose
clarification; adding the fixture preserved the existing eligibility behavior.

## 106. Plain-language product clarification — December 10, 2026

Review/design checkpoint: the user requested plain-text product descriptions that
override ambiguity, focused missing-information feedback and a less crowded form.
The current parser mostly recognizes comma-led names or a model-agreed substring;
uncertainty anywhere in a paragraph can suppress unrelated corrected fields.
The form leads with labelled-field syntax and can show two competing retry/save
buttons plus several simultaneous status messages.

Authorized maintenance plan: recognize product-only descriptions and common
sentences, preserve explicit price/unit parsing and optional labelled overrides,
and keep uncertain/multiple values unresolved. Use one textarea and primary action,
optional examples, advisory price/size guidance after interaction and concise
success/review feedback with text/icons as well as color. Keep partial corrections,
saved drafts, source attribution, protected writes, revision checks and the existing
job/API contract. Verify parser edge cases, real overlay application, keyboard and
mobile browser flows, and relevant type/lint/format checks. Preserve existing work.

Implemented product-only names and common descriptive sentences, including
paragraphs, spelled units, pricing by the pound, package-of descriptions and
currency words. Explicit descriptions override a disagreeing model/OCR name;
the existing name rules can classify the corrected identity. Omitted arithmetic
fields are retained and ambiguous/multiple values remain unresolved. Optional
labelled overrides and raw user attribution remain supported. The clarification
policy is versioned so completed stages do not silently retain older behavior.

The form now uses **Product description** and one **Update product** primary
action that becomes **Retry update** or **Retry analysis** when appropriate.
Examples, technical failure context and separate-field editing are collapsed.
Advisory comparison guidance appears after interaction and permits product-only
updates. Blue informational hints, green saved outcomes and amber unresolved
details include text and icons. Raw review notes remain under a disclosure.
Guidance is below the controls so its appearance on blur cannot move a clicked
button. Existing saved drafts, action tokens, conflicts, hashes and selections
are preserved; endpoint payloads and source schemas are unchanged.

Measured verification: 173 offline Python tests and 10 Node tests passed. Five
Playwright clarification scenarios passed in 20.1 seconds, covering 320/390/1280 px
layouts, keyboard focus, partial descriptions, missing-information guidance,
saved drafts, token mode, failed queue retries and newer manual corrections.
Reviewed mobile screenshots. TypeScript, changed-file ESLint/Ruff, formatting,
repository hygiene and Git whitespace checks passed. Browser inference is mocked;
real overlay application and model-disagreement cases are covered offline, not
claimed as an evaluation of model accuracy.

Regression tests caught a generic instruction being interpreted as a name; these
instructions are now excluded while product-name word boundaries are retained.
An initial browser attempt also exposed feedback-induced layout movement during
clicks; the placement fix and synchronized loading assertions pass the final run.
No live product correction, source ingestion or external schedule was changed.

## 105. Remove purchase-condition checks — December 10, 2026

Investigation/design checkpoint: the user requested removal of purchase-condition
checks while clarifying item 11633. Existing extraction checks flag copied terms,
duplicates and dates; application scans purchase language before checking price
and quantity; clarification also rejects prices based on that language. Saved
warnings continue to appear in the analysis summary and a dedicated disclosure.
This is authorized maintenance of existing analysis, with no new benchmark phase.

Plan: remove purchase-language validation and the capture-coverage prerequisite,
stop purchase terms from blocking explicit corrections, and remove the dedicated
analysis disclosure and review prompts, including obsolete saved warnings. Keep
existing response fields and raw evidence, source identity, capture freshness,
competing-price checks and explicit quantity validation. Version the affected
policies so resumed work reruns validation. Verify with offline Python/Node
regressions, browser fixtures, type checks and changed-file lint/format checks.
Existing uncommitted work is preserved; no source schema, ingestion job or schedule
change is required.

Implementation removes semantic purchase-term warnings, purchase-language gates
and the `conditions_complete` prerequisite for price updates. Explicit labelled
corrections no longer consult purchase terms. The extraction prompt returns an
empty `conditions` list while retaining the existing schema for compatibility.
Raw saved evidence remains intact. Saved obsolete warnings are filtered in item
presentation and recovery; unrelated evidence and reference checks remain active.
Validation/clarification policy versions invalidate affected completed stages.

A read-only Chromium check of the requested live item 11633 confirmed **Details
clarified**, **Checks passed**, no purchase-term review and no purchase-conditions
disclosure, without rerunning analysis or changing saved product data. Its separate
price-reference result still correctly shows **Needs review**. The initial
sandboxed request could not reach localhost; the permitted loopback/browser check
succeeded.

Measured offline verification: 157 Python tests passed across product details,
clarification/recovery, extraction, weekly analysis, reconciliation and item
analysis. All seven Node presentation tests passed. TypeScript, changed-file
ESLint/Ruff, Prettier/Ruff formatting, repository hygiene and Git whitespace checks
passed. New cases cover purchase text with explicit corrections, old saved warnings,
price updates without condition-coverage metadata, and competing prices that still
require clarification.

Browser verification used isolated fixtures: nine of eleven scenarios passed
across the initial run and targeted retry. All six analysis-summary scenarios
passed, including 320/390/1280 px layouts, obsolete saved purchase warnings,
clarified units and missing evidence; the product-evidence/change-log scenario
also passed. The initial run exceeded several 30-second overall limits; retrying
with a 90-second CLI limit passed the three affected analysis layouts. Two broader
editor/history scenarios still failed their separate five-second assertions:
the product-edit case showed **Saving…** rather than its edited heading, and the
manual-reference history case had not rendered its timeline after reload. These
remain validation limitations outside the purchase-condition assertions; no app
or committed test timeout was changed. No live analysis, source ingest or external
schedule was run.

## 104. Analysis cancellation, responsiveness and memory — December 9, 2026

Investigation/design checkpoint for the requested repair of existing analysis:
Unix cancellation signals only direct children and stops escalation once the
parent exits; inherited capture pipes and independently grouped Chromium helpers
can survive. Runtime RSS is measured but never limited. Auto model selection
prefers the larger installed model. Dataset status runs large synchronous history
queries on the web event loop (one local request measured 4.19 seconds), delaying
other requests including cancellation. These maintenance fixes are authorized by
the user's explicit request; no new benchmark implementation phase is proposed.

Plan: retain owned descendant identities through shutdown, escalate and reap on
success/error/cancellation, prefer the small text model, enforce a monitored
2 GiB default budget configurable only within 2–4 GiB, bound inference batching,
and move costly read-only status SQL into a bounded worker. Add offline lifecycle,
memory and responsiveness regressions, then record measured checks here. Existing
uncommitted work is preserved. Source schemas/jobs/schedules remain unchanged.

Implemented owned descendant tracking with retained psutil identities, graceful
parent shutdown followed by forced helper cleanup and process waits on all exit
paths. Escalation continues after a parent exits, preventing inherited stdout
pipes from hanging capture cancellation. The browser stops scheduling offers on
SIGTERM, including signals received during browser launch. Model startup and all
shared extraction/reference requests now check the memory guard. The default is
Smol 500M even when Qwen is installed; explicit Qwen selection retains the same
budget. CPU batch/microbatch sizes are 128/64, with a single model request slot.
The RSS guard samples every 100 ms, stops at 95% of a 2048–4096 MiB configured
budget (2048 default), and fails closed when memory cannot be measured. This is
a monitored process budget; allocation spikes may overshoot between samples,
and it is not a whole-app or OS-enforced limit.

Moved five expensive dataset-history queries into a disposable read-only Node
worker with a 30-second bound, included in production output tracing. Concurrent
status requests share one scan, client status polls do not overlap, and cleanup
controls read current job metadata directly. Existing HTTP payloads, authorization
and source ownership remain unchanged. Reads do not create absent sources.

Measured verification:

- 150 targeted Python tests passed for analysis, capture, extraction, item runs,
  cancellation and recovery. After adding the unavailable-memory regression,
  all 37 control/runtime tests passed (one additional case). Real subprocess
  coverage includes an independent-process-group helper that ignores SIGTERM
  and holds its exited parent's stdout pipe open; unrelated processes survive.
- 51 targeted Node API/data tests and two new read-worker tests passed. The new
  checks execute a slow recursive query while main-thread timers keep running,
  reject writes, and verify connections close after errors.
- 12 Playwright analysis/weekly scenarios passed, including cancellation,
  failed-cancel retry, confirmation, reload/resume and partial progress. Browser
  tests used isolated fixtures. They mock analysis inference; real model checks
  are recorded separately below.
- TypeScript, changed-file ESLint, Ruff, Prettier, repository hygiene and Git
  whitespace checks passed. The production webpack build passed and its tracing
  manifest includes the dataset worker script.
- On this Mac, a real installed Smol text call completed in 25.81 seconds
  including startup and hashing, with peak sampled server RSS of 1007.4 MiB
  under the 2048 MiB budget. A second real call cancelled in 1.47 seconds from
  request start, including the 0.2-second cancellation timer. Both owned servers
  were reaped. These are small smoke measurements, not full-week or other-host
  guarantees, and do not measure factual accuracy.
- A temporary production server using existing local data returned HTTP 202 for
  an idempotent cancel request in 6.9 ms while dataset status completed in
  440 ms. The request's job was already cancelled; this isolates HTTP
  responsiveness from worker shutdown time. The temporary server was stopped.

The declared psutil dependency was missing from the checkout and was installed
into its venv (7.2.2). Initial sandboxed tests could not enumerate processes or
reserve loopback ports; lifecycle/browser validation passed with those permissions.
An initial read-only-worker negative test used DELETE without RETURNING, which
SQLite rejected before executing it; using DELETE RETURNING exercises the actual
read-only restriction and passes.

Also cancelled the user's existing analysis after checking its PID command against
the active job UUID. The durable job reached cancelled, its worker exited, and
zero captured owned helpers remained. Completed evidence was retained. System
VTDecoderXPCService entries predated this run and were not targeted. No source DB
migration, database deletion, ingestion invocation or external schedule change
was performed. Existing Qwen/auto snapshots may require Start Analysis when the
resolved model changes to Smol; model changes keep the existing snapshot
invalidation rule. Native Windows/Linux lifecycle behavior remains simulated.

## 103. Visible toggle states and control consistency — December 8, 2026

The user requested a UI/UX review and implementation of clear active/inactive
toggle states plus related consistency fixes. As with section 60, this is
presentation work on existing features, with no new benchmark implementation
phase. Reviewed README, the plan's existing UI checkpoints, benchmark guidelines
and installed Next.js accessibility, client-component and CSS guides.

Review checkpoint: most toggle buttons already expose `aria-pressed`, but
selection is often communicated only through color. The labelled watchlist
button's text style can override selected white text on a dark background,
and hovering a selected watchlist group replaces its selected background.
Selected data-workflow tabs can inherit an inactive workflow text color.
The mobile filter opener does not expose its expanded state or controlled panel,
and New group lacks the shared Show/Hide disclosure cue.

Implemented a reusable native ToggleButton and shared state indicator. An empty
outlined square becomes a checkmark alongside selection highlighting, without
changing the marker's dimensions or accessible control names. Applied it to
Browse period/categories/units, store/freshness/comparison filters, reference
sources/weight units, monthly inspection and watchlist groups. Shared Button
adds the same marker for pressed controls and an arrow for expanded controls.
Saved-offer buttons retain their existing distinct bookmark icons and labels.
Fixed selected watchlist contrast and hover, strengthened tab backgrounds and
underlines, exposed mobile filter expansion, and aligned New group and More
with existing disclosure states. Freshness rows reserve space for their marker.

Routes, URL state, preferences, Back behavior, native checkboxes, comparison
semantics and ingestion contracts remain unchanged. Existing unrelated work in
the working tree is preserved.

Measured verification:

- All 176 Node tests pass with
  `node --import tsx --test --test-concurrency=1 tests/*.test.ts`.
- TypeScript, changed-file ESLint/Prettier, repository hygiene and Git whitespace
  checks pass. The webpack production build passes.
- All 27 targeted browser scenarios pass across the final main run (24 passed)
  and the three watchlist cases rerun after narrowing an ambiguous test selector.
  Coverage includes nine new toggle-state cases and existing Browse, data-tab
  and analysis-recovery regressions, at 320, 390 and 1280 px. Checks cover visible
  checkmarks, keyboard activation, selected hover, watchlist text contrast, tabs,
  source and unit selection, persistence, focus return, page overflow and marker
  containment within each button. Reviewed phone and desktop captures.
- Rendering checks caught a shrinking unit button and a slightly clipped month
  marker at 320 px. Segmented buttons now wrap without shrinking their contents;
  month buttons use a tighter gap. Color assertions wait for transitions.

The initial parallel Node run passed 169/176, with Python worker timeouts and
dependent recovery failures under heavy machine load. Sequential rechecks and
then the entire sequential suite pass without backend changes. Initial browser
startup/loading timeouts required a temporary configuration outside the repository
with longer startup/assertion limits. The normal test configuration and product
timeouts were preserved. The full browser suite was not run. All browser writes
used isolated fixtures; no live ingestion, external job or schedule was changed.

## 102. Purchase-term warning and analysis review — December 7, 2026

### Phases 1–2 findings and proposed process

The user requested an explanation and pipeline review, with membership-only
pricing excluded from the analysis checks. Read-only replay of item 8759 found
no membership text in its structured popup or OCR and an empty extracted
conditions array. The sole restriction-regex hit is the isolated OCR word “ou”.
Application consequently returns before checking source price and quantity,
then the clarification merge saves the explicit corrections but retains the
generic purchase-condition review. The UI maps that review to the fixed
“Check membership and purchase terms” explanation.

An offline scan of the latest 1,199 saved records found 438 with that generic
application warning. Of those, 164 have no extracted conditions and only
“or”, “ou” or “from” regex hits. Some are genuine alternative-product titles,
so this count measures broad-word triggers. Confirming false positives requires
reviewing each offer. Fourteen warned records contain a membership-word regex hit.

Related findings:

- The extractor preserves visible membership wording, while application treats
  any purchase term as a reason to withhold automatic price and quantity.
- Benchmark comparison can calculate a conditional offer, but the web overlay's
  benchmark adjustment withholds a changed conditional price. Custom comparison
  calculates it and labels it conditional. These paths apply different rules.
- The reference shortlist starts with the source name. Final reference
  application requires the effective extracted name to agree with that source.
  On 8759 the family classifier confirms pork shoulder, but the corrected name
  “PORK SHOULDER” differs from “PORK SHOULDER MEAT” and reference application is
  absent. Capture identity and corrected product identity need distinct checks.
- Clarification policy changes invalidate extraction cache keys, which can
  repeat model work even when saved extraction and OCR remain usable.

Proposed implementation follows capture and source-identity verification,
extraction, explicit corrections, effective-offer quantity normalization, then
reference selection and calculation. Membership wording becomes descriptive
offer metadata, with no eligibility check or membership-only review warning.
Checks that affect arithmetic remain, including competing amounts, unclear
per-unit bases and multibuy quantities. Each review reason should identify the
affected field and the actual evidence. Standalone conjunctions and generic
website text cannot establish a purchase condition.

Use the effective corrected product for matching, preserving the source capture
and user attribution independently. Version validation and reference stages
separately so rule changes can reuse extraction. Regression cases should cover
8759's isolated “ou”, member-only prices, competing member/non-member amounts,
minimum purchases, explicit corrections, genuine product alternatives and
conditional comparisons through both standard and custom references.

This checkpoint records a review and proposed behavior. Measurements came from
saved local evidence and offline replay.

### Implementation

The user authorized implementation. Membership wording and maximum purchase
limits are now informational in offer validation. The extractor retains its
visible condition text. Missing membership wording no longer creates a review
issue. Multibuy, minimum-purchase, additional-purchase and starting-price
expressions still require an explicit basis, with the detected expression
shown in the review message. Competing visible prices include the amounts
that need clarification. Isolated conjunctions and origin wording no longer
trigger a purchase-condition warning.

Reference shortlisting now uses explicit corrected fields and normalized
quantities. Final application verifies the source capture independently of
the corrected product name, then checks the effective offer against the
selected family and compatible catalog units. Corrected conditional offers
can retain calculated comparisons and their conditional label.

Validation and reference policies have separate cache versions. Older saved
extraction outputs can be reused when their offer fingerprint, settings and
clarification revision agree. Existing saved warnings receive the new rules
when their offers are reprocessed.

Retried item 8759 through the local application. It now reports checks passed
with an empty review list and retains $2.30 per pound. Reference 42,
“Pork shoulder cuts, per kilogram”, was applied. The worker recorded one
extraction cache hit. A live browser assertion confirmed “Details clarified”
and the absence of the purchase-term review prompt.

Measured verification passed with 444 Python tests, 176 Node tests and 11
targeted Playwright scenarios. Regression coverage includes informational
membership and maximum-limit text, a member label copied with the price,
competing member/non-member amounts, minimum purchases, French multibuy
wording, corrected-name reference selection and validation cache reuse.
TypeScript, ESLint, Prettier, Ruff, repository hygiene and whitespace checks
passed. The browser scenarios include the recorded membership text in the
evidence view while the offer's detail checks pass.

## 101. Corrected offer text — December 7, 2026

### Phases 1–2 checkpoint

Item 8759 has a saved correction of “PORK SHOULDER, $2.3 per lb”. Three
single-product retries stopped at the weekly snapshot check before applying it.
The saved model result still says “20LB+”. The resolver also requires the model
to echo each correction, accepts only whole-dollar or two-decimal prices, and
can interpret the “1lb” in “per 1lb” as a package.

Scope targeted recovery to the selected offer and its saved revision, retaining
the original weekly report and sibling results. Parse explicit corrected names,
prices and units independently of model agreement. Keep purchase terms and raw
evidence visible, distinguish per-unit pricing from packages, and provide an
explicit field format for corrections that are hard to express in prose.
Exercise both the worker and the saved item, including stale and ambiguous cases.

### Results

A single-product retry now checks the current offer fingerprint, eligibility
and clarification revision. It can reuse compatible capture evidence after
other flyers expire or the weekly settings change. The worker selects the
latest clarification for that exact offer across saved runs. A changed source
fingerprint starts with its own evidence.

The corrected-offer reader recognizes package sizes, rate denominators and
currency directly. The form accepts labelled fields and gives a validation
message for conflicting or invalid entries. The Analysis tab shows the
resulting values alongside the original evidence, and the save confirmation
identifies fields resolved from the user's input.

Retried three existing corrections through the local app and verified the
served item data. Item 8759 now uses $2.30 per pound ($0.51 per 100 g),
item 5600 uses $8.99 per pound, and item 5717 uses $6.99 for 750 g. A browser
check of item 8759 confirmed “per lb” in the clarified quantity and “20LB+”
in the source description. Its separate purchase-condition review is still open.
The fourth saved clarification belongs to an expired scallop offer whose
manual package size already records 4.54 kg.

All 424 Python tests, 175 Node tests and 10 targeted Playwright scenarios
passed. The regressions exercise a disagreeing model, an expired sibling
flyer, a changed target, cross-run clarification reuse, explicit field
validation and the rendered quantity beside the original model reading.
TypeScript, ESLint, Prettier, Ruff, repository hygiene and diff checks passed.

### Follow-up checkpoint

Application still gives every existing manual field unconditional precedence.
A newer explicit clarification can therefore resolve the extracted quantity
while leaving the saved quantity at an older manual value. Use the manual
values captured when clarification was saved as the replacement boundary.
Apply the explicitly corrected field when that boundary still agrees, and
retain edits made afterward. Test existing quantity and price corrections,
concurrent edits and idempotent retries through the real overlay writer.

The writer now applies explicit name, price and quantity corrections over the
manual values present when the clarification was submitted. A later manual edit
is retained, and the form allows resubmitting the saved clarification to replace
it. Repeated application and a later analysis run produce no duplicate changes.
Correction policy version 3 invalidates previous application checkpoints.

Final checks passed with 426 Python tests, 175 Node tests and 10 targeted
Playwright scenarios. TypeScript, ESLint, Prettier, Ruff, repository hygiene
and whitespace checks also passed. Replayed the three saved corrections through
the local app after this change. All three report their clarified fields as
applied, with the price and quantity bases recorded above. Item 8759 retains its
purchase-condition review.

## 100. Curated matching and regression coverage — December 6, 2026

### Phases 1–2 checkpoint

Read-only inspection found retained bilingual titles for berries, squash, Napa
cabbage, mini cucumbers, onions and named pear varieties. The Custom-reference
suite exercises organic garlic, but few other actual bilingual identities.
Browse tests exercise a rice cooker. Capture tests miss the newly curated
points promotions and faux-fur blanket. Stored benchmark decisions also show
prepared apple snacks matched to apples and frozen corn dogs matched to corn.

Use distinct flyer titles as offline test inputs, paired with independently
specified expected identities, ambiguous offers and similar grocery titles.
Extend the produce vocabulary for verified equivalents. Exercise the shared
capture policy in both runtimes, and exercise food filtering through Browse.
Apply the exact-name matcher selector correction from section 99 before adding
reviewed exclusions. Check that genuine ingredient offers still match through
the same matcher. Keep quantities, purchase terms and manual edits intact.

### Results

The Custom-reference tests now include 26 bilingual produce titles verified
verbatim in the retained flyers. Examples span berries, Napa cabbage, parsnips,
sweet potatoes, white mushrooms and named apple and pear varieties. The
vocabulary translates eight whole terms before splitting titles into words,
preserving compound names such as “pommes de terre”. Counterexamples cover
different varieties, mixed offers, preparations and incompatible units.

Corrected absent-key handling in matcher 1.3.2. Tests cover case-insensitive
exact names, offers with either or both IDs missing, and precedence across
all three selectors. A read-only replay against the retained flyer and StatCan
catalogues verified that the twelve shipped exact-name exclusions remove prior
matches for sixteen rows. Examples include egg tarts, apple snacks, frozen
corn dogs, a kiwi-or-cabbage offer and mini cucumbers compared by the piece.
Persisted snapshots receive the revisions on the next matcher rebuild.

Browse regressions check that cookware, a cookie sheet and French sock offers
drop out of food-only results while groceries remain visible and All offers
retains the original entries. Python and browser-side capture verification now
share sixteen labelled offer cases. Item-history regressions exercise the new
capture explanations.

Measured offline results:

- All 403 Python tests and all 175 Node tests passed. Node ran with a
  concurrency limit of two.
- All 65 golden matcher decisions agreed with their expected results. The
  fixture yielded 28 positive predictions, all correct (43.1% coverage).
- TypeScript, ESLint, repository formatting and hygiene, Ruff lint and format,
  and diff whitespace checks passed.

Verification used offline fixture databases and read-only source inspection.
The live derived database was not rebuilt.

## 99. Curated data review — December 6, 2026

### Phases 1–2 checkpoint

Reviewed the eight curated JSON files and their readers against retained flyer
titles. Examples include a salad spinner classified as produce, a stainless
steel milk pan classified as dairy, bilingual produce titles with equivalent
English and French names, and a blanket whose title starts with “Couverture”.
The capture worker also emits two failure codes missing from its message table.

Revise the affected Browse, identity, produce vocabulary and capture rules.
Check titles through the same SQLite globs, token normalization and regular
expressions their readers use. Preserve manual correction identities and audit
history. This request covers seed maintenance within the existing feature.

A read-only comparison check also found “Egg Tarts” matched to eggs and
cranberry almond tarts matched to almonds. The existing exact-name override
format can express these exclusions. With an active rule, however, the matcher
compares missing item and source keys as equal, even for an unrelated title.
The golden suite exercises callers without those keys. Adding the first
exclusions safely requires checking selector presence in the matcher, then
testing unrelated, matching and partially identified offers.

### Curated changes and measured checks

The new Browse exclusions matched six additional distinct retained titles, all
kitchenware. They cover a dairy-labelled milk pan and a produce-labelled salad
spinner without excluding buttermilk pancakes, pan-seared fish or skillet
gnocchi. The electronics rule now covers the singular “smart watch” as well as
the plural and recognizes the retained Garmin fitness tracker.

Six French produce tokens now resolve to their English equivalents for analyzed
Custom references. Direct checks covered accents, plurals, bilingual duplicates,
organic and Hass qualifiers, mixed offers, and juice versus fruit. Capture
policy v2 recognizes two retained points promotions and allows a faux-fur
blanket title through the page-label check. The message table now covers all
11 literal browser capture error codes.

All eight JSON files parsed with duplicate-key detection. Each of the five
price keys and five category keys exactly matched a retained source record.
Both files contain two audit events. All reads of the retained databases were
read-only.

A fixture with an “Egg Tarts” rule reproduced the selector issue: an unrelated
“Apples” item without IDs received the same override. The default seed still
contains no forced matches or exclusions. Enabling the first rule is pending
the matcher correction described above.

The Node suite passed 170 of 173 on the first run. The job enqueue and product
edit subprocesses timed out, and the subsequent edit visibility assertion also
failed. Both affected test files passed all 12 tests on a sequential rerun.
The focused Python run passed 175 of 176. The matcher worker exceeded the
test's ten-second polling deadline twice. Its second job finished with all
350 fixture items comparable, and the test passed when rerun alone.
Repository hygiene, changed JSON formatting and diff whitespace checks passed.

## 98. Documentation and screenshot review — December 6, 2026

### Phases 1–2 checkpoint

The requested work is a documentation review and screenshot refresh. Current
guides already cover the new Browse and Statistics Canada search suggestions,
shopping references and native email drafts, but the November 26 screenshots
predate those changes. The capture script assumes current matched produce and
an active Watchlist offer, so it cannot reproduce the gallery once stored offers
expire. The release guide also embeds checkout-specific remote/branch claims.

Revise current instructions against the routes, components and local launchers;
keep historical plans and the supplied benchmark brief as historical evidence.
Refresh the existing five browser captures and add Price trends, search
suggestions and shopping-reference views. Extend the capture script to select
an explicitly labelled retained week when no current comparable offers exist,
and record the actual routes, source period and viewport sizes. Use an isolated
personal database and worker/overlay paths; read existing sources without
downloading, analyzing or editing them. Verify the production preview, capture
assertions, local links, formatting and repository hygiene. This is authorized
documentation/capture maintenance; no benchmark implementation is proposed.

### Delivered changes and verification

Reviewed current guides against the routes, components, launchers and deployment
configuration. Revised the README, documentation index, setup/user/API guides,
architecture, matching, analysis, operations and release instructions. Clarified
flyer versus source-product search, selecting history versus saving reference
products, the 100-product list limit, complete email drafts, and rereading local
prices versus refreshing upstream. Corrected analysis download button names and
weekly experimental-category versus individual-item eligibility. Replaced stale
remote/branch assumptions with checkout inspection commands and noted that
environment examples are for new setups. Historical plans and the original brief
retain their dated evidence.

Refreshed all five existing screenshots and added four: flyer suggestions,
Price trends, source-product suggestions and shopping references. The capture
script now requires an actual numeric comparison, chooses a retained week when
the current week has none, uses unambiguous input/listbox locators, checks
horizontal overflow and records all nine routes/viewports and source provenance.
The measured capture uses November 19–25, 2026 flyers and September 2026 Ontario
averages. Dates and expired-offer labels remain visible. Reproduction instructions
isolate personal data, state, raw-output and correction paths and include a
temporary-output review command.

Measured checks: the production Webpack build passed with TypeScript checking.
All nine Chromium captures completed against that build with their browser
assertions and no page errors; reviewed all nine views and adjusted framing for
complete comparison bars, the chart and sharing controls. PNG signatures and
dimensions agree with capture metadata, including the 390px mobile Watchlist.
Repository/local Markdown destination checks, the full configured Prettier check,
targeted capture-script ESLint, Node syntax and whitespace checks passed. Early
capture attempts exposed native-select/input locator ambiguity; the final run
uses explicit combobox and suggestion-listbox roles. Build-generated additions
to tsconfig were removed after verification. Source databases were read-only;
sample saves used a new browser profile in isolated temporary storage. No live
source refresh, analysis, email delivery, external scheduling or application/API
implementation change was made. The full unit/browser suites, live upstream
checks and deployment-host acceptance were not run for this documentation task.

## 97. Statistics Canada product suggestions — December 6, 2026

### Phases 1–2 checkpoint

The user requests the same search interaction on Price trends using Statistics
Canada products. The existing `/api/statscan/products` endpoint already supports
bounded, token-based source-product search and category filtering independently
of flyers. `StatscanExplorer` currently submits a plain input; selecting a
catalogue link opens the product's history using the current region and month.

Add a debounced, eight-result product dropdown using that source-only endpoint.
Reuse the existing search/dropdown presentation and keyboard conventions, with
original product labels (including published sizes) and category illustrations.
Select a suggestion to open its price history; Enter/Search without a highlighted
suggestion still submits the text. Retain category filtering, geography, reference
month, selection/list state, URL history and existing manual Reload prices behavior.
Provide loading, empty, error/retry and stale-request protection. Suggestion rows
identify products; prices and their source context remain in the existing detail
view. No flyer lookup, ingestion, schema change or live source refresh is needed.

This is the requested UI follow-up to the delivered explorer, authorized by the
user's instruction to apply the same change. Verify source-only requests,
keyboard/pointer behavior and retained URL/list state with offline fixtures,
then record measured results here.

### Delivered changes and verification

Added `StatscanProductSearch` to the existing explorer search form. It requests
only `/api/statscan/products`, debounces drafts by 250 ms, limits suggestions to
eight and applies the selected category. Original labels retain published sizes;
decorative category artwork and a Statistics Canada label identify each result.
Arrow keys/Enter and pointer selection open the existing history view. Escape,
ordinary submission, Clear, saved shopping references and browser history retain
their existing roles. Aborted/superseded requests cannot repopulate a newer query;
errors offer Retry products. Manual Reload prices invalidates suggestions too.
The dropdown is bounded to the search row within the catalogue panel.

Measured checks: all 18 Price trends/shopping-reference browser tests passed,
including two new mobile/desktop suggestion-selection cases and failure/retry/
superseded-response coverage. Those cases assert no `/api/items` requests from
the StatCan search and verify category, geography, reference month and Back
behavior. All 10 focused StatCan Node tests passed. Typecheck, targeted ESLint,
Prettier, repository checks and whitespace checks passed. Reviewed dropdown
captures at 320px and 1280px. The first run exposed a one-pixel narrow-screen
overflow, fixed by anchoring the dropdown to its search row, and an ambiguous
test locator, corrected to use the input's accessible name. Final browser run:
18 passed in 31.1 seconds. No source data was fetched or modified; browser checks
used generated offline fixtures and local-server permission. The full browser
suite and production build were not run for this UI change.

## 96. Keep Email list available for long lists — December 5, 2026

### Phases 1–2 checkpoint

Shopping references and Watchlist share an app-defined 1,800-character
email URL cap that hides Email list for longer content. Remove that gate
from the shared helper and both screens. Pass the full list into the
native email link and retain Copy list and Download text. Verify the
complete body above the previous cap in offline tests without sending mail.

### Delivered changes and verification

Both screens now keep Email list available for non-empty, ready lists and
encode the entire body without an app-defined length cap. Copy and Download
remain available. The app hands off a native draft link, so the browser or
mail app still controls whether it accepts the link.

All seven focused Node cases passed, including an encoded Watchlist with
100 rows. Both Watchlist email/PDF browser checks and all seven Shopping
references browser checks passed. The long-list browser case confirmed
that the link exceeded 1,800 characters and its decoded body exactly
matched the text download. One broader Watchlist comparison case hit the
development suite's 30-second timeout while waiting for reference data.
It passed in 57.4 seconds on an isolated retry with a 90-second budget.
TypeScript, targeted lint, formatting, repository and whitespace checks
passed. No email was sent.

## 95. Match Watchlist email sharing — December 5, 2026

### Phases 1–2 checkpoint

Watchlist uses a native Email list link that opens the default mail app with
the subject and complete list filled in. The recipient is chosen in that app.
Shopping references added a recipient form and a separate file workflow, so
its first click does something different.

Use a native email link for Shopping references and share the existing
Watchlist URL length check. For lists too long to fit, offer the complete
text through the existing copy and download actions as Watchlist does.
Retain the current reference content and illustrations. Verify both screens
with offline browser fixtures, including a long list and complete draft
contents, without sending email.

### Delivered changes and verification

Shopping references now uses the same native email link and length check as
Watchlist. The draft contains the reference subject and complete list, and the
recipient is chosen in the email app. Long lists keep the complete copy and
text download actions. The separate recipient form and MIME download were
removed as part of matching the Watchlist flow.

All 10 production browser tests for Shopping references and Watchlist sharing,
and 12 focused Node tests, passed. Browser checks verified the direct mailto
target, its unaddressed subject and full body, and the long-list text download.
The production build, TypeScript, targeted ESLint and Prettier, repository and
whitespace checks passed. No email was sent during verification.

## 94. Addressed email and illustrated shopping references — December 5, 2026

### Phases 1–2 checkpoint

The current email link opens a draft with an empty recipient and switches
to an unaddressed .eml file for long lists. The app has no configured mail
delivery service. Add an Email list action with one recipient field. A short
list opens a draft addressed to that person in the user's email app. A longer
list downloads a complete addressed draft. The user sends it from their email
app. Keep the address in the form for the current interaction only.

Reuse the catalogue's category illustrations in the shopping review. Move
shared attribution to one short Source details disclosure. Keep geographic
scope and reference dates by the prices, along with quality warnings, and show
individual source notes only when they add information. Verify addressed drafts,
including encoded recipient characters and long-list downloads, with offline
fixtures. Do not send test email.

### Delivered changes and verification

Email list opens a recipient form. A short list launches the user's email app
with the recipient, subject and complete text. A long list downloads the same
content with an addressed To header. The form validates a single address,
encodes the URI recipient and uses CRLF in its body. The address stays in the
browser form and is cleared when the form closes. See
[RFC 6068](https://www.rfc-editor.org/rfc/rfc6068#section-2).

Shopping cards show existing category art. The common Source details section
contains the short price caveat, table link and licence. Relevant explanatory
product notes retain their own disclosure. Numeric footnote references and
technical member IDs no longer appear in the shopping cards. Price, period,
geography and material flags remain visible.

- All 15 production browser cases and 10 focused Node tests passed. Verified
  the complete addressed short draft without opening an email app and decoded
  the downloaded addressed long draft. Checked invalid or multiple recipients,
  Unicode list text, source links, illustrations and unchanged export formats.
- Inspected the email form and meat and produce cards on the running app at
  320 px using a mocked profile. The page had no horizontal overflow. The
  production build, TypeScript, targeted lint, formatting, repository and
  whitespace checks passed. The first parallel typecheck raced the build's
  generated route types and passed on retry after the build completed.

## 93. Reference month and concise shopping list — December 5, 2026

### Phases 1–2 checkpoint

Price trends already exposes country, province and city selection through
Region. The chart year affects history only, and the shopping list currently
always uses each product's latest usable observation. The text preview also
repeats source and technical details for every item.

Add a bookmarkable Reference month beside Region using months actually present
in the imported dataset. Keep Latest available as the default. An explicit
month applies to the chart's headline and every shopping reference, with no
substitution for missing or withheld prices. The chart remains an annual
history. Keep the profile selection independent of the chosen period.

Use a short preview with one line per product and compact print, text and email
exports. Preserve place, period, package basis, calculated units, material
quality warnings and attribution. Keep product notes and series identifiers
under Source details. Check the exact month and province, missing observations,
export consistency and the phone layout in offline fixtures.

### Delivered changes and verification

Region and Month are adjacent in the toolbar. The imported catalogue supplies
the month options in descending order. The list route accepts a validated
optional month and queries that exact period and geography. The chosen month
also updates the chart headline and initial inspected point when that year is
available. Exact-month lookups retain quality flags for unusable observations
and leave their prices unavailable.

Preview list, text download, clipboard and email share the compact format.
Print uses the same price summaries in a table with space for store prices.
Entries retain the published basis and labelled conversions. Exact periods and
regions appear once above the list. Latest available shows each product's month
and any older-reference warning. Attribution and licence links remain in all
formats, while import timestamps, series identifiers and product notes stay in
the on-screen source details.

- All 14 production browser checks passed at phone and desktop widths.
  The exact-month case checked an available Ontario price, a missing
  Ontario month, the same month's Canadian price, reload persistence,
  and a return to Latest available. Other cases verified text, clipboard,
  email, PDF and manual reload behavior.
- The running app returned four Ontario chicken prices for August 2026
  with all four observations dated in the requested month.
- Eight focused Node tests passed, including withheld observations and
  invalid months. The final webpack build, TypeScript, targeted ESLint,
  Prettier, repository and whitespace checks passed. The first development
  run exposed a chart prop shadowing the month formatter. Renaming the prop
  resolved the issue before the final build and browser run.

## 92. Simpler and stable Price trends — December 5, 2026

### Phases 1–2 checkpoint

Price trends increments its reload revision every 60 seconds, on browser
focus and on dataset-change events. This clears the visible catalogue,
series and shopping prices while requests run, which explains the recurring
layout movement. Product searches also temporarily hide an unrelated chart.

Remove those automatic price reloads and offer a manual reload beside the
shared region control. Keep the chart and list available while changing only
the product search or category. Exact geography and source-generation checks
still govern price and export availability. Profile saving and sync retain
their existing behavior.

The stored source contains 110 products across 14 categories, so add one
category filter that works with text search before pagination. Use the
existing category artwork, chart illustration and palette. Simplify the
shopping review into compact rows with a prominent price, date, clear source
warnings and a disclosure for supporting details. Preserve full provenance
and existing output formats in downloaded, printed and email lists. Verify
the filter and exports at phone and desktop widths, and check that advancing
the clock, changing focus and emitting a dataset-change event leave prices in
place until a user requests a reload.

### Delivered changes and verification

Price trends now keeps the current view on idle, focus and dataset-change
events. The shared toolbar exposes Region, Reload prices and the selected
product count with a link to the review. The category filter combines with
search before pagination and is included in the URL. Search-only changes
retain the current chart and shopping prices when the source generation
stays the same. Selecting a different region or explicitly reloading still
checks the prices before enabling exports.

The catalogue uses existing grocery illustrations and a mint background for
checked products. The history panel and review emphasize price, unit and
month. Source warnings use text and color. Technical details and the full
preview are folded into disclosures. Print/PDF, text, clipboard and email
retain the complete source attribution and details.

- All 13 offline Price trends and shopping browser checks passed. The
  regression advanced the clock by 65 seconds, emitted focus and dataset
  events, and observed no price requests. Category selection fetched only
  the catalogue. Manual reload fetched the catalogue, chart and list.
- All five shopping browser checks passed again after the mobile layout
  refinements. Reviewed 320 px and 1280 px screenshots and checked for
  horizontal overflow. Export content, clipboard, email draft and PDF
  generation passed in the browser.
- The running app returned four chicken products for the meat category
  search and reported 14 available categories. Eight focused Node tests,
  the webpack production build, TypeScript, targeted lint and formatting,
  repository and whitespace checks passed.

## 91. Shopping reference lookup and selection recovery — December 5, 2026

### Phases 1–2 checkpoint

The local development endpoint returned HTTP 503 for the reported nine
chicken and beef product IDs. Its Turbopack log shows a missing runtime export
for `hasStatscanPriceBasis`. Direct reads of the same stored series succeeded
for Ontario and Canada. The active development bundle and current source code
therefore disagree. Move the pure basis check into its own module so the route
uses a new module dependency, then check both the running and clean dev builds.

The shopping panel currently depends on the active search response for source
metadata. Changing the search temporarily discards that metadata, aborts price
loading and replaces names with raw IDs. Retain the latest source metadata while
searching and let the explorer request a compact catalogue label index. Show
product names and clearly labelled removal controls during price lookup or
failure. Keep the saved ID format and existing URL and export contracts. Hide
exports during region and source changes until the current prices are verified.
Verify the complete chicken-to-beef path with the stored source and test a
deliberate list failure independently of product search.

### Delivered fix and measured checks

The shared reference-price check now lives in a dedicated module used by the
list route and the export formatter. The running development server returned
HTTP 200 after the code update for the same nine IDs that returned 503 before
it. The UI keeps the last catalogue metadata during searches, and the optional
catalogue label index identifies saved products outside the current search.
While price lookup is pending or fails, the review shows product names and
removal controls with a single status message. Unresolved names are grouped in
the status area until the source becomes available.

- The browser reproduced the reported four chicken and five beef selections on
  the running app using the stored source and intercepted profile writes. At
  320 px, all nine exports became available. A forced 503 after reload preserved
  names across the search, hid the export actions, and recovered on retry.
  The run measured no horizontal overflow or browser exceptions.
- All 12 offline development browser tests for Price trends and shopping
  references passed, including the error and reload regression. All 19 focused
  Node tests passed. TypeScript, targeted ESLint and Prettier, repository and
  whitespace checks passed.

## 90. Offline Statistics Canada shopping references — December 5, 2026

### Phases 1–2 investigation and design checkpoint

The requested workflow belongs in the existing `/trends` explorer: its catalogue
already supports source product IDs, pagination, exact geography and shareable
navigation. The Watchlist has print/PDF, text download/copy and email-draft
patterns, but requires flyer offers or shopping needs. Reuse those interaction
patterns for a separate source-product selection, without making shoppers find a
flyer offer first. A standalone text download works offline without installing a
service worker or depending on access to the running application.

Use labelled catalogue checkboxes to build a private selection across searches
and result pages, with removal in a review panel. Save up to 100 product IDs under
one additive personal-data key using the existing profile, validation, conflict,
export and restore infrastructure. Retain existing URL parameters and region
selection. Request the selected prices together through a bounded read-only
endpoint, within one source transaction, to avoid per-product HTTP requests and
mixed source generations. Region changes must hide superseded values while the
new list loads; unavailable products/regions must stay explicit rather than
silently substituting Canada or dropping a selected product.

Show each selected product's latest usable monthly observation, the published
package basis plus calculated standard-unit comparison prices (kg/lb, L or each),
region, reference month, older-period warning, quality flags and product notes.
Use the same complete content in printable output, text downloads, copy and
email drafts, with source attribution, table/licence links and the caveat that
averages include promotions and are not current store offers. Source quality is
not a flyer-match confidence rating: this list involves no automatic product
matching. Unknown units and withheld observations must not become numeric
shopping references.

Prefer the browser print dialog and the app's existing email-draft approach over
server PDF rendering or an email delivery service: both fit the current local
hosting model and need no new dependencies, credentials or recipient storage.
[MDN documents browser printing](https://developer.mozilla.org/en-US/docs/Web/API/Window/print).
Email drafts require an email app; long encoded links should fall back to the
complete downloadable/copyable text, never silently truncate. No email will be
sent by the application or during verification.

Implementation is included in the user's explicit request to investigate and
implement this workflow. Present this checkpoint before code changes, then build
and verify it in that authorized scope. Acceptance targets: selection survives
navigation/reload and personal-data restore; all output includes actual prices
and provenance; empty/missing/flagged data and request failures have clear states;
phone/desktop selection, download, print/PDF and email fallback work in offline
browser fixtures. Run relevant Node tests, TypeScript, lint, format, repository
checks and a production build; record measured results below. No source schema,
ingestion job, refresh policy or external schedule needs changing.

### Delivered workflow and verification

Added labelled catalogue checkboxes and a shopping-reference review panel to
`/trends`. A private, validated 100-product selection uses the existing profile
store and personal-data export/restore. Search/page/selected-series URL contracts
are unchanged. Added `GET /api/statscan/list` to load all selected products in one
read-only source transaction, retaining request order and explicit missing-product
entries. One indexed history query reuses the existing quality rules; it does not
make per-product requests or query flyer/matcher files. Unknown/incompatible
package bases, withheld values and unusable source observations cannot become
numeric shopping references.

The review, print/PDF, complete UTF-8 text and email contents share one reference
model, including published prices, calculated standard units, source quality,
region, month, notes, older-month caveats and attribution. Text/PDF files work
without the app. Short email links prefill the whole list; longer lists offer a
complete MIME `.eml` draft instead of truncation, plus copy/text fallbacks. `.eml`
editing varies by mail client, so the guide explicitly explains copying the text
when a client opens the file as a received message. No recipient is stored and
no email delivery service is introduced. Superseded geography/selection responses
cannot enable exports from stale values. Loading/errors retain removal controls.

Read-only timings on the stored 110-product/142,740-observation source, Ontario,
one warm-up discarded and 20 in-process DAL calls including JSON serialization:

| Selected products | Median | Nearest-rank p95 | JSON bytes |
| --- | ---: | ---: | ---: |
| 1 | 504 ms | 707 ms | 929 |
| 25 | 610 ms | 1,106 ms | 16,246 |
| 100 | 1,163 ms | 1,947 ms | 63,577 |

These are measured on this run's unusually slow filesystem, not HTTP/production
host promises; Next also reported slow-filesystem startup. EXPLAIN uses
`prices_geo_product_month (geography_id=? AND product_id=?)` with a temporary sort
for newest-first traversal. Existing Browse endpoint behavior and matcher
coverage/precision are unchanged and were not remeasured.

Final verification:

- **172 distinct Node cases passed across runs.** The final full suite passed
  171/172; its existing fresh-project worker enqueue exceeded its execution
  budget (503 instead of 202). The unchanged fresh-project file then passed
  2/2 in isolation. All eight existing item-action checks passed on isolated
  retry after earlier concurrent worker timeouts. All 19 focused source,
  selection/export and personal-data tests passed. The initial new selection
  isolation failure was corrected by placing it before the existing shared
  quota-population test; it passes in the final full run.
- **15 distinct production browser scenarios passed across runs; final new
  shopping-reference suite 4/4 passed.** Checked selection across search, paging
  and reload, private persistence, keyboard input, explicit missing products,
  exact regional prices and calculated kg/lb units, clipboard and downloaded
  UTF-8 contents, complete short email links and long `.eml` draft contents,
  actual PDF generation, print-only contents, empty selections, retries and
  superseded/generation-mismatched requests. Existing Price trends search,
  geography, chart/year, URL/back behavior and Watchlist sharing checks passed.
  The first paging test accidentally checked the still-visible old checkbox
  before navigation completed; targeting the next product by its accessible
  name fixes the test. No application paging workaround was needed.
- Reviewed final 320 px and 1280 px screenshots; measured no horizontal overflow.
  Existing explorer checks also passed at 390 and 768 px. Printing hides the
  catalogue, controls and navigation and retains source/caveat text and space
  for handwritten store prices.
- Final webpack production build, TypeScript, ESLint, full Prettier plus final
  changed-file checks, repository checks and whitespace checks passed. The
  retry path was refined to reload catalogue metadata as well as selected prices
  after a generation change, then rebuilt and verified in the browser.

Initial browser startup was sandbox-denied, then development startup exceeded
120 seconds on the slow filesystem. Verification used an authorized loopback
production server with temporary offline fixtures and a temporary configuration
allowing 300 seconds for server startup and 90 seconds per test. These temporary
host allowances do not change repository test defaults. The server was stopped
automatically after the tests. No live upstream calls or email sends were used.

No source schemas/data, ingestion invocation, refresh job, external schedule,
recipient data, dependency or public deployment was changed.

## 89. Project structure and Docker deployment — December 5, 2026

### Investigation and design checkpoint

The deployment review found a coherent existing split: `app/` owns routes,
`components/` UI, `lib/` application/data access, and `grocery_pipeline/` Python
workers. Moving these under a new `src/` tree would add import and working-directory
risk without solving a deployment problem. Keep those entry points and the root
`flyer_ingest.py` invocation. Add a clearly bounded container/deployment layer and
a maintained structure guide instead. No benchmark behavior or source schemas
need to change.

There is currently no Dockerfile, Compose configuration or Docker context filter.
Local source databases, `.env.local`, Python environments and Next build outputs
must never become image inputs. Runtime corrections default to tracked seed paths;
containers need separate writable copies initialized only when absent. Python
subprocesses, SQL migrations and curated rules are runtime dependencies that Next's
standalone tracing alone cannot guarantee. Native SQLite must load in the target
Linux image. Local authorization depends on a real loopback bind and cannot be
asserted by a container that listens on all interfaces.

Implementation design for the requested deployment work:

1. Add a multi-stage Linux image with dependency, development, build and production
   targets. Use the installed Next.js standalone-output guide; retain native SQLite
   and explicitly ship Python workers, migrations, curated seeds and static assets.
2. Give production and development separate Compose projects and persistent data
   volumes. Keep a single web service with existing subprocess workers so PID-based
   job observation continues to work; a separate worker service needs a future
   queue/protocol change. Mount directories rather than individual SQLite files so
   atomic publication, locks and WAL sidecars remain valid.
3. Run as an unprivileged user, initialize only missing mutable overlays, bind the
   host port to loopback, and default protected operations to disabled. Container
   development uses explicit token mode when operations are needed. Never assert
   `PIPELINE_LOCAL_BOUND` in a container.
4. Document native and container development, initial data, production HTTPS/proxy
   setup, configuration, persistent storage, backup/restore, updates and rollback.
   Keep optional browser/OCR/model tooling explicit rather than claiming the base
   image includes it. Do not change external ingestion jobs or schedules.
5. Verify context/configuration, startup initialization and authorization failures,
   offline application tests, types/lint/format and production output. Attempt an
   actual image build/runtime smoke check if daemon and network access permit;
   record any unavailable checks as pending host acceptance.

Docker CLI and Compose are installed. The first daemon query was denied by the
filesystem sandbox; this is an environment limitation, not a measured image result.
Acceptance targets above remain unmeasured until the verification entry below.

### Delivered changes and measured verification

Added `Dockerfile`, `.dockerignore`, independent production/development Compose
files, `.env.docker.example`, and `docker/` initialization/HTTP health helpers.
The shared image base uses Node 24/Debian Trixie and Python 3.13. Production
explicitly carries subprocess workers, migrations and curated seeds. Mutable data
lives under `/data`; missing correction seeds are published atomically without
replacing existing files. Containers require disabled or token authorization and
do not assert local binding. Optional browser/OCR/model tools are documented as
separate image-extension/native setup work, not installed by the production image.

Next standalone output is opt-in with `NEXT_OUTPUT=standalone`; native launch
commands retain their existing default. Explicit native prebuild tracing avoids
depending on filesystem-detection guesses. The first host-built artifact included
local source/personal databases through Next file tracing. Added runtime-state
exclusions and a production image build assertion; the rebuilt artifact contained
no database or environment files. Docker's source allowlist also excludes these
inputs. Generalized ESLint's generated-output ignore to `.next*/**`, covering the
new development output and an existing `.next-brand-review` directory that caused
the initial whole-repository lint run to inspect generated code.

Added current [deployment](DEPLOYMENT.md) and [structure](PROJECT_STRUCTURE.md)
guides and connected them to README, setup, configuration, architecture, release
and contributor instructions. Documented separate development/production volumes,
token setup, native development/production, initial data, existing ingest migration,
HTTPS/proxy expectations, health limits, updates, job interruption, backups and
rollback. Formatting checks now include the deployment configs and guides.

Measured on the current macOS host using synthetic/offline data:

- Both Compose files parsed successfully; rendered-config assertions confirmed
  separate project names, loopback host ports, disabled default authorization and
  directory-based persistent storage. Development does not mount host dependencies,
  environment files or the host TypeScript configuration.
- 167 Node tests and 384 Python tests passed, including seven new container startup
  cases for seed initialization, restart preservation and access-configuration
  rejection. Ruff lint/format, TypeScript, ESLint, Prettier, repository checks,
  shell syntax and `git diff --check` passed.
- The optimized standalone build passed. A temporary staged copy of its output,
  workers, migrations, seeds and assets served an empty volume and static CSS;
  reported missing flyer data; rejected disabled operations; saved private data
  and read it after restart; browsed synthetic offers/item details; rejected a
  missing token; completed an authorized real matcher subprocess job; and ran
  the Python status CLI. The HTTP health helper passed against that server.
  This exercised macOS binaries and synthetic data, not a Linux image.

An authorized daemon query subsequently confirmed Docker Desktop's daemon is not
running. Actual image build, Linux native-module/runtime checks, container shutdown
and volume persistence, production proxy/cookie behavior, architecture coverage,
and backup restoration remain host acceptance targets. No public deployment,
database migration/deletion, external ingestion job or schedule was changed. No
live upstream requests or optional model inference were used for verification.

## 88. Item review and clarification availability — December 5, 2026

The clarification textarea depended on a current retryable snapshot, while the
item page can display a source-current review from an older run. A read-only
inspection found 832 failed or flagged audit records without a current retryable
snapshot. That count includes offers that may no longer be eligible for analysis.

Keep drafting independent of loading and retry availability. For an eligible
offer with source-current audit history and no retryable snapshot, save the
clarification and start an individual analysis using it. Preserve manual edits
and existing weekly results. Add a Review item action to the review message,
and use short transitions and scrolling that respect reduced-motion settings.

The draft now stays editable while the form is loading or recovering from a
lookup error. Save waits for a valid offer and revision. For eligible older
results, the worker saves the clarification before queueing an individual run,
then copies it into that run before publishing its resume pointer. It preserves
manual corrections even when the new run is interrupted and resumed. An older
result still needs a current offer identity, active dates, and supported category.

The read-only local inspection found 377 of the 832 records could use the new
path. The other 455 were stale or ineligible. Offline validation passed 377
Python tests, 167 Node tests, and 20 browser cases covering draft preservation,
queue retry, review focus, reduced scrolling motion, and search placement.
Production build, source lint, formatting, and repository checks passed.

## 87. Primary navigation and item corrections — December 5, 2026

Flyers & analysis was behind the phone menu and followed Watchlist and Price
trends on desktop. Item corrections sat under the comparison heading alongside
a second quantity control with a different purpose. The item header disappeared
outside Overview, and clarification required finding the analysis panel first.

Prioritize Browse and Flyers & analysis in the shared header and retain
Watchlist as a direct destination. Keep the existing flyer workspace and its
bookmarkable sections. Keep a shared product header and direct edit/clarify
entry points on the item page. Separate flyer corrections from comparison
settings. Verify navigation order, narrow layouts, saved Browse context,
editing, clarification, and existing links with offline browser fixtures.

The shared bar now presents Browse, Flyers & analysis, and Watchlist before
More. More contains Price trends, Your data, Settings, and How it works.
The flyer workspace keeps its current route and tabs. Fetch Flyers offers a
direct transition to Offer Analysis with focus moved to the selected tab.

The item header is shared across Overview, AI analysis, and Change history.
Edit item opens the existing editor with flyer price and product details first.
Comparison quantity lives in a disclosure on the Comparison tab, beside the
reference it affects. The product summary displays the retailer directly and
offers a shortcut to the clarification form when analysis exists. That shortcut
replaces the item URL fragment so the Browse return path avoids an extra entry.

Verification included 167 passing Node tests and 23 passing production browser
cases on the final build. Those browser cases cover 320–1280 px layouts, a
three-digit Watchlist count, keyboard focus, Browse filters, original editor
links, edits, and clarification retry. An earlier broader selection also
verified the guided fetch and analysis flows, comparison preferences, search,
and save feedback. Two legacy ingest activity cases timed out while looking for
the former Update flyers button. The current four-step fetch scenarios passed
at 320 and 1280 px. Production build, TypeScript, source lint, formatting,
repository checks, and whitespace checks passed.

Follow-up placed search beside the logo, before the desktop navigation links
and in the same reading order on mobile. The production build and six
responsive navigation and search cases passed across 320–1280 px.

## 86. Clarification precedence and recovery feedback — December 5, 2026

**Phases 1–2 checkpoint for the requested revision.** Recovery already includes
clarification in the extraction cache key and model input, but source-only
reconciliation can restore the old title, and application rejects the clarified
quantity/price against the original ambiguity. The panel reports a queued retry
without identifying which fields actually changed. Existing uncommitted recovery
work is retained.

Implement explicit user-input precedence for bounded extracted values actually
present in the clarification; retain normal source corroboration for other fields.
Preserve raw OCR, original model output, manual edits and reference compatibility
gates. Recompute warnings from the resolved fields, retain unresolved restrictions,
and attribute applied corrections to user clarification. Add loading, distinct
save/reanalysis and retry actions, and field-level completion feedback at mobile
and desktop widths. Verify real overlay writes, ambiguous inputs, targeted retries,
reload and queue failure offline. These are acceptance targets pending verification.

### Delivered revision and measured verification

Explicit, single quantities/prices and supported names copied from clarification
now override conflicting source/OCR reconciliation for those fields. The worker
merges these user-based proposals with independently corroborated fields and
saves them through the existing atomic product overlay. Original OCR, source
fields, model fields and correction reasons remain auditable. Fields not supplied
by the user retain their normal evidence gates. Still ambiguous quantities,
multiple prices and unresolved purchase restrictions stay for review. Existing
manual edits remain protected at application time; references retain their
independent compatibility checks. No source databases or schemas changed.

Changed clarification revisions invalidate extraction and dependent work without
repeating intact capture/OCR. The added precedence policy invalidates earlier
clarified checkpoints; ordinary extraction prompt/settings and Resume identity
contracts are preserved. Resolved field warnings are removed and clarification
alone no longer forces an unresolved review warning. Actual application review
notes remain visible. Recovery GET additively reports applied/confirmed fields,
remaining review notes and whether the saved clarification reached application.
Weekly result names follow current source-bound product corrections, and clarified
successful products retain access to their clarification after reload.

The panel now uses **Clarify this product**, a primary **Save & reanalyze** action,
separate unfinished-step/saved-input retry actions, explicit loading/working/error
states and a saved-field outcome with expandable remaining review notes. Blank
submission and resubmission of an already applied unchanged clarification are
disabled. The item summary labels clarified results separately from source-only
evidence checks. Existing editor links, token mode, filters and focus return stay
available. Screenshots at 320px and 1280px were visually inspected; browser cases
also cover 390px.

Measured offline checks on December 5, 2026:

- Full Python suite: **376 passed**. A final **24/24 recovery tests passed** after
  adding a current-name/retained-clarification assertion to the weekly overview.
  Real weekly and individual overlay tests replace an ambiguous size with 500 g,
  update the name and price, then change to 750 g with one additional extraction
  and no additional OCR. Source database checksums remain unchanged.
- Full Node suite: **167 passed**.
- Production browser recovery suite: **5 passed**, covering 320/390/1280px,
  completion feedback, disabled blank/unchanged saves, token authorization,
  queue failure with saved-text retry, filters, reload, editor links and focus.
- Production webpack build, standalone TypeScript, scoped source ESLint,
  full configured Prettier check, Ruff lint/format, repository checks and
  whitespace checks passed.

Verification deviations: an initial full Python run caught an unnecessary
`text_prompt: None` transport argument; ordinary extraction now retains the
original transport shape. An initial simultaneous typecheck/build collided with
regenerated build declarations; the standalone typecheck passed after the build.
The sandbox initially blocked fixture-server loopback binding; approved local
execution completed the browser tests. Inference/capture responses are mocked;
these are behavior/persistence measurements, not live-model accuracy results.
Existing uncommitted work was preserved; no deployment, external ingestion jobs,
schedules or app databases were changed.

## 85. AI Analysis resume and product clarification — December 3, 2026

**Phases 1–2 investigation/design checkpoint.** The user requested a review of
whether Resume continues the failed stage, and a correction/clarification button
for failed products. The behavior below was inspected and reproduced offline.
The interfaces in Phase 2 were proposals at that checkpoint. The user subsequently
authorized implementation with **Proceed**; delivered behavior is recorded below.

### Phase 1: Findings and measured baseline

- `components/WeeklyAnalysis.tsx` sends `action: "resume"` and retains the saved
  flyer/category selection. `grocery_pipeline/enrichment/weekly.py` rejects a
  changed source/settings basis instead of silently starting another run. Preserve
  these guarantees and the distinct fresh **Start Analysis** action.
- Resume currently traverses every selected offer. Intact captures are reused
  without launching Chromium; checksummed OCR and combined extraction caches
  avoid most repeated inference. Successful records still pass through field
  reconciliation, validation and `apply_analysis` again. It is cache-assisted
  replay, rather than a durable checkpoint for every completed stage. Counters
  also rebuild as the worker traverses the selection.
- OCR is saved independently, but successful extraction is not persisted until
  reference classification finishes. Cancellation between those operations loses
  the extraction checkpoint. A model failure reuses OCR correctly, but an empty
  or oversized OCR result is also reused, so retrying without better input may
  repeat the same failure. Empty/oversized OCR is currently labelled an LLM
  failure (`invalid_model_output`); general exceptions use `ocr_or_llm`, obscuring
  the actual failed stage.
- Reference exceptions are caught and stored as `unavailable`. They do not affect
  the item's `checks_passed`/`needs_review` status or the run's failed count.
  `apply_analysis` exceptions similarly become an application review note without
  marking the item unfinished. A run can therefore finish `done`, hiding Resume,
  despite either operation failing. Reference failures can be retried through a
  direct resume request, but the normal completed-run UI does not offer it.
  The item reference detail already distinguishes unavailable from no match;
  that distinction needs to reach recovery controls and weekly summaries.
- `overview.py` and `AnalysisResult` expose only item identity/display information,
  aggregate status and time. Failure phase, reason, code and available recovery
  actions do not reach `AnalysisResults.tsx`; rows only link to the item page.
  The item page offers generic Resume/Analyze again and a failure reason, with no
  correction-and-retry flow. Stage presentation infers progress from history and
  proposals rather than consuming durable stage outcomes.
- Weekly and individual snapshots are separate. Individual Resume does not locate
  a failed weekly record; without an individual snapshot it returns
  `resume_item_changed`. A recovery button cannot simply call the existing item
  Resume action for every failed weekly product. Individual Analyze again starts
  a fresh capture/extraction and has explicit manual-field/reference replacement
  behavior, so it is also unsuitable as an implicit correction-retry action.
- `ProductEditor`, `PriceEditor`, `CategoryEditor` and the reference editor already
  support protected corrections. Product edits use a Python-owned, source-bound,
  revision-checked overlay. The analysis model still reads original captured/OCR
  evidence; changing the displayed product name or description does not provide
  that clarification to extraction. Weekly analysis preserves manual edits;
  explicit individual reanalysis can replace supported earlier edits. A new
  recovery flow must preserve the corrections the user just supplied.

Measured verification on isolated fixtures, with mocked browser/OCR/model
operations and no live flyer requests or model downloads:

- Existing Python recovery/capture/selection suites: **68 passed** via
  `pytest -q tests/test_enrichment_weekly.py tests/test_enrichment_item.py
  tests/test_enrichment_capture.py tests/test_analysis_selection.py`.
- Existing Node analysis/API suites: **21 passed** via
  `node --import tsx --test tests/enrichment.test.ts tests/item-actions.test.ts
  tests/analysis-selection.test.ts`.
- Five temporary fault-injection probes reused the existing nine-offer fixtures.
  A successful-run resume called application **9 times**, while browser launches,
  OCR and extraction calls were **0**. Nine injected reference exceptions yielded
  **done / 9 checked / 0 errors**, with nine unavailable reference results. Nine
  injected application exceptions also yielded **done / 9 checked / 0 errors**,
  with nine unsaved-application notes. Cancellation after the first extraction
  resulted in **10 total extractions for 9 products** after Resume. Individual
  Resume after only a weekly run returned `resume_item_changed`.

The probes ran in automatically removed temporary directories and were not added
as permanent tests. Existing tests passing establishes the current baseline,
not acceptance of the proposed fixes. No app databases or curated files changed.
Reviewed the installed Next.js Server/Client Components and Route Handlers guides
for the proposed UI/API work. No browser-layout or live-inference claim is made.

### Phase 2: Proposed behavior and implementation boundaries

1. **Resume from the earliest unfinished stage of each product.** Persist atomic,
   checksummed outputs and explicit outcomes for capture, OCR, extraction,
   reference classification, validation and application. Save extraction before
   reference work. Keep completed products and their results in the report when
   resuming; do not automatically reapply them or reset visible progress to zero.
   An interrupted in-flight operation restarts that operation; it cannot continue
   an HTTP generation or OCR process midway. Reuse every valid predecessor.
2. **Invalidate only dependent work.** Bind capture to source identity and image
   checksums, OCR to images/OCR settings, extraction to text/model/prompt and
   clarification revision, reference work to extracted identity and catalog/rule
   generation, and application to validated output and current overlay revision.
   Name the exact stopped stage and a sanitized reason. Preserve successful
   checkpoints across failures, retries and cancellation, with idempotent
   application even if interruption occurs after an overlay save but before the
   stage checkpoint. Read older reports conservatively; reuse only verifiable
   outputs without deleting evidence or inventing completed stages.
3. **Report unfinished work honestly.** Explicit reference/application errors
   remain retryable and visible even when product extraction succeeded. Extend
   current response fields additively with stage outcomes and recovery metadata;
   retain existing counters and define any new retryable-stage counts clearly.
   `no_candidates`, a valid abstention and an unsupported reference remain honest
   no-match/review outcomes. Missing optional StatCan data must not prevent flyer
   extraction or masquerade as an available benchmark. Do not retry valid
   no-match decisions indefinitely. Distinguish invalid model responses from
   intentional abstention when recording recoverability.
4. **Add Correct / clarify to failed products and reviewable results.** Show the
   stopped step and reason beside the product. Open a focused recovery panel from
   both the results row and item analysis, keeping the original offer/evidence
   available. Reuse existing structured product, price, quantity/basis and category
   correction controls; include bounded clarification/transcribed offer text
   where OCR or product identity is unclear. Show the relevant fields first.
   Provide **Save & retry this product** and **Retry failed step**. For runtime,
   storage or browser failures, explain the required repair and allow retry;
   a text correction cannot repair the underlying worker environment.
5. **Consume clarification as labelled user input.** Persist an immutable revision
   bound to the source offer and originating analysis record. Keep original OCR,
   capture evidence and model fields intact; user transcription is not verified
   source OCR. Include clarification as data in the affected extraction/reference
   input, never as model instructions. Preserve manually corrected fields and
   selected references during recovery, including changes made while queued.
   A user correction may resolve the product for manual use without establishing
   independent AI verification. Conflicting evidence, ambiguous quantities or an
   unsuitable reference still require review or no match; do not promise every
   failure can be made into a successful automatic result.
6. **Retry the originating record and reconcile its result.** Resolve the parent
   weekly/individual snapshot on the server using a bounded opaque identifier
   and the current offer identity. A targeted weekly recovery updates that one
   product's checkpoints, summary, download and history in its original weekly
   run; individual recovery updates its individual run. Keep earlier attempts
   auditable. Reject stale source identities and revision conflicts before work
   starts. Save the correction before enqueuing; if enqueue fails, clearly report
   that the correction was saved and offer retry without duplicating it. Reuse
   existing authorization, token mode, rate limits and the shared analysis lock;
   no parallel worker may modify the same run. Keep retries limited to the saved
   selection. Recheck eligibility when a correction changes category, explicitly
   reporting a newly out-of-scope product rather than replacing the run's scope.
7. **Preserve app contracts.** Keep Start Analysis and explicit Analyze again
   behavior separate from recovery. Preserve existing URLs, editor hashes, result
   filters, item tabs, saved preferences, return navigation and manual reference
   replacement boundaries. Source databases stay read-only from the web; separate
   workers own checkpoint/clarification/overlay writes. No source-schema changes,
   database deletions, external ingest or schedule changes are planned.

### Proposed authorized implementation phases and acceptance checks

- **Phase 3 — worker recovery:** add durable stage checkpoints and truthful
  outcomes; reproduce cancellation immediately after each stage, reference/model/
  OCR/capture/application failures, and interruption after an overlay commit.
  Assert exact operation counts on Resume, completed-product retention, stable
  totals, checksum rejection, valid no-match termination and preservation of
  manual edits. Test legacy report reuse and source/runtime/catalog invalidation.
- **Phase 4 — correction and targeted retry:** add protected clarification storage,
  bounded additive request/response metadata, and both UI entry points. Verify
  that clarification actually changes the affected model input, remains separately
  attributed, and retries only the originating product/run. Test stale offers,
  concurrent edits/workers, save-success/enqueue-failure recovery, disabled/token
  modes, selection eligibility and weekly-result reconciliation.
- **Phase 5 — integrated verification and documentation:** run the relevant Python
  and Node suites, TypeScript/lint/format/repository checks, and offline browser
  scenarios for failure → correction → retry → reload at mobile and desktop
  widths. Verify filters/pagination, keyboard focus, back navigation, downloads,
  cancellation and both weekly/individual recovery. Update ANALYSIS/API/user guides
  to the delivered behavior and record measured results/deviations here. These
  are future acceptance targets, not tests already performed.

### Delivered after authorization: Phases 3–5

Resume now retains terminal product records and visible counters, verifies their
source/settings/capture/extraction checksums, and bypasses completed products.
Successful extraction is saved before reference classification; reference and
validation outputs have their own checksummed checkpoints. A failed successor
reuses its predecessors. Capture retries can target one product while keeping the
original batch and other results. Application receipts commit with the product
overlay so cancellation after a save cannot duplicate that application or replace
later manual edits. Application receipts include the reference decision, allowing
a newly confirmed reference to apply after an earlier attempt saved product fields
but failed reference classification. Explicit stage outcomes reach item presentation
and downloads.
An interrupted retry still offers Resume when retained processed counts already
equal the total. Progress counts processed offers, including failed attempts;
failed-stage status determines whether work remains.

Reference exceptions and malformed responses remain retryable, while a valid
null-family abstention/no candidate remains terminal. Validation/application
errors name the stopped stage and do not finish as passed products. Critical
model startup errors during a reference-only resume stop the worker safely.
Catalog/curated-rule publication invalidates reference decisions without repeating
OCR/extraction. Existing source/model/runtime/prompt basis changes still require
a fresh run, preserving the original Resume contract rather than silently moving
an unfinished selection to different settings.

Failed/reviewable results and item analysis now offer **Correct / clarify**.
The panel links to the existing structured product editor and adds bounded
clarification/transcribed offer text. **Save & retry this product** persists a
source-bound, revision-checked clarification before enqueueing; **Retry failed
step** uses the saved text. Clarification revisions are immutable in history.
The Python-owned recovery action resolves the original latest weekly/individual
run and retries only that product, retaining siblings, selection, manual fields
and saved reference choices. Worker jobs carry the recovery scope durably.
New protected recovery requests reject paths, arbitrary fields, stale source/run
identities, conflicting revisions, concurrent work and newly ineligible products.
If enqueue fails after a save, the response identifies that the input was saved;
the panel reloads its revision and preserves it for retry. Polling refreshes the
product's stage/reason after completion instead of retaining a stale failure.

Original OCR/model evidence is retained. Clarification and existing manual product
corrections are passed as separately labelled, unverified data to extraction and
reference classification. They never replace source-only evidence checks. A
clarified result remains for review, and a weak match can remain unavailable.
Very long OCR stays saved for validation and is explicitly omitted from a model
request that cannot accommodate it alongside the clarification. No text is
silently promoted to independently verified flyer evidence.

Implementation choice: reuse structured editing through its existing editor
entry point rather than duplicate separate price/category/reference save flows in
the recovery panel. Users save those edits in the editor, then return to retry.
This preserves the existing editor contracts and reference replacement boundaries.
Only clarification is saved by the panel's Save & retry action. Previously saved
legacy records without the new final checkpoint are replayed conservatively,
reusing valid existing extraction/OCR instead of claiming every old stage passed.

Measured verification:

- **368/368 Python tests passed**, including the full existing suite and new
  recovery fault injection: exact resume operation counts, cancellation after
  extraction and after an overlay commit, failed references/saves, source/image
  integrity, catalog invalidation, immutable revisions, manual correction input
  and preservation, original weekly-result reconciliation and durable worker scope.
- **167/167 Node tests passed**, including real Node → Python recovery preparation
  and enqueue with worker spawning stubbed, authorization/parameter rejection,
  stale revisions, sanitized jobs, save-success/enqueue-failure recovery and stage
  presentation after a failed save.
- The final **24/24 selected production browser cases passed**, following an earlier
  23-case pass and a five-case focused rerun after post-retry panel refresh. They cover
  clarification/retry/reload at 320/390/1280px, token mode, enqueue failure,
  retained result filters, focus, existing editor navigation and the existing
  analysis selection/Resume/Cancel/download flows, plus interrupted retries with
  all offers already counted as processed.
- Production webpack build/TypeScript, source ESLint, Prettier, Python Ruff
  lint/format, repository/link hygiene and whitespace checks passed. The broad
  `npm run lint` command also scans the pre-existing ignored `.next-brand-review`
  build artifacts and fails on generated JavaScript/type declarations. Source
  lint was run explicitly over `app components lib tests/*.ts tests/e2e
  tests/capture scripts` and passed; generated output was not edited/deleted.

Verification deviations: the minimal reconciliation-only fixture lacks editable
source columns, so that test now stubs application; application failure semantics
and real overlay writes are checked separately. The first browser attempt was
blocked by sandbox loopback binding; authorized execution used an isolated local
fixture server. An initial new test used an exact label locator that also included
select-option text; switching to the accessible combobox role repaired that test.
Visual inspection then caught an overly narrow/clipped mobile recovery panel
despite no page overflow. Recovery now occupies a full result row and expands its
list while open; assertions enforce usable panel width/button height, and mobile
and desktop screenshots were inspected. Browser analysis responses use fixtures;
no live flyer capture, inference, downloads, app database changes, source-schema
changes, external schedules or deployment were performed. Accuracy claims remain
unchanged.

## 84. Automatic monthly averages and first-run recovery — November 26, 2026

Investigation/design checkpoint for the user-authorized follow-up fix:

- The flyer worker only runs matching when `statscan.db` already exists; it never
  loads that source. A successful first fetch can therefore leave comparisons
  unavailable indefinitely. The manual monthly refresh is hidden in another tab.
- File existence does not establish that monthly observations are loaded. An
  empty source can also receive conditional/no-change results from the download
  cache, preventing initial loading. A zero-table flyer database currently blocks
  the status endpoint and all recovery controls despite containing no source data.
- Fresh nested storage directories can disable capabilities before the worker has
  an opportunity to create them. Existing source locks and staged publication
  already provide the ownership and concurrency primitives needed for this fix.

Implementation sequence: after committed flyer downloads, check monthly-source
readiness under the StatCan writer lock, load missing/empty observations using the
existing pipeline, then match once. Recheck after acquiring the lock so concurrent
loads reuse the published source. Catch reference failures separately, retaining
successful flyers with an explicit warning and retry action. Add a visible,
protected **Load Statistics Canada data** control on Fetch Flyers, including
progress, token handling and source/matching failure recovery. Preserve existing
download selections, API fields, manual refreshes, read-only web connections,
atomic source publication and external jobs/schedules.

Investigate and repair empty-source/no-change handling, empty flyer setup,
creatable worker storage, and truthful job outcomes as part of the same first-run
flow. Verify offline first fetch → monthly publication → matching, reuse without
repeat downloads, concurrent locking, source/matching failure retention, explicit
manual retry before and after flyers, protected requests and mobile layout. These
are planned acceptance checks, not measured passes. Implementation proceeds under
the existing authorization and the user's explicit request to investigate and fix.

Delivered: successful app flyer ingestion now bootstraps missing/empty monthly
observations inside the separate worker, rechecks readiness under the StatCan
writer lock, and then builds comparisons once. A ready source is reused. StatCan
download, validation or lock failures retain committed flyer offers and return an
explicit reference warning; matcher failures remain distinct. Web reads remain
read-only and do not start downloads. The original flyer CLI and external job
configuration/schedules were not changed.

Fetch Flyers now includes a visible **Load Statistics Canada data** action, with
an update action after loading, protected token entry/correction, in-progress
status and retry after failure. Automatic loading has distinct progress stages
and a separate source outcome, without changing flyer download counts. A later
successful manual load clears the stale unavailable warning while preserving the
earlier fetch's historical comparison outcome and any remaining download errors.

Related repairs: zero-table flyer databases get setup guidance and usable status;
creatable nested worker-state paths no longer require manual directory setup;
the flyer worker creates its source parent directory. Monthly loading can precede
absent, zero-table or schema-only flyers without attempting an invalid comparison
build. Empty monthly sources bypass cached no-change/304 behavior, and zero-table
monthly databases can be initialized additively. Corrupt/incompatible populated
sources are retained on failure. Updated user/setup/API/operations instructions
describe the new flow and actual current tab names.

Measured final verification: **352/352 Python tests**, including real offline
flyer ingest → monthly publication → numeric comparisons, failure retention and
manual retry, source reuse, concurrent lock recheck and empty-source recovery;
**163/163 Node tests**, including additive public outcomes, secret redaction,
read-only empty-source status and creatable storage; **29 selected production
browser cases**, covering manual loading at 320/390/1280px, automatic phase and
duplicate prevention, token correction, disabled operations and existing
selection/back-navigation/data-tab flows. All passed. Production build/TypeScript,
targeted ESLint, changed-file Prettier, Python Ruff lint/format, repository and
whitespace checks passed. All **29 browser cases passed again** after correcting
the recovered-warning presentation; they also check that remaining flyer download
errors stay visible after reference recovery. Mobile and desktop screenshots were
visually reviewed. The test-owned preview server was stopped by Playwright.

Test deviation: the older flyer HTTP fixture used a 2020 start date with 2026
monthly observations. The matcher correctly refused future reference data; the
fixture now uses a current-month flyer start and prior-month reference archive
so these lifecycle tests can verify actual numeric comparisons. Matcher rules
and price semantics were not changed. Automated suites use offline source archives
and HTTP fixtures. A separate live initial-load smoke check against the configured
official source succeeded in isolated `/tmp/batchwise-statscan-live-check` storage:
**142,740 observations** were published, latest reference month **September 2026**.
No app source databases or user profiles were used or changed for that check.
A second live check returned **Already up to date**, with `changed=false` and
the same source generation, confirming idempotent reuse of the published data.

## 83. Fresh-project setup, copy, artwork and README screenshots — November 26, 2026

Initial Phases 1–2 investigation/design checkpoint (recorded before authorization):

- Browse calls `/api/items`, which returns 503 for a missing flyer database;
  `FlyerBrowser` renders this expected initial state as an alert with a CLI hint.
  A database with no current offers has a different empty state, but its copy
  tells users to wait for an update instead of clearly inviting a download.
- `/api/datasets` also requires `getDb()` through both `datasetMeta()` and its
  overview queries. Consequently, Manage data cannot obtain refresh capabilities
  on a fresh project, and its existing postal-code/store/flyer workflow is blocked.
- The example environment contains a placeholder absolute database path and
  `FLYER_REFRESH_ENABLED=0`. Node's unconfigured path is `../flyers.db`, whereas
  the Python script defaults to `./flyers.db`. The local launcher already binds
  to loopback and enables the existing protected worker routes.
- The app has 18 category SVGs and four guidance scenes. Source inspection found
  the comparison scale has unequal arms and pans offset from the arm endpoints;
  the pet bone consists of disconnected/open filled paths; the watchlist bag
  draws produce over its front rim; the dairy carton seam ends at a different
  height than its roof edge. These warrant targeted geometry/layering repairs
  and a full contact-sheet review, retaining the existing palette and SVG format.
- The repository uses `README.md`, which GitHub renders with embedded images;
  there is no `README.txt`. Add screenshots there and keep the files in
  `docs/screenshots/`. Label synthetic fixture examples explicitly if used.

Proposed implementation, in order:

1. Add an explicit, additive missing-data code to the existing items error
   contract. Render a friendly first-run panel with **Fetch flyers**, linking to
   the existing guided flow while retaining Browse return parameters. Keep real
   network/read failures as recoverable errors with Retry. Never create or write
   a source database from a web read.
2. Return usable dataset capabilities/jobs and an honest empty overview when the
   flyer source is absent; preserve populated-source status behavior. Enable
   user-triggered flyer fetching by default only in the protected local mode,
   preserve explicit disable settings and remote token opt-in, and align the
   fresh-project default database location with the repository-root Python file.
   Preserve existing configured paths and the legacy flyer CLI invocation.
3. Review error/empty-state instructions and onboarding/setup documentation for
   grammar, consistent action names and actionable app-based recovery. Keep
   necessary administrator diagnostics separate from ordinary first-run guidance.
4. Repair the observed SVG endpoints, symmetry and overlap order; visually review
   all categories/scenes at normal and enlarged sizes, plus narrow app layouts.
5. Capture representative Browse, comparison detail, watchlist and guided-fetch
   screenshots using isolated runtime state; add descriptive README captions and
   reproducible capture instructions. Do not alter the user's source databases,
   saved profile, external ingestion jobs or schedules.

Planned acceptance checks (targets, not measured passes): missing/empty/read-error
states; fresh-project status and guided selection through refresh submission;
explicit download disable and remote access protection; worker-completion Browse
revalidation; filter/back-navigation preservation; artwork image loading and
320/390/1280px overflow checks; relevant offline Node/browser tests, TypeScript
and production build. Real downloads require upstream availability and should be
distinguished from offline worker/route fixtures in the final evidence.

Measured baseline: **16/16 selected offline Node tests** passed across
`illustrations.test.ts`, `flyer-selection.test.ts` and `history.test.ts`;
`git diff --check` passed. These tests validate existing loading/selection/history
contracts, not the proposed fixes. A local preview attempt on `127.0.0.1:3107`
was blocked by the filesystem/network sandbox (`listen EPERM`), before serving
any pages. Browser screenshots and visual validation remain pending. No app
implementation or source-data mutations were made for this checkpoint.

Implementation authorized by the user's “Start the implementation” reply.
Delivered the additive `flyer_data_missing` API code and illustrated first-fetch
guidance, retaining 503 for API compatibility and Retry for genuine read errors.
Manage data now returns capabilities and active worker jobs before flyers exist;
independently loaded monthly-source metadata remains available. Source reads
never create a database. Protected local mode defaults to enabled flyer fetching;
explicit disable settings and remote token-mode opt-in are preserved. The resolved
capability is passed explicitly to the existing Python catalog/enqueue workers.
Fresh defaults now use the repository-root database; explicit paths and an
existing legacy parent-folder database continue to work.

Reviewed the download/onboarding and missing-data instructions, corrected obsolete
“Open Data” directions and doubled date punctuation, and updated the setup,
configuration and API documentation. Repaired the scale's symmetry and hanging
points, closed the pet bone silhouette, aligned the carton seam and roof, and
drew the bag front over its contents. The full contact sheet of **18 category
illustrations and four scenes** was visually reviewed at enlarged sizes. SVG
assets retain their existing dimensions, palette and local reusable paths.

Added a local-only README capture script that saves sample watchlist entries in a
new profile, with instructions for isolated personal-data storage. The screenshot
set uses existing source data and shows Browse, quantity-normalized comparison,
desktop/mobile watchlists and the guided fetch screen. Captures retain honest
reference geography/month/confidence and caution labels; image captions describe
historical prices. GitHub's existing `README.md` embeds the gallery, rather than
creating an unrendered `README.txt`.

Measured verification: webpack production build and standalone TypeScript passed;
the complete Node suite passed **163/163 tests**, and **21
selected browser cases** passed across retained illustration/welcome/selection/
navigation checks and the four new fresh-fetch/read-error checks; **19 Python
flyer-refresh tests** passed. The first new browser run used a postal code that
did not match the stored fixture location; it was corrected and all four cases
passed. The added default-path test also needed canonical temporary paths on
macOS (`/var` resolves to `/private/var`). Changed-file Prettier, targeted ESLint,
repository link/private-file checks and whitespace checks passed. Five production
screenshots were generated and visually reviewed; captures use 1440px desktop and
390px mobile widths. The retained artwork checks also cover 320/390/768/1280px
layouts. These are bounded checks, not a full browser-suite claim.

The final capture command completed successfully for all five files. Its readiness
check ignores images hidden by closed disclosures, waits for visible imagery and
completed watchlist price checks, and frames the comparison's source and numeric
bars. Capture metadata and reproduction steps are stored beside the PNGs. The
temporary preview servers were stopped after verification.

Live upstream product downloads were not run. Offline route tests exercise the
real Python catalog with fixture HTTP responses and replace enqueue execution at
the worker boundary; the existing Python flyer-refresh tests cover publication
and failure behavior. The first-run transition fixture deliberately omits matcher
rebuild work, which is outside this change. Existing source databases, user
profiles, ingestion invocations, external jobs and schedules were preserved.

## 82. Readable badge price bars — November 26, 2026

Investigation/design checkpoint: the previous badge chart is a 44px illustration
whose actual tracks are only about 24px wide. Numeric amounts require expansion.
The user explicitly requests larger charts and visible amounts. Replace the icon
with full-width stacked price bars in the closed badge, readable labels and
amounts normalized to the existing shared reference unit. Keep unknown amounts
unavailable, pending comparisons without numeric claims, the percent result,
cautions, disclosure, source details and all calculations unchanged. Verify real
bar proportions, displayed price conversion, mobile readability, keyboard
disclosure and existing reference/preview behavior before recording results.

Delivered: removed the miniature SVG chart and made two full-width horizontal
bars visible in the closed badge. Each row names Flyer/Average (or Custom) and
shows a bold 14px amount; the shared unit and **calculated** label remain above
the bars. Both tracks use the same zero-based scale and are 12px tall. Missing
amounts display **Unavailable** without a fake bar; unresolved custom comparisons
still show no price chart or percentage. The amounts use the existing published
unit conversion, including package/count bases, and are included in the badge’s
accessible name. Percentage, cautions, disclosure and full provenance remain.

Measured checks: **6/6 targeted presentation tests** and **12/12 selected browser
scenarios** passed, along with TypeScript, webpack production build, targeted
ESLint, changed-file Prettier, repository and whitespace checks. Browser coverage
checks prices visible before expansion, actual 50% bar proportions, full-width
tracks of at least 12px height, 14px amount text, 320/390/1280px layouts, accessible
cautions, unknown quantities, keyboard disclosure, and unchanged custom-reference,
preview and average-filter workflows. The final calculated-price wording was
rechecked in the three badge scenarios. These are selected checks, not a
full-suite or matching-accuracy claim.

The old compact-badge height cap was removed after the final calculated label
made the 320px badge exceed that earlier target. This user-requested enlargement
is checked by bar width/height, readable amount text and overflow instead.

Read-only live screenshots at 320/390/1280px were reviewed: track widths measured
**92/127/174px**, respectively, with no page overflow. Example displayed amounts
were $3.48 versus $5.45 on a shared per-kg basis; these are normalized comparison
amounts, not a claim that the flyer package total changed. No source databases,
ingestion, matching rules, external jobs or schedules were changed.

## 81. Compact visual benchmark badges — November 25, 2026

Investigation/design checkpoint: tile badges currently repeat the percentage,
reference name, chart labels/amounts, basis, assumptions, reference notes, region,
month and confidence. The existing numeric comparison and automatic custom
fallback have distinct eligibility rules that must remain intact. The stretched
item link also requires independent badge controls to sit above its overlay.

User-authorized presentation revision: use a small chart illustration drawn from
the actual comparable prices, a prominent signed direction/percentage and a short
source/unit label. Retain the reference name and visible concise caution labels;
keep original prices, full assumptions, region/month/confidence, reference notes
and attribution inside a keyboard/touch-accessible native disclosure. Unresolved
custom quantities get a neutral illustration and no percentage. Preserve missing
comparisons, price math, reference selection, URL/preferences and item navigation.
No ingest, database, worker or matching changes. Verify below/above/equal/tiny
differences, published units, assumptions/approximation, old/conditional/fallback
references, missing values, disclosure accessibility and compact mobile layout.

Delivered: the badge is a native disclosure with a zero-based two-bar illustration
drawn from its actual prices, signed direction/percentage, short source/unit label,
reference name and a chevron. Narrow cards stack the illustration above the result.
Visible caution chips use warning/calendar/location symbols with short labels for
assumed prices, approximate/uncertain matches, older observations, purchase terms
and region fallback; these cautions and the unit are also in the accessible name.
The reference name is visually truncated in the closed badge and fully available
in its accessible label and expanded content. No color-only status is used.

The bounded expanded section retains both numeric prices for the same unit, full
assumption/reference notes, region/month/confidence and source attribution. Its
price bars stack on narrow cards. A custom fallback without a comparable quantity
shows a neutral illustration and **Check details**, with no percentage or fake
bars. Missing/non-finite comparisons do not invent a badge, and a missing amount
never becomes a zero-valued bar. Native summary keyboard/touch behavior and the
badge’s position above the stretched item-link overlay preserve item navigation.
No numeric calculation, source data, worker or matching behavior changed.

Measured checks: **29/29 targeted Node tests**, TypeScript in the webpack
production build, targeted ESLint, changed-file Prettier, repository and whitespace
checks passed. **18 selected browser scenarios** were verified: 16 passed together;
two preview scenarios retained an old combined-sentence assertion after back
navigation. Updating those assertions to the new separate percentage/source
labels resolved the failures. All nine affected badge/preview/custom-reference
scenarios then passed together. Final accessible warning names were separately
rechecked in the three badge scenarios at 320/390/1280px. Coverage includes tiny
signed differences, equal/above/below states, assumptions, approximate custom
fallbacks, full preserved notes, keyboard expansion, source attribution, bounded
details, no overflow, item navigation and existing average filters. These are
selected regressions, not a full-suite or matching-accuracy claim.

Read-only live screenshots were visually reviewed at 320/390/1280px. For the same
Potatoes comparison at 1280px, the closed badge measured approximately **101px**
high versus **229px** before this change, at the same 194px width. This is a single
measured layout example, not a general height guarantee. No live fetching, model
inference, source writes or external schedule/job changes were performed.

## 80. Browse filters and concise information help — November 25, 2026

Investigation/design checkpoint: Browse uses a persistent desktop sidebar and a
mobile filter sheet. Store facets currently expose names/counts but omit source
logos already stored in the read-only merchants table. Freshness choices lack
visual cues; secondary switches display substantial explanatory text. Shared
information buttons inherit surrounding control styles, and pointer leave closes
the portalled help before users can move onto it.

User-authorized UI revision: add source logo URLs to merchant facets without
changing existing fields, counts or filter semantics. Lead filters with searchable
store/logo rows, add decorative freshness illustrations and comparison cues, and
keep short help beside its label. Fix shared information-control sizing, bounded
portal positioning, keyboard focus, Escape/outside dismissal and hover persistence.
Keep explanations concise and preserve meaningful source/estimate limitations.
Retain all URL state, saved preferences, mobile focus trapping, item navigation
and reference calculations. No source schema, ingest or worker changes. Verify
real-page appearance and offline fixture filtering, logos/fallbacks, hover/focus/
touch help, layout stability, scrolling and mobile bounds; record results below.

Delivered: stores lead the panel with source logos, readable names/counts and
checked selection indicators. Missing or failed artwork uses store initials;
selected stores remain visible while searching and also carry logos in active
filter chips. Freshness uses existing category artwork plus small local SVG cues;
comparison choices use direction symbols alongside their labels. Longer switch
instructions are available through adjacent help buttons. Mobile has an explicit
close control; desktop and phone lists remain bounded and scrollable.

Shared information help now has explicit trigger dimensions and padding, renders
outside layout flow, stays open while the pointer moves onto its text, and opens
on keyboard focus or tap. It uses tooltip semantics with a description association,
fits the visible viewport, follows scroll/resize, and dismisses on outside click
or Escape. Escape closes help before the surrounding mobile filter sheet. Shared
storage, download-count and watchlist explanations were shortened while retaining
estimate, exclusion and price-condition limitations. Existing filter parameters,
counts, source ownership and calculations were preserved; merchant `logoUrl` is
the only additive Browse response field.

Measured checks: **54/54 targeted Node tests** and **28/28 selected production
browser scenarios** passed, as did TypeScript in the webpack production build,
targeted ESLint, changed-file Prettier, repository and whitespace checks. Browser
coverage includes 320/390/1280px filtering/logo/fallback tests, actual source-logo
projection from the disposable database, saved selections and back navigation,
hover persistence, keyboard descriptions, unchanged adjacent checkboxes, nested
Escape dismissal, and touch controls at 320/390/768/1280px. Existing average,
watchlist, storage-group and flyer-preparation scenarios passed. The first new
browser run exposed a pending intercepted request at teardown; waiting for route
cleanup resolved it. A nullable test-attribute typing error was also corrected
before the final build. No unresolved failures remain in this selected set;
this is not a full-suite or benchmark-accuracy claim.

Read-only live screenshots at 1280/390px were visually reviewed after source logos
loaded. The page and filter panel both had matching client/content widths, with
no horizontal overflow. No live source data, ingestion, models or external
jobs/schedules were changed for this work.

## 79. Item AI analysis: visual result summary — November 25, 2026

Investigation/design checkpoint: reviewed the live read-only item 130166 response
and the item analysis component. The current tab repeats status prose, five
paragraph-heavy steps, source evidence, model output and validation notes. This
Salmon offer has price/quantity/condition issues, a confirmed model reference
family, but `application.reference_status=review`; a family candidate must not be
presented as an approved/applied reference. The existing component also infers
completed stages from any completed proposal even when source evidence is absent.

User-authorized UI follow-up: lead with offer context, outcome, separate evidence/
category/reference status cards and grouped plain-language review labels. Replace
run prose with five discrete visual stages based on recorded evidence/events,
without invented accuracy percentages. Keep suggested values separate from stored
values; preserve ambiguous OCR text. Put original evidence/OCR, original model
output, condition decisions and raw review notes behind labelled disclosures.
Paginate and bound activity. Preserve analyze/resume/cancel, token handling,
reference restoration/replacement, clear-activity confirmation, tab URLs, source
ownership and navigation. No worker, schema, source-data or calculation changes.
Verify the real page read-only, representative fixture states, reference candidate
versus approval, missing evidence, keyboard/mobile disclosures, live lifecycle,
activity pagination/clearing and existing reference/editing regressions. Record
measured results and any deviations after implementation.

Delivered: a compact offer header, outcome banner, three independent result
cards and grouped review labels replace the repeated explanatory paragraphs.
The five-stage diagram uses recorded evidence/events, labels missing evidence
honestly, and does not inherit a previous result’s stages after a newer failed
or cancelled attempt. A confirmed reference family with unresolved application
stays **Candidate only / Needs review**. Original price/quantity text, model
output, OCR, condition decisions and all review notes remain available in nested
disclosures. Activity defaults closed, shows five events per page and bounds
long messages. Clear confirmation explicitly includes other activity pages.
Existing analyze/resume/cancel, reference restoration, manual edits and URL
behavior remain in place. No ingestion, worker, schema or pricing logic changed.

Measured checks: **20/20 targeted Node tests**, TypeScript, webpack production
build, targeted ESLint, changed-file Prettier, repository and whitespace checks
passed. **22 selected browser scenarios** were verified: 20 passed together;
two Kiwi reference scenarios passed on isolated rerun after correcting an old
assertion that expected “Automatic reference” instead of the unchanged badge’s
existing “Reference: Kiwi” text. No badge or reference calculation was changed.
Coverage includes 320/390/1280px layouts, keyboard disclosures, preserved raw
ambiguous text, candidate versus applied reference, missing evidence, activity
pagination/clearing, cancellation/resume, category/manual editing and item-tab
navigation. Final activity confirmation was rechecked at 390/1280px after its
wording changed. These are selected regressions, not a full-suite pass.

Visually reviewed the actual item 130166 at desktop and mobile sizes using
read-only browser navigation. Fixed inherited thumbnail padding and doubled
vertical spacing found in the first visual pass. Source OCR `1b` remains
unchanged and flagged rather than silently interpreted as pounds. No live
fetching, model inference, source writes or external job/schedule changes were
performed for this UI work. No accuracy or speed improvement is claimed.

## 78. Selective offer analysis and compact results — November 25, 2026

Investigation/design checkpoint: weekly analysis currently selects all eligible
stored locations and enforces five categories in both Python and the browser
capture check. Existing persisted source metadata identifies the latest fetch
that actually saved flyers. Results paginate at 20 entries, which is still tall.
This user-authorized follow-up adds store/flyer and category scope throughout the
protected API, durable job and worker, with the original five categories as the
legacy/default scope. Latest successfully fetched active flyers start checked;
other stored active flyers remain available. Resume uses the original saved scope
and continues to reject changed source/settings. Broader categories are opt-in;
all source, date, evidence and conservative reference checks remain in place.

UI plan: bounded/paginated store/flyer choices with names, logos, validity dates,
recent-fetch badges and counts for the selected categories. Explain attempted
Statistics Canada product-reference assignment, limited coverage and uncertain
results. Keep the five requested categories checked by default, with additional
categories under a disclosure. Results default to five rows with a page-size
control; bound other long lists. No schemas, external schedules or default ingest
invocations change. Verify exact worker scope, expanded-category capture, resume
isolation, latest-fetch defaults, empty/invalid scope, pagination/filter reset,
keyboard/mobile UX and existing lifecycle regressions using offline fixtures.
Delivered: the overview adds active stored flyers with merchant/logo, name, validity
range, recent-fetch flags and offer counts by category. Defaults use the latest
source fetch with `flyers_fetched > 0`, including partial runs that saved data;
failed/empty later fetches do not erase that basis. Missing history leaves choices
unchecked. Explicit unchecks survive routine overview refreshes; a new fetch resets
flyer defaults. Five default categories remain checked; other known categories are
opt-in and labelled experimental because classification/reference coverage is
limited. Source identity, exact active dates, evidence and quantity/reference
checks are retained for every category. The original individual-item scope stays
unchanged. No suitable reference is guaranteed, and no accuracy metric is invented.

The protected weekly API accepts only bounded source-ID/category selections for
explicit start/restart, canonicalizes them into the durable job and report, and
passes them through the CLI to the worker and browser capture eligibility check.
Resume reads the saved selection rather than the current UI choices, reuses
completed work, and still rejects changed source/settings. Omitted selection keeps
legacy defaults/all-active-flyer behavior. Public job/run scope is allowlisted;
raw evidence and diagnostics remain protected. No source schema or external
invocation/schedule changes were needed.

Compactness: results default to **5 rows**, with 5/10/20 page sizes and filters
resetting pagination. Store search/pagination shows five stores at a time; store,
flyer, category, activity, evidence-log and result lists have bounded heights.
Selections fold after starting/resuming and remain available to inspect. Longer
instructions are under **How analysis works**; empty results omit unused filters.
New mobile/desktop fixture screenshots were visually reviewed. The synthetic
browser fixture now records the one fetch and 350 items it actually seeds, so
recent-fetch defaults exercise real source metadata instead of zero counters.

Measured checks: **110/110 targeted Python tests**, **30/30 targeted Node tests**,
TypeScript, webpack production build, targeted ESLint, changed-file Prettier,
Python Ruff lint/format, repository and whitespace checks passed. Tests include a
real Node-to-Python enqueue bridge with the worker stubbed, canonical queue scope,
exact selected-flyer captures/inference, opt-in Pantry processing, saved-scope
resume with all three completed fixture offers reused without new inference,
stale/unknown flyers and malicious/empty selections, unchanged default eligibility,
read-only inventory and recent-fetch provenance. **34 selected browser scenarios**
were verified: 33 passed together; one refresh test raced its own prior request and
passed on isolated rerun after waiting for that response. Earlier test corrections
covered ordering of equivalent ID sets, native fieldset-vs-input disabled semantics
and waiting for the overview before enabling Start. No outstanding failures remain
in this selected set; this is not a full-suite pass. Coverage includes 320/1280px
scope selection, default five categories, mixed store checkboxes, flyer dates,
experimental-category copy, exact submitted scope, paused-run scope inspection,
resume with current choices cleared, result filters/page sizes/page reset, bounded
list heights, new-fetch defaults, existing lifecycle/download/tab/history behavior
and 320/390/1280px preparation regressions. No live upstream fetching, model
inference, source deletion or external schedule changes were performed.

## 77. Guided flyer fetching and dedicated offer analysis — November 25, 2026

Investigation/design checkpoint: the existing protected metadata catalog and explicit
flyer allowlist already separate discovery from product downloads. Preferences are
private USER_DB records scoped by area. Weekly analysis already supports independent
start/resume/cancel, atomic per-offer results, saved progress and two protected
downloads, but shares the download tab and exposes technical activity. This is a
user-authorized workflow follow-up to the completed benchmark Phases 1–2.

Implementation: four accessible steps (postal code, stores, flyers, review/fetch),
source merchant logos with honest fallback, date/week labels and remembered area
choices. Add a separate postal preference without changing Browse filters. Discover
non-expired upcoming flyers too; only explicitly selected future flyers may bypass
the legacy current-flyer window. Keep unfiltered ingestion unchanged. Separate Offer
Analysis tab with legacy links preserved, authoritative read-only inventory from
the worker eligibility functions, distinct evidence/category/reference explanations,
measured progress cards, human activity and paginated/filterable saved results.
Detailed evidence remains protected and out of the routine polling response.

Verification targets: offline selective ingest and inventory tests, API privacy,
resume/cancel/download browser fixtures, keyboard step/tab navigation and narrow
layouts, TypeScript, lint/format and production build. No live flyer fetch, model
inference, database deletion or external schedule changes are authorized or needed.
Measured outcomes: **97/97 targeted Python tests**, **24/24 targeted Node
tests** and the **22-case ingest self-test** passed. Coverage includes authoritative
inventory eligibility, source-file read-only checks, result metadata privacy,
missing data, selective worker requests/writes, upcoming selection without changing
legacy ingest, saved postal validation, profile isolation and protected lifecycle
operations/downloads. TypeScript, the webpack production build, targeted ESLint,
changed-file Prettier, full Python Ruff lint/format, repository and whitespace
checks passed. No dependency or source-schema changes were needed.

Production browser verification covered **67 selected scenarios**. The combined
run passed 66/67; the remaining case mocked the old `/data` analysis link while
expecting the new tab URL. Updating that fixture and rerunning it passed. Earlier
iterations also corrected selectors for hidden tab content, renamed controls and
the Next.js route announcer; no unresolved failures remain in this selected set.
Checks cover four-step keyboard/focus behavior, 320/390/768/1280px layouts, exact
reviewed requests, per-area isolation and new-week defaults, empty/error discovery,
transient token correction, immediate cross-tab update/analysis exclusion, start/
resume/cancel and reload, queued runs withholding stale completion, real read-only
summary responses, progress counts, human versus technical activity, result filters,
both downloads, legacy hashes, tab/history/Browse context, saved watchlists, item
analysis links, storage and the guide. Fixture screenshots were visually reviewed.
These are targeted offline/fixture results, not a full-suite pass or a live upstream,
model-quality, monetary-savings or inference-performance measurement.

Delivered details: the Offer Analysis overview uses the existing worker's date,
category-correction and product-entry rules. Exclusion groups are mutually
exclusive (invalid/inactive dates first, then unsupported category/product entry).
Public overview output allowlists result metadata and progress; raw evidence stays
in protected downloads. New activity adds optional product/store metadata; older
entries are not assigned guessed products. Saved results open item evidence in a
separate tab to keep the analysis workspace intact. Source logos fall back to
initials, not fabricated artwork. Future flyers are downloadable only through
explicit selection, and analysis still excludes upcoming offers. No live fetch,
database deletion, external-job change or schedule change was performed.

## 76. Select stores and flyers before product downloads — November 24, 2026

Investigation checkpoint: `fetch_flyers` retrieves metadata separately from
`fetch_items`, but the web refresh currently launches both for every eligible
flyer. The existing CLI has a merchant filter but no individual flyer filter.
The web app already has protected refresh endpoints, a separate durable worker,
and private, exportable preferences in USER_DB. No source schema change is needed.
This user-authorized workflow revision is separate from the completed benchmark
Phases 1–2 checkpoint.

Implementation plan: introduce protected metadata-only discovery using the same
grocery/current-date rules as ingest; show grouped store/flyer checkboxes before
product downloads; persist choices per postal area in the existing user profile.
Start with no selections for a new area. Remember store defaults for new weekly
flyers and individual choices for returned flyer IDs; require review before each
download. Pass a nonempty explicit flyer allowlist through enqueue and the saved
job to the ingest CLI, filtering before item requests/classification. Keep omitted
allowlists backward compatible for existing CLI/API consumers and external jobs.
Keep prior products, watchlists, Browse filters, URLs and navigation intact.

Verification targets: offline metadata discovery with zero product requests or
database writes; exact selected-flyer requests/writes; empty/invalid selection
rejection; job-scope isolation; selection persistence and weekly rollover;
protected endpoint validation; responsive keyboard/browser flow and existing
refresh regressions; Python/TypeScript tests, typecheck, lint, build and repository
checks. Savings are an expected consequence of fewer item requests, not a measured
API-cost claim. Measured results and limitations follow.

Delivered: **Update flyers** now loads a protected, uncached metadata catalog
without opening source databases or requesting items. The chooser supports
individual flyers, whole stores, mixed checkboxes, select/deselect all, reload,
empty/error states and keyboard focus on the newly loaded choices. No products
download until **Download selected flyers** is explicitly submitted with at least
one selection. Choices use private USER_DB records scoped to the returned postal
area (including export/restore), with store defaults for weekly rollover and
bounded individual flyer overrides. New stores remain off. Token rejection can
be corrected without losing choices; credentials remain transient.

The selected IDs are validated, canonicalized, saved in the queued job and passed
through the worker to repeatable `--flyer-id` CLI flags. Ingest filters IDs before
item requests or classification. Matching active jobs require the same location
and selection. Legacy omitted filters still fetch all eligible flyers; existing
external jobs/schedules are not reconfigured. No source schema change or deletion
was needed. The operations/API guides, feature list and in-app guide describe the
new flow. Prior products and Browse preferences remain independent of download
choices.

Measured offline checks: all **18 flyer refresh tests**, **4 selection/API tests**
(including the real Node-to-Python metadata bridge), **10 personal-data tests**
and the **22-case ingest self-test** passed. Tests observe one metadata request
with zero item requests/database writes, then a selective worker run with exactly
one selected item endpoint and one processed offer; the previously stored other
store remains. These are synthetic-fixture measurements, not live upstream or
monetary-cost measurements. Typecheck and the final webpack production build
passed, as did Ruff lint/format, source ESLint, Prettier, repository checks and
whitespace checks.

Broader-run limits: the concurrent full Node run passed 142/144 tests; the two
failures were product-detail/activity subprocess timeouts. All eight tests in
that file passed on isolated rerun. The optional full Python sweep was stopped
for resource contention after 73 passing tests; it is not a completed full-suite
pass. Plain `npm run lint` scanned the pre-existing ignored `.next-brand-review`
generated output and failed there, plus one new test's `prefer-const` issue that
was corrected. ESLint passed with `--ignore-pattern '.next-brand-review/**'`;
the unrelated generated directory and repository lint configuration were left
intact. Initial development browser checks hit loading/route-compilation timeouts
and one ambiguous token test locator, now scoped to the flyer form. Production
browser verification uses disposable fixture databases, a 120-second scenario
timeout and 20-second assertions.

Final production browser result: **34/34 passed** across flyer preparation,
selection, quiet preference saving, refresh UX, watchlists and the in-app guide
(1.7 minutes for that run). This includes store/individual selection, mixed-state
checkboxes, keyboard focus, explicit empty selections, reload persistence,
per-area isolation, new-week IDs inheriting store choices, unchanged Browse
filters, discovery errors/empty lists with no product POST, token rejection and
correction without lost choices or persisted credentials, update/analysis
exclusion, progress, navigation and saved lists. Selection screenshots at
320/1280px and the existing 320/390/768/1280px navigation checks passed without
horizontal overflow. The production pass covers the earlier development loading
timeouts and corrected token locator. Live upstream behavior and monetary savings
were not measured; no live flyer fetch or external schedule change was performed.

## 75. Category artwork across categorized views — November 24, 2026

The user requested reuse of the approved illustrations throughout Browse and
other categorized views. Browse already has illustrated category controls and
shared thumbnail fallbacks from section 74. Extend the same local artwork to
offer category badges, removable category filters, saved-offer labels, the native
category editor's selected-value preview, product source/change details and the
weekly analysis category scope. Preserve real photos, visible category names,
manual/uncertain qualifiers, native select behavior and all existing data, URL,
saved-state and navigation contracts. Reuse shared presentation components;
do not infer categories for free-text groceries or unrelated reference products.

Verification plan: targeted browser checks for badges alongside real photos,
category edits and illustrations updating together, filter removal/Back,
Watchlist, analysis scope and mobile overflow, plus typecheck, production build,
existing relevant offline tests and formatting/repository checks. Record measured
results after implementation. This is an authorized frontend follow-up, with no
change to ingestion or benchmark calculation.

Delivered: shared `CategoryLabel` and `CategoryTag` presentation now pairs the
existing art with category names throughout offer badges (including offers with
real photos), active category filters, saved-offer labels, item source details,
category change history and AI category output. The native category select has
a 40px preview that follows its selected automatic/manual value. Weekly analysis
lists its existing included categories as illustrated labels. Manual/uncertain
qualifiers and dashed uncertainty outlines remain; unknown values retain neutral
art. Free-text groceries are not assigned a category. All assets, category keys,
photo selection, saved state, ingest and API behavior remain unchanged.

Measured checks: typecheck, webpack production build, targeted ESLint, changed-file
Prettier and repository/whitespace checks passed. Across the selected production
browser scenarios, **62 passed and two pre-existing comparison-copy assertions
failed**. The passing checks cover all 17 category badges plus All at
320/390/768/1280px, artwork alongside a real image, missing/failed/replaced images,
illustrated filter removal and navigation Back, category edits and automatic
restoration, shared edits reaching another browser and Watchlist, source/AI/change
views, editor sizes, weekly scope/start/resume, search, saved lists and keyboard
navigation. The new Back test was corrected to navigate away and back: existing
filter edits use `router.replace` and intentionally do not create history entries.
The editor width assertion now checks that the illustration/select group fills
its column and the select fills the remaining width beside the 40px art/8px gap.
All nine illustration checks plus the editor sizing check passed on rerun.

The two outstanding cases in `tests/e2e/item-editing.spec.ts` expect
`$2.00 per kg less (calculated)`; the existing renderer shows
`$2.00 less (calculated)`. `components/BenchmarkLookup.tsx` has no working-tree
change and the relevant renderer is identical to HEAD. The failing comparison
copy and calculations were not changed as part of this artwork follow-up.
These are recorded failures, not a claim that the full browser suite passes.

Reviewed and saved generated-fixture previews of the
[Browse category rail](../design/previews/category-reuse/browse-1280.png),
[offer badge](../design/previews/category-reuse/offer-390.png),
[native editor preview](../design/previews/category-reuse/editor-390.png) and
[weekly scope](../design/previews/category-reuse/analysis-390.png).
The editor's Bakery selection demonstrates a manual change on the fixture offer;
it is not a source classification claim. This follow-up reuses the section 74
SVG assets, with no additional illustration payload or live ingestion.

## 74. Authorized category illustrations and visual shopping guide — November 24, 2026

The user approved the feasibility-study style and authorized finishing the other
categories and applying the artwork to the app. Proceed with the rollout from
section 73; this is an authorized UI follow-up to the completed checkpoint.
Read the installed Next.js image and CSS guides before editing. Preserve the
existing study and all current category/filter, source-image, saved-state and
navigation contracts.

Implementation plan: finish all 17 category SVGs plus a separate All symbol;
serve local static art through typed reusable components and an allowlisted
mapping. Apply it to category buttons and the shared missing/failed-image
fallback. Keep real flyer images preferred, reserve dimensions, distinguish a
generic illustration from a named product photo, and handle unknown keys safely.
Add Watchlist, empty-results and empty-flyer scenes. Consolidate the welcome guide
into three illustrated shopping tasks, keeping advanced tools reachable through
a disclosure and preserving important data/privacy explanations. Keep calculated
values, dates, comparison evidence, action names and operational warnings clear.

Verification targets: category coverage and static-asset size/safety checks,
source-image success/failure/change handling, image alternatives and keyboard
navigation, URL multi-selection and Back, empty states, welcome links, local-only
asset requests, responsive screenshots, relevant offline regressions, typecheck,
production build, lint/format/repository checks. Production measurements and
deviations will be recorded after checks; no backend or ingestion change is planned.

Delivered: all 17 category illustrations and a separate All symbol now use the
approved teal/blueberry, rounded-line style. `lib/category-art.ts` covers the
existing vocabulary and maps unrecognized values to neutral artwork without
interpolating arbitrary asset paths. Reusable decorative image components serve
22 static local SVGs with reserved dimensions and no new dependencies.

Category buttons retain their labels, counts and selection behavior. The shared
thumbnail component applies category artwork to missing/failed images in Browse,
suggestions, Watchlist and item detail, while preferring real source images. A
changed image URL can recover after an earlier failure. Detail fallbacks have a
visible **Product image unavailable** caption and an accessible alternative;
art beside existing labels is decorative. Watchlist, empty search results and
missing flyer data have distinct scenes and existing recovery actions. The
welcome guide now has three illustrated shopping tasks, with seven advanced
features in a disclosure. Important price, source, privacy and uncertainty text
remains available. No backend, ingestion, source schema, category key, API or
saved-state contract changed.

Measured verification:

- **140/140 Node tests passed**, including category coverage, unknown-key handling,
  self-contained SVG checks and the proposed size budgets. Typecheck, targeted
  ESLint, changed-file Prettier, repository checks and whitespace checks passed.
  The webpack production build passed and was served for browser verification.
- **44 existing production browser scenarios passed**, covering responsive
  branding/keyboard controls, shared category edits, comparison evidence, flyer
  history and Back, search, navigation, save feedback, Watchlist and welcome.
  **9/9 new illustration scenarios passed**: all categories at 320/390/768/1280 px,
  local requests and URL multi-selection, successful/failed/replaced source
  images, stable media dimensions, detail alternatives, unknown keys and three
  empty states. The first combined run had two test-teardown races from pending
  intercepted requests; awaiting their handlers fixed cleanup, and all nine new
  scenarios then passed. No application change was needed for those failures.
- The 22 SVGs total **17,180 raw bytes / 8,319 offline gzip bytes**; the largest
  category is **447 gzip bytes**. These are file measurements, not a claim that
  every page downloads the entire set. Per-file evidence is in
  [production-metrics.json](../design/illustrations/production-metrics.json).
- Separate cold-context local production measurements at 390 and 1280 px used
  generated fixture data, no throttling and a one-second observation after load.
  Browse reused two artwork URLs (All and Produce) across repeated cards:
  **1,486 encoded response-body bytes**. Welcome used three scene URLs:
  **2,008 encoded bytes**; empty Watchlist used one: **565 encoded bytes**.
  These counts reflect that fixture and observed loading window, not full
  category coverage or a field performance guarantee. All six page measurements
  had zero horizontal overflow; observed whole-page layout shift ranged from
  **0 to 0.000206**. See
  [browser-metrics.json](../design/illustrations/browser-metrics.json) for context,
  encoded/decoded/transfer sizes and individual results. The image-failure test
  independently confirmed unchanged media bounds through fallback and recovery.
- Reviewed phone/desktop screenshots and the complete category contact sheet.
  Saved [category set](../design/previews/illustrations-category-set.png),
  [all-category Browse example](../design/previews/illustrations-all-categories-1280.png),
  [welcome desktop](../design/previews/illustrations-welcome-1280.png),
  [welcome phone](../design/previews/illustrations-welcome-390.png) and
  [labelled detail fallback](../design/previews/illustrations-detail-390.png).
  The all-category example uses intercepted fixture items to show the complete
  rail; ordinary Browse, detail, welcome and Watchlist previews use generated
  fixture databases. No real flyer download or live refresh was triggered.

The original study artifacts remain historical. This rollout uses native SVGs
and does not add workflow decoration where operational labels already explain
the action. The earlier feasibility budgets remain targets; the measurements
above are local observations, not a full production traffic benchmark.

## 73. Illustration feasibility study — November 24, 2026

The user requested investigation of category illustrations and other illustrations
to make Batchwise more engaging and reduce text. This entry records findings,
concept assets and a proposed rollout; no application UI or data behavior changed.

### Repository findings

- `lib/categories.ts` contains **17 category keys**: ten food categories, six
  non-food categories, and Uncategorized. Uncategorized remains included by the
  existing Groceries filter; artwork must not change that classification rule.
- Browse renders category buttons in `components/FlyerBrowser.tsx`. It shows
  categories with results plus already selected categories, supports multiple
  selections, and keeps state/counts in the existing URL contract. Every category
  can have artwork without adding empty categories to the rail or changing keys.
- `components/Thumb.tsx` currently shows a tinted initial for missing or failed
  product images. Four callers cover Browse cards, search suggestions, Watchlist
  rows and item detail. One fallback integration could reach all four. Actual
  source photos should remain preferred. This is the highest-value reuse point.
- Thumbnail sizes vary: the current suggestion container is 40 px, Watchlist
  media is compact, and Browse/detail images are larger. An illustration needs
  a recognizable silhouette at 24–40 px, not just detail that works at 120 px.
- The welcome guide has ten feature descriptions and three getting-started steps.
  Adding art beside every paragraph would increase its length. Grouping the
  guide around three illustrated tasks could reduce repeated explanation while
  preserving advanced feature links in a disclosure.
- The 26-glyph local toolbar font covers actions, not a grocery illustration set.
  Keep action icons and category illustrations separate. The current static
  asset setup and installed Next.js image documentation support local SVGs;
  an image library, database schema change, ingestion step or model is unnecessary.

### Recommended visual system and placements

Use a coherent set of simple, rounded SVG illustrations in teal/blueberry with
restrained mint, lavender and warm food accents. Keep category artwork compact;
use a few larger scenes for guidance and empty states. Prefer static art first.
Do not substitute invented product/package pictures for flyer evidence, or imply
meal recipes, guaranteed savings or investment functionality.

| Placement | Proposed treatment | Text reduction |
| --- | --- | --- |
| Category rail | Small illustration, short visible name and existing count | Faster recognition; retain the category label and multi-select semantics |
| Missing product images | Category artwork inside the existing fixed media box | Replace the repeated initial; keep product name, price and dates |
| Empty Watchlist | List + grocery-bag scene, one sentence and Browse action | Replace a paragraph of introductory guidance |
| No filter results | Search/crate scene with a short explanation and Reset action | Reduce repeated recovery instructions; distinguish this from missing source data |
| No flyers loaded | Flyer-stack scene and Update flyers action | Explain the next action concisely |
| Welcome guide | Find offers / Compare quantities / Plan a shop illustrated task groups | Consolidate the ten feature descriptions; retain advanced tools/help links |
| Update & analyze | Small flyer-download and magnifier scenes alongside the two numbered steps | Shorten repeated scope/setup prose through existing help/disclosure controls |
| Price analytics and destructive actions | Continue using charts, values and explicit labels | Keep prices, quantity assumptions, confidence, geography, reference month, attribution and deletion consequences visible where decisions are made |

Proposed coverage for every current category (art directions, not existing assets):

| Key | Illustration direction |
| --- | --- |
| `produce` | Apple and carrot |
| `meat` | Poultry/meat cut |
| `seafood` | Fish |
| `dairy_eggs` | Carton and egg |
| `bakery` | Bread loaf |
| `pantry` | Rice bag and grain bowl |
| `canned_jarred` | Tin and jar |
| `prepared_meals` | Prepared-food tray |
| `snacks_sweets` | Cracker and wrapped sweet |
| `beverages` | Glass and bottle |
| `household` | Cleaning spray and cloth |
| `personal_care` | Soap and personal-care tube |
| `baby` | Baby bottle |
| `pet` | Paw and pet bowl |
| `apparel` | Shirt |
| `general_merchandise` | Neutral utility box |
| `uncategorized` | Neutral grouped shapes, without asserting a product type |

The All control can have a collection symbol without creating another data
category. Category labels remain necessary to distinguish similar silhouettes,
such as Pantry/Canned goods and Dairy/Baby. Inferred categories must retain their
existing uncertainty labels. On item detail, generic fallback art must say that
the product image is unavailable rather than announcing the drawing as a photo
of the named product. Beside an existing visible label, decorative illustrations
should not repeat that label to screen readers. Action buttons keep their action
names, focus behavior and touch targets. See the primary W3C guidance on
[decorative images](https://www.w3.org/WAI/tutorials/images/decorative/) and
[functional images](https://www.w3.org/WAI/tutorials/images/functional/).

### Implementation options and proposed rollout

**Recommended:** trusted, locally served SVG files, with a small typed UI mapping
covering all category keys and a neutral unknown-key fallback. The current shared
category vocabulary remains unchanged. Explicit dimensions preserve media-box
layout. Repeated cards can reuse one category URL instead of embedding its paths
48 times. The future category-art component/mapping is a proposal, not existing
functionality. Keep the SVGs free of scripts, external resources and embedded text.
Avoid adding an SVG optimizer pass-through setting for these local illustrations;
the installed Next.js guide recommends serving SVGs without image optimization.

Inline React SVGs are also possible, particularly for a few theme-sensitive
scenes, but embedding the entire category set in client code/repeated card markup
should be measured before adoption. AI-generated raster art is an alternative
for a larger welcome scene; it would need compression, consistent art direction
and separate review. It is a weaker first choice for tiny category controls.

1. Validate the sample style and its compact silhouettes, then finish the 17
   category assets. Add the All symbol separately and map unknown keys safely.
2. Integrate the category rail and shared missing-image fallback first. Preserve
   actual flyer photos, image error behavior, names/counts, URLs and selection.
3. Add the three empty-state scenes and consolidate the welcome copy around
   the three core tasks. Keep advanced features reachable and meaningful states
   distinct. Add workflow artwork only where it clarifies a step.
4. Verify missing/failed photos, all categories and unknown keys, multi-selection,
   image alternatives, keyboard use, Back and no overflow at 320/390/768/1280 px.
   Measure asset transfers and layout shift on the real app. Run relevant Node,
   type/build and fixture browser checks after integration. Compare recognition
   and task completion with users before claiming a usability improvement.

Proposed budgets, not measured production results: no new runtime dependency;
at most 3 KB gzip per category SVG and 40 KB gzip for the complete category set;
at most 60 KB gzip for the proposed SVG category/scene set combined. Render only
the artwork needed by each surface, reserve dimensions, and cache static assets.
Do not lazy-load a primary above-the-fold illustration indiscriminately; offscreen
artwork and repeated placeholders can use native image loading/caching behavior.

### Study artifacts and measured checks

`design/illustrations/study/` contains four original SVG category concepts
(Produce, Dairy and eggs, Pantry staples, Household), a Watchlist scene and a
standalone contact sheet with large/32 px examples. `category-study.png` is a
preview of that contact sheet, not an application screenshot or a proposed
runtime raster dependency. All 17 finished assets are not delivered by this study.

The four category concepts measure **842–910 bytes each before compression**,
**420–453 bytes each with offline gzip**, totaling 3,537 raw / 1,762 gzip bytes.
The Watchlist scene measures 1,248 raw / 570 gzip bytes. The contact-sheet SVG
measures 7,250 raw / 2,126 gzip bytes. These are file/compression measurements,
not observed browser transfer sizes, load times, or a full-set performance claim.

Parsed all six SVGs successfully and checked for scripts, foreignObject and
external image elements. A local HTML render of the contact sheet resolved five
symbols/nine uses with zero external HTTP resources. Visually reviewed the large
and 32 px examples. Direct-SVG screenshot capture timed out; the self-contained
HTML render produced the inspected preview without starting the app. No formal
recognizability study, live UI performance test or full application test suite
was run for this design-only investigation. Application files, package inputs,
APIs, source databases, jobs and schedules remain unchanged.

Repository checks, `git diff --check`, JSON validation and study-metrics formatting
checks pass. The only tracked application-repository edit is this plan entry;
the SVG concepts, preview and measurements are separate design artifacts.

## 72. Weekly preparation workflow and update breakdown — November 24, 2026

The user authorized reviewing/consolidating Update flyers and Analyze weekly
flyer offers, using Start Analysis and conditional Resume Analysis controls,
and revising the update breakdown. This follows the completed investigation
checkpoint and revises existing behavior, not the benchmark algorithms.

Review: downloads and optional local analysis already have separate protected
workers. Combining them into one automatic action would obscure their different
scope and availability. The UI currently changes Start to Restart after a run,
shows only fetched/saved counts, and omits removed listings. The ingest counter
for saved items includes all upserts, not just new/unique groceries. Download
success can coexist with comparison failure. Client and CSS guidance was read
from the installed Next.js package before editing.

Plan: group the two actions into one numbered preparation panel while retaining
their independent controls, IDs, tab state and Browse return context. Always
offer Start Analysis for a fresh snapshot; conditionally offer Resume Analysis
for unfinished current-week snapshots, and Cancel only while running. Keep token
handling and worker locking intact and block conflicting UI actions promptly.
Show the recorded update phase/store and fetched/saved/removed/error counters,
explain their meaning, and distinguish source and comparison outcomes using only
safe additive status fields. Do not invent per-store totals or completion
percentages. Preserve worker/CLI/database ownership, existing API fields and
accepted lifecycle actions. Verify lifecycle transitions, failures, progress,
tokens, tabs, deep links and phone/desktop layout with offline fixtures; record
actual results after checks.

Delivered: Update & analyze now presents one **Prepare your weekly flyers**
panel with numbered Update flyers and optional Analyze weekly flyer offers
steps. Both remain mounted across tab switches and retain `#update`,
`#weekly-analysis-title`, location settings, credentials, downloads and Browse
context. Start Analysis always sends the existing fresh `start` action;
Resume Analysis appears for unfinished current-week work, including cancelled,
failed, paused and partial runs. Running analysis disables Start and provides
Cancel; completion removes Resume. The backend still accepts start/resume/restart
and legacy empty requests. Current job progress takes precedence over an older
completed report. Analysis activity immediately blocks flyer updates without
waiting for the dataset poller; active data updates block both analysis actions.

The download breakdown reports the observed phase/store and four ingest totals:
flyers fetched, offers saved, listings removed and download errors. A help control
explains upserts, non-unique counts, removed-listing scope and the absence of a
reported total. Unknown counts remain unavailable; recorded zeros remain zero.
Timestamped update activity respects manual scrolling and has Jump to latest.
The optional, allowlisted `Job.flyer_result` exposes only source/comparison outcome
enums; raw worker results/errors remain private. A comparison failure explicitly
preserves the saved-flyer outcome and links to comparison tools with Browse
context. Corrected the stale produce-only/Restart failure message to refer to
Start Analysis and the current weekly source/settings. Added consistent token
input styling. Updated the operations, analysis, API and user guides.

Measured verification: **137/137 Node tests** pass, including safe public outcomes,
unknown result omission and private-error redaction. **7/7 offline Python flyer
refresh tests** pass using mocked HTTP and temporary databases with the real
ingest CLI/worker. TypeScript, the production webpack build, targeted ESLint and
Prettier, repository checks and `git diff --check` pass.

The production browser selection passed **70/70** scenarios. A focused follow-up
passed **6/6**, including one added log-reading regression (**71 unique browser
scenarios** overall). Checks cover fresh/complete/previous-week/report-only states,
cancel/reload/resume, partial failures, availability/tokens, current-job precedence,
mutual action blocking, exact update counters and phase transitions, missing/zero
counts, retained-source/comparison failure, manual log reading, tab state, shared
spacing, deep links, source-generation behavior, search, saving and Back. Reviewed
clean full-page phone/desktop screenshots at 390/1280 px; the workflow checks also
cover 320 px without horizontal overflow. The initial element screenshots captured
sticky navigation/hover overlays; switched those test artifacts to full-page
captures after moving focus/pointer away. No product change was needed for that
capture correction. These are fixture observations, not live performance claims.
No source schema, ingestion command, worker lifecycle, production data, external
job/schedule or deployment changed. Browser servers were stopped after checks.

## 71. Batchwise identity and shopping interface — November 24, 2026

The user selected Batchwise and authorized applying the teal/blueberry palette,
revising the logo, and reviewing and improving the existing UI/UX. This is local
presentation work on the implemented application, not a new benchmark phase.
The completed benchmark investigation checkpoint and existing data contracts
remain applicable. Read the installed Next.js CSS, metadata and app-icon guides.

Review checkpoint: shared controls contain competing teal and forest-green
rules, selected navigation is indistinguishable from price-comparison accents,
the wordmark is hidden at phone widths, and product prices follow long reference
panels. Routine current-week information uses warning styling. Reviewed Browse,
Watchlist and the guide with isolated fixture data before editing.

Plan: introduce a two-color stacked-sheet/portion monogram and matching favicon;
apply Batchwise to the visible identity and metadata; consolidate teal actions
and blueberry navigation/reference colors with a warm canvas. Bring offer prices
before comparisons, improve compact comparison layout, distinguish routine week
information from warnings, and add clearer shopping entry points and keyboard
skip navigation. Preserve all provenance, assumptions, dates and confidence
labels, routes, queries, saved keys, API contracts, worker behavior and Back.
Keep Canada-only scope explicit without implying meal recipes or financial
planning features. Existing exploratory brand files remain separate artifacts.

Verification targets: Node regressions, TypeScript, production webpack build,
format/lint/repository checks and isolated browser checks of branding, keyboard
navigation, search, saving, comparison rendering and responsive layouts. Review
loaded phone/desktop screenshots. Record measured results after verification.

Delivered: Batchwise replaces the visible Flyers identity in the header, loading
screen, guide, metadata and README. A native SVG stacked-sheet/portion mark with
a lowercase b appears in the header and matching favicon; a standalone wordmark
is available at `/brand/batchwise.svg`. The brand specification is recorded in
`design/branding/batchwise/brand.json`. Teal drives primary actions and flyer
values; blueberry drives navigation, page headings and reference series. Removed
the competing forest-green primary-button overrides and retained explicit
warning/error colors. No dependency or generated raster logo was needed.

Offer prices now precede reference panels. Compact comparisons use equal-width
side-by-side tracks with aligned labels and retain units, assumptions, reference
product, geography, month and confidence. Monthly charts pair a solid blueberry
reference series with a dashed teal flyer line and matching legend. Routine
current-week information is visually distinct from expired/stale warnings.
The guide introduces intentional Canadian grocery spending without claiming
recipe generation or investment functionality. Browse has a desktop Watchlist
entry point and the empty current-flyer state links to the existing update page.

Keyboard users can skip persistent navigation. The wordmark remains visible
from 390 px; 320 px retains the named home link and compact mark. Phones use
List and a consistent Menu label, with the active destination retained inside
the disclosure. Count badges accommodate multiple digits. Existing saved-data
keys, source labels, routes, query state, ingestion invocation and Back behavior
remain intact. Updated the user guide and affected branding/menu assertions.

Measured verification: **137/137 Node tests**, TypeScript, the production webpack
build, targeted ESLint/Prettier, repository checks and `git diff --check` pass.
**50 unique targeted production browser scenarios pass** across the original
run and a focused rerun (44 existing scenarios and six new ones). The initial
run passed 44/50: five new tests incorrectly assumed an untouched default list
had already been persisted, and one existing assertion expected the old mobile
Trends label. Corrected only that fixture setup and the intended menu assertion;
the focused rerun passed **7/7** on the same application build.

New checks cover a persisted 120-item list, brand/metadata, header separation,
44 px navigation targets, keyboard skip focus, preserved Browse queries, price
ordering, aligned comparison tracks and the empty-state update route. Responsive
checks cover 320, 390, 768, 1024 and 1280 px without horizontal overflow. Existing
scenarios cover search, saving/retry, watchlist groups and quantities, current
and archived navigation, comparisons/assumptions, monthly charts, disclosure
semantics and utility controls. Reviewed loaded Browse, card and guide screenshots
and the phone/desktop shopping and settings layouts. These are fixture/layout
measurements, not a user-study or full accessibility audit. The known broader
shared-price correction failure documented in section 66 is outside this targeted
selection. No source data/schema, API, worker or external schedule changed;
no live refresh or deployment was performed. Test servers were stopped and the
temporary Next.js type-directory additions were removed from tsconfig.

## 70. Per-group storage estimates and consistent spacing — November 24, 2026

The user requested quick MB/GB breakdowns within Flyer fetch groups and
Monthly-average import groups, and even padding consistent with the app.
Investigation: the existing read-only status response already reports measured
database/journal bytes, retained record counts per source group and dependent
regional comparisons. SQLite shares pages, indexes and metadata between groups;
there is no exact per-group file size or guaranteed deletion savings. Repeatedly
scanning all raw payloads during status polling would add avoidable I/O and still
exclude index/page overhead. This is an authorized follow-up to the completed UI
checkpoint, not a new benchmark implementation phase.

Plan: show measured source-database size beside each source section heading and
clearly labelled per-group estimates split between source data and dependent
comparisons. Allocate database bytes by each group's share of retained records,
using all retained records rather than just the current page. Explain the basis,
shared overhead and overlapping dependencies; show unavailable estimates when
required inputs are absent. Preserve APIs, source ownership and deletion flows.
Replace the data page's 10/14 px compact overrides with shared section/row spacing
tokens and use the same responsive panel padding on Settings and other utility
pages. Verify estimate arithmetic, missing/empty/history-only states, pagination,
mobile/desktop spacing and existing tab/analysis behavior with isolated fixtures.

Delivered: both source sections show measured database size; each group has an
estimated total and source/comparison breakdown in MB/GB. A shared calculation
uses retained counts over all records, independent of the visible history page.
Zero retained rows show zero retained size; unknown or inconsistent inputs stay
Unavailable. A help control explains proportional allocation of whole-database
bytes (including indexes, metadata and any archived comparison storage),
overlapping dependencies and why deletion savings may differ. Backups, downloads
and analysis files are outside these estimates. No new database reads, API fields,
source writes or schema changes were needed. Updated the operations guide.

Shared CSS spacing tokens now drive utility panel padding (20 px on phones,
28 px from 640 px), 16 px row padding and 8/12/16/24 px content spacing. Removed
the data page's compact 10/14 px padding and duplicate row overrides, and aligned
section separators, statistic cards, lists and nested disclosures. Settings,
personal data and custom references use the same responsive panel padding.
The new desktop spacing regression caught an older `#update` rule fixing that
panel at 20 px; removing it resolved the inconsistency. Product tile behavior,
controls, tabs and existing navigation contracts remain unchanged.

Measured verification: **137/137 Node tests**, TypeScript, the production webpack
build, targeted ESLint/Prettier, repository checks and `git diff --check` pass.
**39/39 production browser scenarios** pass, including exact group arithmetic,
empty/unavailable groups, pagination, explanatory help, equal panel padding on
Data and Settings at 320/390/1280 px, and existing group/file management,
reclamation, tabs, navigation, icon/accessibility and analysis lifecycle behavior.
Shared-control checks also cover 768 px. Reviewed phone and desktop group-size
layouts; tested pages have no horizontal overflow. All processing/deletion
checks used disposable fixtures. No live refresh, model inference, production
data deletion, external schedule change or deployment was performed.

## 69. Data page tabs, storage visibility and analysis actions — November 24, 2026

The user authorized reviewing and revising `/data`, choosing tabs or separate
pages, showing storage sizes by group, and removing duplicate Start/Restart
controls while showing Resume only for incomplete analysis. This is a UI revision
to implemented features; the benchmark Phases 1–2 checkpoint is already complete.

Review checkpoint: `/data` stacks updating, analysis, group deletion, file cleanup
and reference maintenance. Database sizes already exist in the read-only status
response but are hidden below a disclosure; backup/download sizes are available
separately. Analysis renders Start, Resume and Restart together, including disabled
actions that do not apply to the current state. The installed Next.js page,
client-component and query-parameter guides were consulted before editing.

Plan: retain `/data` and introduce keyboard-accessible Update & analyze, Stored
data, and Sources & tools tabs. Preserve Browse context, query parameters, legacy
section links and browser Back. Keep processing state mounted across tab switches.
Show database sizes, recovery backups and retained downloads above group history,
with honest scope and missing-data labels. Render one Start/Restart action, Resume
only for unfinished current-week work, and Cancel only while running. Preserve
worker actions, source ownership, API contracts and deletion confirmations.

Verification targets: typecheck, existing Node tests, isolated fixture browser
regressions for analysis, group/file management and tab history/keyboard use, plus
phone/desktop overflow and screenshot review. Results will be recorded after checks.

Delivered: three URL-backed tabs at `/data` retain existing query parameters,
Browse return context and legacy `#update`, `#stored-data` and `#sources` links.
The panels remain mounted so switching tabs preserves progress, form state and
group selections. Arrow keys, Home and End switch tabs with roving focus;
browser Back restores previous tabs. The user clarified that storage groups mean
data categories, not estimates for individual fetch/import records.

Storage by category is visible before group histories, including live databases
and journals, recovery backups and retained downloads. Each category has a size
and percentage of the measured total. Missing measurements are labelled and
excluded; analysis artifacts, personal data, logs and remotely loaded browsing
images are explicitly outside the total. The existing database-only statistic
remains separately labelled. Comparison coverage keeps its own disclosure.

Analysis now renders one Start/Restart action, Resume only for unfinished
current-week work (including partial runs with failed offers), and Cancel only
while running. Completed jobs and saved reports show Restart alone; previous-week
incomplete work does not offer Resume. Existing worker actions and downloads are
unchanged. Updated the current operations, user and analysis guides.

Measured verification:

- TypeScript, **134/134 Node tests**, the production webpack build, targeted
  ESLint and Prettier checks, repository checks and `git diff --check` pass.
- **69/69 fixture browser regressions** pass across analysis lifecycle controls,
  downloads/tokens, data-group and file deletion, automatic storage reclamation,
  pagination, reference refresh, Browse navigation and the new tabs/storage view.
- **7/7 production browser checks** pass for the new tabs/storage view, including
  keyboard navigation, Back, reload, preserved form/query context, legacy section
  links and exact category totals/shares with unavailable data. Responsive checks
  cover 320, 390 and 1280 px without horizontal overflow. Reviewed loaded phone
  and desktop storage screenshots and the desktop Sources & tools view.

The sandbox initially blocked the fixture server's loopback bind; the authorized
browser checks ran with the required execution permission. No production data
deletion, live flyer download, model inference, source schema/API change,
external schedule change or deployment was performed. No benchmark algorithm
changes or new implementation phase were needed.

## 60. Shared frontend controls and small font icons — November 23, 2026

The user requested a frontend UI/UX review and revision, free small font icons,
and reusable, consistent components. This authorizes presentation work on the
existing app. The benchmark Phases 1–2 checkpoint is already complete; this work
does not introduce a new benchmark implementation phase.

Review checkpoint: the app has shared Tailwind controls but repeats button and
page-heading markup, mixes inline SVG and text-symbol icons, and uses inconsistent
compact targets and secondary navigation treatments. Retain the existing warm
neutral/teal design, all copy explaining provenance, and the recent request to
hide Browse tile information hovers. Preserve routes, accessible control names,
URL parameters, saved preferences, item editing, help positioning and Back.

Implementation plan: introduce typed shared Icon, Button, IconButton and
PageHeader components; subset the MIT-licensed Bootstrap Icons 1.13.1 font and
self-host it with its license and reproducible generation instructions. Adopt
these across navigation, search, filters, watchlists, reference pickers, settings,
personal data and refresh controls. Consolidate shared control styles and improve
responsive spacing, focus/disabled states and touch targets. Keep the established
logo and data/chart graphics. No new runtime package, backend changes, database
writes, live refresh, external schedule changes or deployment are in scope.

Verification targets (not yet measured): TypeScript, existing Node tests,
production build and isolated-fixture browser checks for navigation, search,
help, item editing, font loading and overflow at phone/tablet/desktop widths.
Results and any deviations will be recorded here after verification.

Delivered locally: 53 button usages across 22 existing components now use the
shared Button while preserving their native type, ref, form and event props.
IconButton supplies required accessible labels for help, reference removal and
watchlist removal. Utility headings share PageHeader. Native links, summaries,
toggles and selects keep their semantics and share control styling. Replaced
utility SVGs and symbol icons; the existing brand SVG and chart graphics remain.
Weekly paging labels now read “Newer week” / “Older week”, with decorative font
chevrons; updated only those corresponding browser assertions. The native
select-option checkmark remains text because option rendering is browser-owned.

The 26-glyph Bootstrap Icons subset measures **2,592 bytes**, self-hosted and
preloaded with `next/font/local`. Its MIT license, pinned source/hash, glyph
manifest and optional regeneration script are committed-source artifacts; no npm
or Python runtime dependency was added. Help remains portalled, left-aligned,
click-pinnable and dismissible with Escape. Compact help targets are 28 px with
44 px targets on coarse pointers; normal buttons and pagination use 44 px minimum
height. Search icons have reserved input padding rather than overlapping text.

Measured verification:

- **132/132 existing Node tests**, TypeScript and the production webpack build
  pass. Prettier and ESLint checks pass for the frontend and new browser coverage.
- **83/83 browser scenarios pass**: 79 existing regressions covering navigation,
  search, watchlists, saved-data export/restore, item editors, reference selection,
  weekly history, trends and refresh/analysis controls; four new rendering checks
  cover 320, 390, 768 and 1280 px. All use isolated fixture databases and mocked
  processing actions, with a production loopback server.
- New browser checks verify the actual font face loads, font requests stay on the
  app origin, icons stay decorative, visible buttons retain their accessible
  names, search padding clears the icon, coarse-pointer help targets measure at
  least 44 × 44 px, and tested utility pages have no horizontal overflow. Help
  tap/Escape behavior passes at every width. Reviewed phone/desktop screenshots
  of Settings, Flyers & analysis and the watchlist search suggestions.

Build verification used a temporary `.next-ui` output directory and a temporary
Playwright config rather than disturbing the existing development server/build.
Removed generated configuration entries/output after verification. No API,
schema, ingestion, source data, schedule or personal-storage contract changed.
No live flyer downloads, AI inference or deployment were performed. These are measured
regressions and layout checks, not a user-study claim about task speed.

## 34. Authorized weekly OCR → small LLM app action — November 17, 2026

The user requested an app button for all weekly flyer data and visible progression
logs. Implementation is authorized. Extend Manage data with a protected background
job, using the existing local/token authorization and single-flight job infrastructure.
Snapshot every retained offer overlapping the current Thursday–Wednesday Eastern
shopping week, including offers ending/starting during the week. The pilot's
100-item/three-flyer cap must not truncate weekly scope; process bounded batches.

Capture the verified original offer page, release Chromium, run English/French
Tesseract OCR, then send OCR text to the pinned 500M model with its vision projector
disabled and all inference on CPU. Validate the JSON schema, copied evidence,
quantity units, source title and price, and explicit purchase conditions. JSON validity
alone is not correctness. Store OCR, proposals, validation issues, provenance and
checksummed caches separately; never populate source prices/categories or reference
matches automatically. Independent category/reference precision is still unmeasured.

Persist batch snapshots and per-item results atomically; retries reuse intact evidence
and completed extraction. Show counts, elapsed time, estimated remaining time, recent
stage logs and a downloadable full result/log archive. A bounded work session may
pause with explicit remaining counts and a Resume action, without silently dropping
offers. No automatic runtime downloads or ingestion/schedule changes.

Verification will cover weekly boundaries/item overrides, more than three flyers and
100 offers, screenshot integrity and resume, OCR-before-text-inference, unsupported
fields/conditions, worker failures, same-origin authorization, sanitized status, and
the button/progress/error lifecycle in the browser. Record measured results below.

**Current planning checkpoint, November 16, 2026:** local small-model flyer image
analysis and automatic StatCan/Custom reference selection, targeting a Mac chip,
ideally CPU only, with approximately 4–8 GB RAM. Investigation, feasibility limits,
proposed design, tests and phased gates are in
[section 33](#33-local-flyer-image-analysis-and-automatic-reference-selection--november-16-2026)
and [the detailed plan](ITEM_ENRICHMENT_PLAN.md). The user authorized implementation;
the screenshot and CPU extraction pilots are recorded at the end of section 33.
The tested vision models have not passed the correctness gate for automatic population.
The user clarified that cutouts contain no text: section 33 now prioritizes a
small original-flyer screenshot pilot before model evaluation or wider architecture.

**Previous follow-up, November 16, 2026:** the user replaced external-source
research with personal custom unit-price references and explicit reference removal.
Investigation and the Phases 1–2 checkpoint are recorded in
[section 28](#28-personal-custom-price-references-and-reference-removal--november-16-2026).
The user authorized implementation after the checkpoint; local delivery and
verification are recorded at the end of section 28. Section 27 is historical
research, not the active implementation scope.

Section 29 records the dedicated custom-reference management page and controls.
Section 30 records Custom dropdown selection and PDF/email sharing. Section 31
records product/reference export details. Section 32 covers concise shopping
essentials and sharing controls; section 33 records the current screenshot pilot.

Investigated and implemented 2026-11-06 (America/Toronto). The user authorized implementation after the Phases 1–2 checkpoint. The feature is implemented locally and verified; original findings and proposed design below remain as the historical baseline. Final results and explicit design adjustments appear in section 5. The supplied instructions are preserved in [BENCHMARK_GUIDELINES.md](BENCHMARK_GUIDELINES.md).

## 1. Findings

### Existing ingest and real database

Read `flyer_ingest.py` end to end, the README, configuration examples, every `lib/` module, API route, item page, browsing/filter components, remaining components, and relevant layout/styles. No pre-existing project AGENTS.md was present; starting Next.js generated its managed instructions, which have been retained alongside the project agreement.

- Python 3.9+ script using `requests`; this environment has Python 3.13.9, SQLite 3.51.0, Node 24.3.0 and Next.js 16.4.4. No Python dependency manifest or general test runner exists yet.
- Flyer listing: `https://flyers-ng.flippback.com/api/flipp/data`, parameters `locale=en`, `postal_code`, random `sid`. Items: `/flyers/{source_flyer_id}/flyer_items`, `locale=en` and `sid`. HTTP GET retries 429/5xx, timeout 30 seconds, descriptive User-Agent. Default department is Groceries, delay one second, optional merchant filters, repeatable postal-code/region pairs.
- Verbatim fields are whitespace-collapsed; untouched payload is kept as `raw_json`. Category inference checks name/brand first, then weak description fallback, then source department. Ordered keyword rules use the same 17 categories as `lib/categories.ts`; overlapping categories reduce confidence, description-only hits are low confidence, and unknown categories have null confidence. There is no separate stored food flag: web food filtering excludes six named non-food categories and includes uncategorized.
- Storage records both label and explicit/inferred/assumed/none basis. Many fresh food types default to assumed fresh; seafood without wording remains unknown. Frozen product-type rules are inferences.
- `calc_unit()` handles a multi-buy prefix/story, explicit per-unit text, package sizes/multipacks, counts, and dozen. Canonical values are dollars per 100 g / 100 mL / each, rounded to four decimals. Existing factors: kg=1000 g, lb=453.592 g, oz=28.3495 g, L=1000 mL, explicit fl oz=29.5735 mL. Unknown sizes stay null; each is not assumed merely because price exists.
- Ingest **upserts in place**, commits each flyer transaction, and synchronizes removed items. It does not replace the whole database. Empty upstream item lists preserve previously populated flyers. `--keep-days` optionally prunes old flyers and cascades to items; default 0 retains them. WAL, foreign keys, busy timeout, and POSIX `flock` are already used. Exit codes: 0 success, 1 partial, 2 failed, 3 overlapping run.
- Natural identity is `(source_flyer_id, source_item_id)` through `flyers.id`; `items.id` remains stable on an ordinary upsert, but does not survive a rebuild or delete/reinsert. Missing source item IDs are content-derived SHA-1 keys, so a price/name/description edit can create a different identity. Of 12,896 stored items, 12,251 span multiple recorded ingests; this demonstrates repeat-run persistence, not a guarantee of product identity across new weekly flyers.
- The example recommends Thursday 06:00, but the installed crontab actually runs daily at 12:00 against a **different checkout and database**, `../flipp-flyer-scraper/`. The app's configured `FLYER_DB` points at this checkout's `flyers.db`. No schedule or external checkout was changed. Automatic post-ingest matching will only cover writers configured to invoke it; file freshness checks must handle other writers conservatively.

Schema inspected using SQLite `mode=ro`, including explicit and unique indexes and sample records; schema version is 1:

| Table | Rows | Actual columns / constraints |
| --- | ---: | --- |
| `fetch_runs` | 5 | id, started_at, finished_at, status, flyers_listed, flyers_fetched, items_written, items_removed, error_count, notes |
| `locations` | 1 | id, unique postal_code, region_slug, last_fetched_at; current location K1N7K8 / ottawa-on |
| `merchants` | 32 | id, unique name, source_merchant_id, logo_url |
| `flyers` | 65 | id, unique source_flyer_id, merchant_id FK, name, categories_json, valid_from/to, flyer_url, link_source, item_count, items_fetched_at, first/last_seen_at, first/last_seen_run_id, raw_json |
| `flyer_locations` | 65 | composite PK flyer_id/location_id, cascading FKs, last_seen_at |
| `items` | 12,896 | id PK, flyer_id FK, source_item_id; name, brand, description, price, original_price, pre/post_price_text, sale_story, valid_from/to, image_url, cutout_image_url, item_url, link_source, source_category; price_display, category/basis/rule/confidence/note, storage/basis, calc_unit_price/unit/basis; content_hash, raw_json, first/last_seen_at, updated_at, first/last_seen_run_id; unique flyer_id/source_item_id |

Indexes: items(flyer_id), items(category, storage), items(name COLLATE NOCASE), flyers(valid_to, valid_from), flyers(merchant_id), plus unique/PK indexes. Views `v_current_items` and `v_current_items_by_location` exist; the web app builds its own equivalent CTE. Dates are UTC text; current validity uses item dates with flyer fallback. Stored flyer dates span 2026-10-15 through 2027-01-07.

At inspection: 7,297 current items, 6,674 under the default food filter. Latest run #5 finished 2026-11-06 11:46:37 UTC, status ok, 37 flyers, 7,299 writes, 62 removals, zero errors.

| Field | Null rows | Share |
| --- | ---: | ---: |
| price | 1,356 | 10.51% |
| calc_unit_price / calc_unit | 9,182 | 71.20% |
| category_confidence | 4,070 | 31.56% |
| brand | 5,004 | 38.80% |
| original_price, pre_price_text, post_price_text, sale_story, source_category | 12,896 each | 100% |
| name, item valid_from, item valid_to | 0 each | 0% |

All-item unit counts: 2,698 mass, 938 volume, 78 count. Current-item counts: 1,516 mass, 516 volume, 41 count, 5,224 without units. Confidence: 7,247 high, 1,579 medium, 4,070 null; no low rows in this sample. Storage: 6,127 unknown, 3,439 fresh, 2,606 shelf-stable, 724 frozen.

Important sample observations:

- Item 3: lactose-free milk 2 L, $5.75, calculated $0.2875/100 mL. Ordinary milk must not automatically absorb lactose-free variants.
- Item 9: French `1,5 LB` is currently parsed as `5 LB`; item 19 `1,42 L` as `42 L`. A range such as `770 G–1,13 KG` selects a single endpoint. These are existing defects, not safe comparison evidence.
- Price adornment fields are entirely absent in the current DB. We cannot reconstruct member-only terms, limits or per-lb prices that exist only in an image. Do not invent missing conditions or derive size from images.

### Web behavior to preserve

`lib/db.ts` owns one read-only `better-sqlite3` connection with a five-second busy timeout. It caches by path only, so it currently will not reconnect after atomic replacement. Default DB path is `../flyers.db`, unlike Python's `./flyers.db`; explicit configuration is required to align them. The existing `.env.local` does align this app to its local DB; no secret values were read into the plan.

`parseFilters()` clamps limit to 1–200 (default 60), offset >=0, query length <=100, limits CSV lists to 30, validates sort/storage/unit/postal values, and parameterizes values. Category values are syntax checked rather than membership checked. A current-items CTE joins items/flyers/merchants; search escapes LIKE metacharacters. Postal filtering uses flyer_locations. Unit sorting adds a same-unit restriction. Facets omit their own category/store/storage filter while retaining the others. Each response also queries total-current, locations and latest finished run; there is no server result cache. `/api/items` returns existing `{items,total,facets,meta}`, 503 with error/hint for unavailable DB, otherwise 500 on query failure.

`getItem()` also serves expired items. Existing cross-store similarity probes up to three name tokens, caps candidates at 400, uses Jaccard >=0.6 and same category/storage, then unit compatibility if known. `lib/similar.ts` removes digits and percentages: **do not reuse it for benchmark matching**, where fat percentages and qualifiers matter.

URL parameters are the source of truth. Only a bare URL restores localStorage filters/sort (`flyer:filters:v1`); search uses sessionStorage (`flyer:q:v1`). Reset persists defaults. Response cache (`flyer:resp:v1:`) is in memory and sessionStorage, eight entries, 30-minute TTL, keyed by full API query including limit; cached content renders before a background fetch. Loaded count is stored separately by filter query. Pages start with 48 items; Show more increases the requested limit, but the API caps at 200, an existing pagination limitation to address while preserving the cap. BackLink uses a session flag and router.back to preserve scroll and query state. No dataset generation participates in cache validity yet.

Tiles already show normalized unit prices and `(calculated)`. Existing dashed labels, skeletons, error/empty states, responsive filter sheet (<900 px), focus styles, and cross-store comparison must remain. Visual browser/mobile verification was not performed in this investigation; no browser automation package is installed.

### Baseline checks and performance

| Check | Result |
| --- | --- |
| `.venv/bin/python flyer_ingest.py --selftest` | 22/22 pass, offline; classification/storage assertions only |
| `./node_modules/.bin/tsc --noEmit --incremental false` | pass |
| `npm run build` | pass: home, not-found, items API, item detail |
| Local `npm run dev -- --hostname 127.0.0.1 --port 3100` | starts successfully with permission to bind a port |
| HTTP `/`, `/item/3`, `/api/items?limit=48` | all 200; list returned 48 items, expected totals/facets/meta |
| General Python/TS/E2E suite, lint/format scripts | absent; no `npm test` script; no Playwright installed |

Warm local development HTTP timings: one warm-up discarded, 20 sequential curl requests per query, wall time including request/JSON/SQL. These are a baseline, not production measurements:

| Query | Median | p95 (nearest rank) |
| --- | ---: | ---: |
| `limit=48` | 27.46 ms | 29.91 ms |
| `category=produce&limit=48` | 16.69 ms | 17.90 ms |
| `sort=unit&unit=per_100g&limit=48` | 27.55 ms | 29.49 ms |

Equivalent default list SQL measured independently over 30 warm samples: median 0.24 ms, max 0.44 ms. `EXPLAIN QUERY PLAN`: scan items via idx_items_name, flyer and merchant PK lookups, temporary B-tree for the final ordering term. This isolated SQL measurement excludes facets/counts and is not endpoint latency. Benchmark coverage, precision and after-change latency are **not yet measured**.

### Reference project

Examined [reference repository](https://github.com/akkarachaiwangcharoensap/statscan-grocery-app), tree commit `60fc206ea1eddc39d614fb8afd6b9844f8d307a1`: processor, all utility/hook implementations, calculator, raw CSV and published JSON.

Ideas to reuse: separate label cleaning from quantity extraction; distinguish per-unit and package prices; normalize quantities before comparison; split city/province labels; compare signed percentage `(local-average)/average*100`; support price-plus-quantity input. Its hook loads the entire JSON, and a location hook persists/synchronizes selection. Conversion helpers separate dimensions; inverse quantity factors convert prices.

Weaknesses to avoid: keyword category order can misclassify frozen/canned variants; no confidence; unknown quantities default to each, dozen/count bases are lost, and per-gram/per-mL handling is unsafe. Its `oz` means fluid ounces, unlike this ingest's mass `oz`; preserve this repo's explicit distinction. Cleaning strips parentheses and punctuation that may contain identity qualifiers. Processed output omits quality flags and source series identifiers. The JSON does include historical records, but is a flat deployment artifact without relational provenance or queryable revision history. README regeneration path says `public/data/grocery-data.json`, while the file/hook use `public/grocery-data.json`.

Observed raw reference CSV: 129,660 rows. Published JSON: 129,651 price records, 105 cleaned products, 13 locations, dates 2017-01 through 2025-11, processed 2026-02-17, approximately 33.7 MB. Metadata product count is not interchangeable with source product-member count. Use ideas only; do not import this app's architecture or copy its implementation.

### Official StatCan verification and sample

Verified [table 18-10-0245-01](https://www150.statcan.gc.ca/t1/tbl1/en/tv.action?pid=1810024501), product ID `18100245`, monthly cadence, release 2026-11-04. Downloaded cube metadata marks it CURRENT; the table lists an older table it replaces, with no successor identified. Full-table CSV ZIP and SDMX are offered. [WDS and its guide](https://www.statcan.gc.ca/en/developers/wds/user-guide) also support metadata and full-table download discovery without an API key. Choose the full CSV ZIP, with metadata from the same archive.

Sample downloaded to temporary storage, not the repository: [18100245-eng.zip](https://www150.statcan.gc.ca/n1/tbl/csv/18100245-eng.zip), 1,694,531 bytes compressed; data CSV 19,137,660 bytes, metadata CSV 10,423 bytes. SHA-256 `5f170d25656c3036dd1bae0e969210f4e88dcbafcbd5b3f07c3018d773c8d652`. Actual GET headers supplied ETag `"19db43-65f73666b4670"` and Last-Modified `Wed, 04 Nov 2026 13:31:44 GMT`. A repeat GET with If-None-Match returned **304, zero downloaded bytes**. This directly verifies the chosen cheap update check; checksum comparison remains a fallback when validators disappear or change without data changes.

Profile: 142,740 rows; 110 source product members; 13 geographies (Canada, ten provinces, Whitehorse/Yukon, Yellowknife/Northwest Territories); 2017-01 through 2026-09. No territorial aggregates or Nunavut observations. `UOM=Dollars`, scalar=units; quantities live in product labels. Columns: REF_DATE, GEO, DGUID, Products, UOM, UOM_ID, SCALAR_FACTOR, SCALAR_ID, VECTOR, COORDINATE, VALUE, STATUS, SYMBOL, TERMINATED, DECIMALS. Thirty-seven blank values have STATUS `..`; all remaining status entries and all symbol/terminated entries are blank in this sample. Metadata provides the flag legend and product/geography dimension member IDs. Preserve all flags, including ones not present today; empty is not zero. Product IDs come from metadata member IDs / product coordinate component, never row number or cleaned name; VECTOR identifies a product/geography series.

Unit labels include per kilogram, fixed grams/kilograms/litres/millilitres, unit, dozen and `Tea (20 bags)`. Metadata distinguishes fixed-size products from standardized package ranges; milk 1 L / 2 L / 4 L are separate benchmark products. Revised historical observations are possible. City observations must not be presented as territorial averages.

Critical semantic correction: the [methodological supplement](https://www150.statcan.gc.ca/n1/pub/62f0014m/62f0014m2022007-eng.htm) describes sales-weighted transaction prices, including sales/promotions where applicable, excluding taxes. It also cautions that changing product composition affects comparisons over time. The requested “average regular retail price” description is therefore inaccurate. UI wording will be: **“StatCan averages include sales and promotions; this flyer offer may have different sizes or conditions.”** History is contextual, not a pure inflation measure.

[Statistics Canada Open Licence](https://www.statcan.gc.ca/en/terms-conditions/open-licence) permits reuse with source acknowledgment and distinguishes reproduced data from adaptations. Use its value-added notice for normalized comparisons, replacing product/reference placeholders: “Adapted from Statistics Canada, Monthly average retail prices for selected products, [reference month]. This does not constitute an endorsement by Statistics Canada of this product.” For verbatim source values, also use the licence's reproduction notice with product/month and its as-is permission statement. Link source table and licence in the Data panel, item detail and README; show a compact source/month/confidence basis on badges with expanded attribution accessible from the page. No StatCan logo. Flyer images remain third-party CDN content.

Postal geography verified against [Canada Post addressing guidelines](https://www.canadapost-postescanada.ca/cpc/doc/en/support/addressing-guidelines.pdf) and [FSA definitions](https://www.canadapost-postescanada.ca/cpc/en/support/articles/delivery-standards/important-definitions.page): A→NL, B→NS, C→PE, E→NB, G/H/J→QC, K/L/M/N/P→ON, R→MB, S→SK, T→AB, V→BC, Y→YT. X is shared: X0A/B/C→NU, X0E/G and X1A→NT. Unknown X FSA uses national fallback, never an invented territory.

### Assumptions and deviations resolved

1. Preserve this repo's upsert-based flyer lifecycle, rather than implementing the guideline's assumed weekly replacement. Do not alter the separate installed cron job.
2. Keep legacy unit calculations byte-for-byte equivalent during extraction; comparison-only safety checks reject decimal-comma/range/alternative-size ambiguities. Correcting the existing parser is a separately reviewed behavior change.
3. “Every item compared” means every item receives a decision/reason, including no benchmark or not comparable. Coverage must remain honest.
4. Default comparison scope follows an explicit postal filter; otherwise use the sole province shared by that flyer's locations, or Canada when absent/ambiguous. No IP/browser geolocation. Territorial city data is history/detail context only unless explicit city selection is added later.
5. Use same/latest global reference month with province→national fallback in that month, rather than silently using an older provincial value. Flag age >120 days relative to flyer start (or build date when absent). For expired items select the latest month not after its flyer date to avoid future-data comparisons.
6. Fixed-size StatCan milk products require the same flyer package size; don't choose an arbitrary normalized milk variant. Preserve other decisive qualifiers rather than inventing more-specific StatCan labels.
7. New job records use durable JSON files in a server-owned state directory, not a fourth source database. Failed pipeline audit records live there so failure does not modify the last good StatCan DB; import audit summaries into subsequent successful builds.
8. Leave wrong-match reporting as a documented follow-up; curated seeds provide the first correction mechanism.
9. This turn completes the explicitly requested plan checkpoint; it does not claim the feature's definition of done. No automatic commits, deployment or external schedule edits.

## 2. System design to implement

### Topology, ownership and publication

| File | Writer | Lifecycle |
| --- | --- | --- |
| `flyers.db` | existing flyer ingest | existing per-flyer transactional upserts, optional pruning |
| `statscan.db` | StatCan pipeline | independent validated monthly publication, full history |
| `benchmark.db` | matcher | derived immutable generation after either source/config/version changes |

Separate files isolate write locks/cadences and let either source rebuild/backup independently. Matching belongs to neither source. A single combined DB was rejected because it couples ownership and write locks; a shared access layer can hide boundaries if consolidation becomes appropriate later.

For list views choose denormalized benchmark snapshots. Use a read-only ATTACH of `benchmark.db` to the flyer connection for a single SQL LEFT JOIN to indexed comparison rows, so benchmark filters, facets, sorting, count and pagination happen in SQL before LIMIT. This is one additional file, not one lookup per item. Detail/history may additionally attach StatCan or use a fixed number of DAL reads. SQLite's usual attach limit is ten; only two additional files are needed. Cross-file WAL does not provide a globally atomic snapshot: generation IDs, source fingerprints, consistent read transactions, and mismatch checks are required. Preserve flyer WAL writes; publish generated files in DELETE journal mode after closing/checkpointing builders, with no live WAL sidecars at rename. Read-only attached files must never be initialized or migrated by Node. Missing optional DBs degrade to ordinary flyer browsing.

Matchers read each source in a consistent read transaction (including WAL content), record successful run IDs and relevant item hashes, and verify no source change before publication. Retry boundedly if a concurrent ingest changes inputs. A new source with an old derived generation must produce an explicit pending/stale state and hide outdated savings; never join solely on a recycled numeric item ID. Replacing source and derived files cannot be one atomic multi-file operation, so fail-safe generation checks are essential.

Stable benchmark item key: hash a versioned serialization of source_flyer_id, source_item_id and flyer validity window. Store numeric item_id only as a generation-local accelerator, and input hash including item payload, derived labels/prices, dates, location/province context, matcher settings and seed checksum. Any changed field invalidates that decision. Retain expired snapshot history for 90 days after validity end; prune only derived rows, never overrides. Unknown expiry retained until missing for 90 days. New weekly offers are new entities, not permanent product IDs.

### Proposed `statscan.db` schema and migrations

Forward-only numbered SQL migrations, schema_migrations(version PK, applied_at, checksum), foreign_keys ON, busy timeout, checked enums and nonnegative finite numeric validation. Migrations operate only on a staged copy/new DB.

| Table | Fields / keys |
| --- | --- |
| ingest_runs | id PK, started_at, finished_at, status, source_url, release_date, etag, last_modified, source_sha256, pipeline_version, rows_read/inserted/updated/rejected, error_message, latest_month, generation_id |
| products | product_id PK (table-scoped StatCan member ID), original_label, display_name, source_unit, unit_quantity, canonical_unit nullable, canonical_quantity nullable, category, category_confidence, category_basis, normalized_tokens, qualifiers_json, size_policy, member_notes |
| geographies | geography_id PK (source member), dguid, original_label, kind country/province/city, province_code nullable, parent_geography_id nullable FK |
| prices | product_id FK, geography_id FK, ref_month, value nullable, canonical_price nullable, uom/uom_id, scalar_factor/scalar_id, status, symbol, terminated, decimals, vector, coordinate, comparable flag/reason, ingest_run_id FK; PK(product_id, geography_id, ref_month) |
| latest_prices | materialized rows keyed product_id/geography_id, chosen ref_month + source value/canonical price/flags; national fallback subset/view |
| product_search | FTS5(product_id unindexed, tokens), rebuilt with products; indexed-token fallback if FTS5 absent |

Prices index `(geography_id, product_id, ref_month DESC)` complements the natural PK. Product category/unit indexes support candidate gating. FTS5 is available in the inspected Python SQLite build; probe target builds and fall back to a small token index. Metadata identity/member notes remain structured alongside original labels. Preserve unavailable rows, do not backfill zeros; unknown flags disable comparison until classified. `F`, `x`, `..`, `...`, terminated or nonpositive/invalid values cannot drive comparisons; `E` is cautionary and excluded from default savings. Preliminary/revised values retain labels.

### Proposed `benchmark.db` schema

No cross-file foreign keys: enforce source identity/fingerprint validation in the builder and DAL.

| Table | Fields / keys |
| --- | --- |
| build_runs | id PK, timestamps/status, generation_id, flyer run/source fingerprint, StatCan generation/run/checksum, matcher_version, config/seed checksum, counts/matched/comparable/coverage, golden-set precision when actually evaluated |
| matches | item_key PK, current flyer_item_id, source IDs/window, input_hash, product_id nullable, method, score, confidence, tokens_json, explanation, rejection_reason, matcher_version, first/last_matched_at, build_run_id |
| comparisons | PK(item_key, scope_code), accelerator flyer_item_id, product identity/name, flyer normalized value/unit/basis, benchmark original/normalized value/unit, requested scope, actual geography/id/type, fallback reason, ref_month, signed absolute/percent difference, status, conditional flags, stale flag, quality flags, match method/score/confidence/explanation, source fingerprints, build_run_id |
| curated_overrides | seed_id PK, kind force_match/force_no_match/alias, item selector or normalized alias, product_id nullable, reason, source seed checksum; deterministic specificity and reject conflicting seeds |

Indexes on `(flyer_item_id, scope_code)`, `(scope_code, status, confidence, percent_difference, item_key)`, and `(product_id)`; verify plans using the real filtered hot queries. Precompute Canada plus available province scopes, allowing postal changes without request-time matching. Default scope is derived from flyer locations. Missing tables/fields must surface unavailability, never false comparisons. Seeds under `data/curated/` are version-controlled and always reloaded; DB rebuilds cannot erase them.

### Python layout and commands

Use a small `grocery_pipeline/` package:

- `common/config.py`, `db.py`, `http.py`, `logging.py`, `units.py`: explicit paths, connection helpers, retry/timeout HTTP, structured logs, shared dimension factors/normalization. Extract flyer `calc_unit` behavior without changing output; add a stricter quantity-evidence validator for benchmark eligibility. Retain public imports/CLI in `flyer_ingest.py`.
- `statscan/fetch.py`, `validate.py`, `parse.py`, `normalize.py`, `load.py`, `migrations/`: independently testable stages.
- `matcher/normalize.py`, `candidates.py`, `score.py`, `compare.py`, `persist.py`, `migrations/`: deterministic decisions and explanation.
- `jobs.py`, `status.py`, `__main__.py`: worker, audit/status, CLI.

Proposed CLI: `python -m grocery_pipeline refresh-statscan [--force]`, `match`, `refresh-all`, `status`, and `worker --job-id <server-created-id>`. Add an offline raw-archive replay option on CLI only. Refresh-statscan triggers matching after a successful source update; after a 304 it still repairs missing/outdated comparisons. Existing flyer main may optionally trigger matching on success/partial data change, logging a separate matcher failure without changing flyer success semantics. The external checkout's cron requires a documented opt-in integration; no implied modification.

Fetch with If-None-Match / If-Modified-Since, explicit timeouts/retries, maximum archive/uncompressed sizes, expected member allowlist and ZIP CRC checks; reject traversal and duplicate/unexpected members. Validate Content-Length when available and compute SHA-256 (local checksum, not a claim of upstream authenticity). Publish raw ZIP/CSV under git-ignored `data/raw/<release>-<checksum>/` only after complete validation. A forced redownload still skips a data rebuild when the validated content checksum is unchanged unless reprocessing/version change is requested.

Validation defaults: reject missing required columns, conflicting duplicate natural keys, invalid dates/identities, >20% row drop vs previous successful full release, regressed latest month, or >0.5% malformed numeric nonmissing values. Recognized missing/status values are retained and excluded from the malformed denominator. Log unknown columns without dropping source fields; a renamed required column fails. Build first ingest sanity checks against nonempty products/geographies/months; record counts instead of hardcoding today's 110 products. Thresholds are server configuration and tested at boundaries.

Copy the previous source DB via SQLite backup into a staging file, apply migrations, upsert the complete release (including revised historical values), retain prior full history and run records, refresh latest materialization/FTS, run foreign_key_check/integrity_check and count validation, close the builder, preserve a validated `.previous` generation, then os.replace the live file on the same filesystem. On first load build from scratch. Do not rename an open WAL DB or copy only its main file. Persist job/audit failure independently; unchanged requests update last-check metadata without manufacturing a new data generation.

### Matching and comparison rules

1. Food/category eligibility uses the existing vocabulary; unknown/low-confidence categories require explicit curated evidence. Store a reason for every rejected item. Baby formula and non-food StatCan products are ingested for completeness but initially excluded from automatic grocery savings views.
2. Normalize Unicode/case and packaging tokens while retaining fat %, fresh/frozen, meat cuts, lactose-free, organic, species and other decisive qualifiers. Versioned aliases include singulars/synonyms/known brand boilerplate. Bilingual/unknown variants without maintained aliases can remain unmatched.
3. FTS/token candidates are category and unit compatible. Hard disqualifications: missing decisive noun, contradictory cut/type/fat/storage qualifier, incompatible dimension, unsafe quantity, ambiguous multi-product offer. No mass↔volume density assumption or mass↔count guess. A curated match can select identity but cannot override unsafe numeric comparability.
4. Initial score weights: identity noun 0.50, qualifiers 0.25, category 0.15, unit/size 0.10; missing mandatory qualifiers disqualify. High requires >=0.90 and >=0.15 lead over runner-up; tentative low requires >=0.80 and >=0.10 lead; below these or ambiguous ties remain unmatched. Golden-set evidence may tighten thresholds; record any change, version it and rerun all decisions. Equal-name milk size variants require package-size selection before scoring.
5. Apply curated force-match/no-match last, with aliases feeding normalization. Store score/components/tokens/method/explanation even when unmatched. A force-match still passes unit/quantity/quality safety gates.
6. Canonical price = price / quantity in grams or mL ×100, or price/count. kg/L → divide price by 10; 500 g → price/5; dozen → price/12; explicit each/unit → unchanged; tea bags → count only with explicit count evidence on both sides. Use shared legacy conversion factors consistently; no inferred density or default each. Round only display/snapshot fields as documented; calculation preserves precision.
7. Multi-buy terms use the existing normalized per-item calculation and mark conditional. Member-only/limits/from/ranges are preserved if present; ambiguous price/size ranges are not comparable. Explicit conditional prices may display a labelled comparison but are excluded from default savings sort. Missing hidden image terms remain a documented limitation.
8. Geography uses selected postal province, then that item's unambiguous flyer province, then national; fallback and reason are visible. Use province/national at the same applicable latest month. City series remain city context, not a proxy territory. Flag old benchmark months (>120 days) and exclude stale values from default savings views.
9. Fixed statuses: `below_benchmark`, `near_benchmark`, `above_benchmark`, `not_comparable`, `no_benchmark`. Dataset unavailability/pending is a separate freshness/reason flag. Signed difference = flyer − benchmark; percent = difference/benchmark×100 with positive benchmark required. Near tolerance is inclusive ±3% (configurable). Sort by increasing signed percent; never claim guaranteed savings or a best price.
10. Incremental input fingerprint includes source generations, item evidence, scopes, thresholds, matcher version and seed checksum; safely reuse only identical decisions. Compare all eligible new/changed items and retain bounded expired history. Log coverage for both all current items and eligible unit-priced items, plus separately evaluated golden precision; coverage is not accuracy.

### Web access, API and cache design

Keep connection ownership in `lib/db.ts` (or its internal `lib/data/` helpers) with typed queries in `lib/query.ts` / `lib/benchmarks.ts`; dataset orchestration in `lib/datasets/`. Routes/components never open SQLite. Before queries detect path/inode/device changes for replacement and generation changes for same-inode writes; close/reopen all affected attachments and prepared statements. Do not reconnect on every flyer WAL write; use source run/input validation for content changes. Recheck once on a swap-related read failure. Read transactions bound list totals/facets/items consistently.

Add shared types to `lib/types.ts`, additive `item.benchmark` objects and `meta.datasets`/generation token, retaining all current fields. Reasons, units, geography/month, confidence/quality, derived basis and signed differences are explicit. When optional DBs are absent, browsing works with unavailable metadata and nullable comparisons.

Proposed parameters: `benchmark=1`, `comparison=below_benchmark,near_benchmark,above_benchmark,...` (validated enum list), `benchmark_confidence=high|all` (high by default in comparison/savings views), `sort=benchmark` (label “Biggest difference below average”). Preserve all old sort/filters and cap 200. Comparison facets omit their own selection while following other filters. Use a LEFT JOIN and request-scope rows before WHERE/COUNT/ORDER/LIMIT; no per-item SQLite calls. Append a stable item key tie-breaker to sorts. Fix Show more to fetch additional pages with offset and merge/dedupe client-side, keeping existing API cap, restored item count and scroll.

`getItem()` adds match explanation and selected-scope recent 12-month history (missing months remain gaps) plus other available geographies, using a bounded number of queries. Detail URLs should retain selected postal scope where present while existing `/item/:id` remains valid.

Cache: version response shape to v2 and include canonicalized query + combined dataset generation. On mount/back-navigation/focus check lightweight dataset status before displaying cached benchmark values; ordinary flyer cached rendering may remain immediate. On changed generation purge both memory/session response caches and trigger current-page revalidation, preserving preferences, scroll and loaded count. Poll the status while a job is active and use BroadcastChannel/storage notification for other tabs; external CLI updates are detected on focus/periodic freshness checks. No saving a refresh token in browser storage. Add new filter keys to preference/URL/reset logic with defaults for v1 saved values; invalid fields safely fall back.

### Dataset management, safety and configuration

Registry entries: flyers, statscan, matcher, with source, capability/reason, last check, last successful source run, release month, counts, generation, suggested next check, active job. `GET /api/datasets`; `POST /api/datasets/:dataset/refresh` with validated boolean force only; `GET /api/jobs/:id`. Return 202 with job ID; duplicate refresh attaches to existing job. Preserve `{error,hint?}` and add optional machine error code; 400 invalid, 401 missing/invalid required credential, 403 origin/host forbidden, 404 unknown ID, 429 rate limited, 503 unavailable capability. Public status never exposes paths/tokens/raw exceptions.

Spawn a fixed Python executable/module with fixed argument arrays, no shell and no user URLs/paths. A detached persistent-disk worker updates atomic JSON job records with checking/downloading/validating/loading/matching/done/failed stages. Lock acquisition uses OS locking where supported; it survives Node restarts and releases on worker death. Jobs contain PID, heartbeat and timeout; reconcile orphan running state only after verifying owner/lock state. Serialize derived builds against each other; source refresh jobs may attach to an existing matching job. Capture bounded logs, actionable errors and a seven-day job retention policy. Re-download/statcan operations cannot lock flyer writes. A source refresh can succeed while matching fails; report both outcomes and suppress stale comparisons.

Default refresh permission: genuine loopback binding/peer plus strict allowed Host and same-origin checks; never trust arbitrary Host/X-Forwarded-For to prove localhost. If transport cannot establish that safely, disable local mode. Remote mode requires configured bearer token, constant-time compare, same-origin/CSRF checks and explicit server opt-in. UI uses transient token entry only when needed. Rate limit refresh attempts per identity (e.g. 5/minute) plus single-flight; bound body size and do not accept arbitrary dataset IDs, paths or executable arguments. Multiple Node processes rely on durable worker locks rather than only in-memory state.

Capability checks: persistent writable state directory, configured Python executable/package, supported lock mode, readable source files. Disable/hide actions with a clear reason when unavailable/serverless. Flyer refresh initially disabled unless explicit server-side location/store configuration and writer ownership are configured; no client-supplied ingest locations. UI can trigger the local writer only, not the unrelated cron checkout.

Document proposed environment defaults in `.env.local.example` and a Python example: existing FLYER_DB/FLYER_LOCATIONS; STATSCAN_DB and BENCHMARK_DB default next to resolved FLYER_DB; PIPELINE_RAW_DIR=data/raw; PIPELINE_STATE_DIR=data/state; PIPELINE_PYTHON; DATASET_REFRESH_ENABLED=local; DATASET_REFRESH_TOKEN unset; official STATSCAN_SOURCE_URL; NEAR_BENCHMARK_PCT=3, BENCHMARK_MAX_AGE_DAYS=120, BENCHMARK_RETENTION_DAYS=90; validation and lock/HTTP limits above. Resolve relative paths once and share with workers; never pass URLs/paths from clients. Additional configuration must have documented defaults and bounds.

CLI scheduling recipe: weekly check, e.g. `0 7 * * 1 cd /path/to/flyer-web && /path/to/.venv/bin/python -m grocery_pipeline refresh-statscan`; flyer schedule remains as configured. Document absolute executable/data paths and timezone. A persistent Node host is required for UI workers; CLI scheduling remains available without the UI.

### UI changes

- Tile badge with arrow/equality icon **and text**, percent difference, calculated label, compact geography/month/confidence basis accessible on focus; dashed tentative match styling. No badge for no benchmark; item detail provides reason. Existing calculated unit line is retained.
- Filter group for has benchmark, five statuses with context-sensitive counts, and high-confidence-only switch. Add comparison sort; high-confidence, nonconditional, fresh evidence is the default savings view. Persist in URL/preferences and clear/reset consistently.
- Item section with source product, why matched, score/tokens/method/confidence, both same-unit prices, signed difference, conditions/quality/freshness, province/national fallback, month, attribution and source links. Lightweight SVG history plus accessible table, missing-month gaps; source mix warning. Plain reasons for unavailable/not-comparable states.
- Data panel reachable from header/footer: every dataset's last check/success, release month and counts; refresh/re-match buttons with disabled reason, force toggle, job progress/results/retry. Source attribution remains accessible wherever derived data appears.
- Preserve existing visual language and back-navigation. Reuse skeletons and empty/reset states, add actionable retry. Validate at 390 px and desktop, keyboard focus/sheet containment, screen-reader labels, text contrast and noncolor status cues.

## 3. Ordered implementation and acceptance gates

Each phase ends with relevant checks, measured results, and deviations appended here before proceeding. No network is required by automated tests. Do not auto-commit; keep logical reviewable changes.

| Step | Work | Acceptance |
| --- | --- | --- |
| 1 (complete) | investigation and design; persist guideline and project agreement | source/DB findings, measured baseline and plan presented; no runtime changes |
| 2 | shared Python helpers and offline fixtures | existing CLI/selftests pass; before/after derived columns and fixture SQLite rows identical, including legacy oddities; no network/live ingest |
| 3 | StatCan migrations/stages/CLI | fresh build from archive; second request 304/no changes; offline replay idempotent; revised historical value updated; corrupt ZIP/schema/regression/drop failures leave previous DB usable; source audit/status accurate |
| 4 | matcher, seeds and benchmark publication | >=50 independently hand-labelled fixtures with positives, near misses and must-not-match; initially require 100% precision on labelled positive predictions and zero forbidden matches; explicit coverage report without minimum; deterministic/incremental rebuild and all hard rules tested |
| 5 | read-only DAL and additive API | old fields/filters/sorts intact; missing optional DB works; generation/input mismatch suppressed; SQL filtering/facets/pagination work before LIMIT; same-/cross-province cases and atomic swaps tested; no N+1 |
| 6 | durable jobs and dataset routes | concurrent clicks/processes start one worker; 304 repairs stale matcher when needed; failure/restart/orphan recovery works; rate/origin/token tests; old good data remains readable; client observes generation changes |
| 7 | UI, prefs/cache, history, data panel | browse→benchmark filter→detail E2E; old saved prefs migration; cache invalidation after CLI and UI update; restored multi-page count/scroll; mobile/desktop and keyboard checks; honest labels/attribution |
| 8 | final documentation and verification | README, ARCHITECTURE.md, MATCHING.md, config/scheduling examples, offline test commands, quality checks, fresh-clone rehearsal, metrics and limitations recorded |

Testing tools planned: pytest + small committed ZIP/CSV/metadata fixtures (missing/flagged values, malformed inputs and revisions), Ruff formatting/lint and typed Python boundaries; lightweight TS test runner for parsing/query construction, comparison arithmetic, preferences/cache; lint/format tooling compatible with the installed Next.js; Playwright with prebuilt local fixtures if dependencies/browser binaries can be installed. Add only tests that protect behavior, safety or compatibility. Keep all test database writes in temporary directories.

Required Python scenarios include every mass/volume/count conversion, decimal-comma/range rejection, geography mapping including X FSAs and city distinction, dimension conflicts, cut/fat/storage contradictions, alternative-size ambiguity, seed precedence/conflicts, positive benchmark denominator, ±3% boundaries, conditional/stale/quality exclusion, date-aware lookup, idempotency, rollback and single-flight crash recovery. TS/API tests cover validation/clamping, SQL injection-shaped inputs, facets under combined filters, unavailable sources, no stale mismatched snapshots, swaps/reconnection, pagination >200 and default preference migration. Refresh authorization must be exercised against spoofed Host/forwarding and cross-origin requests.

Performance acceptance: repeat the same warm 20-request method on the same data/host and record before/after. Initial target p95 <100 ms and median no more than 2× baseline for ordinary list queries; separately report benchmark-filter/sort timings and SQL query plans. Investigate target misses before accepting. Run checks once per meaningful change; avoid redundant broad reruns after clean gates.

Documentation remaining for implementation: README setup with Python dependency manifest and one-command fresh builds; extended additive API; dataset refresh/security/deployment constraints; cron example and external-writer integration limits; all configuration; StatCan attribution and third-party image notice. ARCHITECTURE.md will carry topology/data-flow/schema/key lifecycle; MATCHING.md will carry confidence/seed/golden-set maintenance. Wrong-match feedback storage and legacy parser corrections are explicit follow-ups.

## 4. Working log

- 2026-11-06: Completed Phases 1–2; preserved original guideline, added persistent working agreement, and documented design. Verified source table/cube, conditional 304, real DB shape/data limitations, reference processor/data, installed schedule, offline selftests/typecheck/build and HTTP/SQL baseline. Downloads and profiling scratch files stayed in temporary storage. Existing flyer source DB was opened read-only. No application implementation, database migration, ingest run, external cron edit, commit or deployment performed.
- 2026-11-06: User authorized implementation. Completed Steps 2–8; final evidence follows. No commits, external cron changes or deployments were made.


## 5. Implementation results (2026-11-06)

Implemented shared units/config/DB/HTTP helpers, staged StatCan fetch/validation/normalization/publication with forward migrations, conservative matching and curated seeds, archived expired/removed decisions, source-aware read-only attachments, additive items/detail APIs, durable protected jobs, comparison filters/sort/badges/history/Data panel, preference/cache updates, pagination past 200, mobile focus containment, documentation and offline tests.

### Phase evidence

- Shared-code gate: before/after derived output compared for **all 12,896 stored items**, identical both immediately after extraction and after final changes. Existing 22/22 ingest selftests still pass. No live flyer ingest, source migration or reclassification was run.
- Source gate: built `statscan.db` from the verified archive: **142,740 observations**, 110 products, 13 geographies, full history through 2026-09. Offline tests prove idempotence, revised historical upserts, retained run history, threshold failures, missing/quality flags, ZIP rejection, integrity and rollback. Real network refresh and a second replay both reported already up to date.
- Matcher gate: **314/12,896 retained items matched (2.43%)**, 141 retained comparisons; **161/7,297 current items matched (2.21%)**, 73 current comparable (all confidence bands). There are 640 current food items passing strict quantity eligibility; 73 match (11.41%). These denominators are distinct and recorded in build provenance.
- Golden set: **60 hand-labelled cases**, 25 positive predictions, **100% precision**, **41.67% fixture coverage**. Golden evaluation now runs as a publication gate when the fixture is present and is recorded in build metadata; this is not a population accuracy claim. Original ambiguity defects prompted additional slash-size, prepared-pasta and percentage-token regression cases.
- API gate: eight offline TypeScript integration tests verify parsing/clamping (including finite offset bound), additive data, filters/facets before pagination, self-omitting category counts, explicit national fallback, preferences/reset, cache generation checks, missing optional sources, read-only connections, atomic replacement and suppression after source changes.
- Job gate: Python tests include real detached workers sharing one job under a held publication lock, simulated crash recovery, lock release and failures preserving published data. A real local POST to refresh StatCan completed with **Already up to date in 0.97 seconds**. Body/origin/authorization/rate checks have offline coverage. A failed source refresh never alters the published source DB; post-publication matching failures report source and matcher outcomes separately.
- UI gate: **five Playwright tests pass**, including browse/filter/detail/back at 390 and 1280 px, restored 96-item count, loading 240 items within the API cap, mobile Tab/Shift+Tab containment, background matching, external-update cache invalidation, and rejected origin/input cases. Mobile/desktop screenshots were produced and mobile layout visually inspected. No external data or network is used by tests.
- Quality gate: **41 pytest cases, 8 TypeScript tests, 5 browser tests**, 22 legacy selftests; Ruff lint/format, ESLint, Prettier, TypeScript and production build pass. Chromium and development tools were installed once; checks themselves run offline. Fixture builders use isolated temporary DBs.

### Performance and query plans

Same local development server/data and 20 warm sequential curl requests, discarding one warm-up. Values include HTTP and serialization, not just SQLite:

| Query | Baseline median / p95 | Final median / p95 |
| --- | --- | --- |
| default, limit 48 | 27.46 / 29.91 ms | **52.58 / 54.47 ms** |
| produce, limit 48 | 16.69 / 17.90 ms | **46.53 / 47.86 ms** |
| unit sort, mass, limit 48 | 27.55 / 29.49 ms | **49.64 / 50.36 ms** |
| benchmark sort, limit 48 | not available | **47.28 / 48.44 ms** |
| below-benchmark filter, limit 48 | not available | **47.78 / 49.93 ms** |

Initial implementation repeated the benchmark join for counts/facets and measured 129–155 ms median on broad list/comparison queries. Profiling identified repeated indexed snapshot lookups. The final query materializes the validated current-items join once within a single read transaction, then derives pagination/counts/facets from that shared relation. EXPLAIN confirms `MATERIALIZE cur` and `SEARCH b USING INDEX comparisons_item_scope (flyer_item_id=? AND scope_code=?) LEFT-JOIN`; no per-tile query or full benchmark scan is used.

All queries meet the <100 ms p95 target. Default and unit sorts also meet the 2× median target. Produce is 2.79× its smaller original baseline: the new comparison facet and freshness checks add fixed work even to an otherwise cheap category view. This was investigated and accepted against the absolute responsiveness target; further narrow-query optimization is a follow-up, not an unreported performance pass.

### Final design adjustments and limits

1. Automatic scoring uses exact required identity-token containment with hard qualifier/category/unit gates, 0.90 exact / 0.85 tentative evidence bands and a 0.10 winner margin. This replaces the proposed weighted score with a smaller precision-first rule set supported by fixtures. Low bands, ambiguous quantities, member/limit terms, stale/cautionary values and source mismatches never silently enter default savings views.
2. The small product vocabulary is preloaded for deterministic category/unit candidate generation; FTS remains available for search. `latest_prices`/national fallback are indexed views rather than materialized tables. Raw archives are stored by SHA-256 as ZIPs containing both CSVs, avoiding a redundant extracted copy. Fetch Last-Modified is retained when available; replay without headers honestly leaves release date unknown.
3. Source files are read-only to Node, with source generation plus per-row source IDs/content/date/unit/category/storage/confidence checks. Separate files cannot publish in one multi-file transaction; pending comparisons are suppressed. File replacement reconnects attachments without restarting Node.
4. Publication locks are next to their generated DB files so different state directories cannot race writers. Enqueue locks/status remain in the shared state directory. POSIX worker locks release on process death; orphan jobs are detected by PID state rather than an arbitrary stale-lock timeout. A hung live worker still requires operator intervention; there is no automatic kill policy for a long-running matcher. Completed jobs/logs expire after seven days.
5. Failure audits stay in the state directory/job logs rather than modifying the last-good source DB. Successful runs and source revisions live in source provenance; failure audit summaries are not copied into later source generations. The UI reports actionable bounded failure messages; detailed errors remain server-side.
6. Local refresh requires a launcher that actually binds loopback. Next.js rewrites its internal request URL, so same-origin validation uses the request Host with strict loopback validation; it permits Next's own loopback forwarding value and rejects nonloopback forwarding/Forwarded headers. Remote use requires explicit token mode. Rate limiting is process-local; durable single-flight/publication locks are cross-process. Do not tunnel local mode.
7. Turbopack attempted to trace the Python virtual-environment symlink when worker paths were built as compile-time project asset paths. The worker interpreter now resolves at runtime, defaults to the relative `.venv/bin/python` under the server working directory, and can be explicitly configured. Python/state files remain runtime deployment resources. Production build now passes.
8. Strict quantities intentionally reduce coverage, especially bilingual offers, broad alternatives and ranges. The legacy parser's decimal-comma/range defects remain visible as legacy calculations but are excluded from benchmarks. Image-only terms are unavailable. Wrong-match reporting remains curated seed editing; an in-app write-back review mechanism is deferred as allowed by the guideline.
9. Existing source ingest and external daily cron were not modified at runtime. The local ingest code now optionally invokes matching when StatCan is present, without changing flyer success semantics. The other checkout still needs explicit integration to use this hook.
10. Formatting was standardized across application/TS files so the added format gate runs cleanly. No secret/environment values, generated databases, raw archives, worker logs or browser artifacts are tracked. No automatic commit or deployment was made.

## 6. Benchmark units and personal lookup (authorized follow-up)

Display normalized prices in the matched series' published basis (including fixed package sizes and dozen), with kg/L defaults for unlinked mass/volume items. Preserve stated flyer prices and existing canonical API fields. Add a read-only per-item lookup endpoint listing source products and same-month provincial/national observations; allow explicit quantity input when stored sizes are missing/unsafe. Distinguish exact/approximate identity from confirmation. Store personal confirmations/overrides in browser storage keyed to item evidence and StatCan generation; never write source DBs or silently treat user confirmation as an exact match. Reuse saved valid comparisons on tiles without per-tile requests. Verify conversions, missing/dimension-incompatible quantities, the chicken-breast mapping, persistence and source freshness.

Follow-up implementation: native series display is additive over canonical API prices; automatic mappings now retain quantity-free identities while refusing numeric comparisons without quantity evidence. Personal exact/approximate confirmations, rejections and manual quantity conversions use browser-local storage, validated against item evidence, source freshness and scope. Shared filters/sort retain pipeline semantics, explicitly labelled in the UI. A read-only per-item product lookup uses existing source provenance and same-month fallback. Browser tests use `.next-e2e` so an existing user's dev server is preserved.

Follow-up verification: 42 Python tests, 10 TypeScript tests, and 6 Playwright tests pass; lint, types, format and production build pass. Matcher 1.1.0 was rebuilt locally: 685 current items have identity mappings (including missing-quantity suggestions), while 73 remain numerically comparable; the larger mapping count does not inflate savings coverage. Golden-set positive precision remains 100%. Native-unit and persisted-confirmation browser tests cover quantity conversion, reference geography, tile restoration, and choosing no benchmark. Existing development service was preserved by isolating browser-test output.

## 7. Reference-first UX revision (authorized)

Replace the duplicate automatic/confirmation sections with one reference comparison: flyer price, historical StatCan average, province/period and a twelve-month trend. Provide explicit reference province independently of store/postal filtering, searchable series selection, and progressive disclosure for quantity corrections, mapping evidence, labels and dataset administration. Preserve personal choices, source attribution, missing-data handling and original flyer facts. Verify geography affects both reference values and history, keyboard search, persisted selections, mobile layout and existing browse flows.

UX revision delivered: one reference-first item panel, explicit province selection independent of store filtering, searchable series with keyboard selection, historical reference trend plus this flyer’s price line, date/geography/fallback context, and collapsible evidence/quantity/source/other-store information. Personal reference selection saves directly; the primary flow no longer asks users to confirm mappings. Cards, filter labels and Data administration were simplified. Province and history are additive API fields; existing contracts, URL preferences and back-navigation remain supported. Validation: 11 TypeScript tests, six mobile/desktop Playwright flows, lint/types/format/build; mobile reference screenshot inspected. Source pipelines and flyer data were not changed by this UX revision.

## 8. Interactive annual trends and weight conversion verification (authorized)

Show a complete January–December chart with selectable historical years; load the selected series/geography’s available history, pad missing/unpublished months without interpolation, and expose monthly prices by hover, touch and keyboard. Keep the flyer price a separate horizontal reference. Add kg/lb display controls that apply together to comparison values, differences and chart labels. Verify $4.98/lb → $10.98/kg and inverse/round-trip conversions in TypeScript and the existing Python ingest. Inspection found that existing `calc_unit` computes $10.979/kg for this input; $2.20462 is the conversion factor for $1/lb, not the price for $4.98/lb. No stored per-lb $4.98 row was found, so do not claim a reproduced data-specific cause. Preserve source DBs and legacy ingest precision, make the calculation explicit, and add regression coverage.


Interactive trend delivered: full available history is queried by product/geography using the existing indexed source lookup, with a January–December year selector, twelve month controls, pointer/touch crosshair inspection and arrow/Home/End keyboard readouts. Missing and unreleased months remain explicit gaps; the reference-price card keeps its own latest applicable period when viewing an older chart year. Hover coordinates use SVG screen transforms so desktop letterboxing and mobile scaling do not select the wrong month. Chart axes scale to actual values rather than forcing a $10/kg minimum range.

Weight conversion: added shared web helpers using exact 0.45359237 kg/lb and full-price conversion, plus per-kg/per-lb controls that update cards, dollar differences, chart axes, readouts and tables together. Inline calculations show the actual flyer value in both units; difference labels explicitly say “Difference”. A browser regression with a $4.98/lb flyer proves $10.98/kg and the inverse. Existing Python parsing also yields $10.979/kg (legacy sub-ppm factor), so source data was not rewritten and the reported $2.20/kg cause was not reproduced. It is recorded as unverified rather than attributed to a guessed bug.

Verification: 47 Python tests, 13 TypeScript tests and 9 browser flows pass; dedicated annual-chart flows exercise hover, genuine touch, keyboard, year choice, missing May data, source-unit switching and responsive geometry at 390/1280 px. Fixtures include synthetic prior-year observations and a missing month; automated tests remain offline. Production build, typecheck, lint, formatting and diff checks pass. Mobile chart inspected visually; current flyer/StatCan source DBs remain unchanged.

### Reported Green Fresh $2.20/kg follow-up

Read-only inspection of the configured flyer DB found no Green Fresh $4.98 row with a stored $2.20/kg calculation. The browser quantity path does reproduce that exact result: entering 4.98 as the quantity in lb calculates $4.98 for 4.98 lb, or $2.20/kg. This is a reproduced input scenario, not a verified claim about the user's inaccessible browser storage.

Added explicit package-versus-per-unit pricing in the price-basis editor. Per-unit pricing fixes the denominator at one selected unit, so the existing $4.98 flyer price with lb produces $10.98/kg. The comparison card exposes the entered dollars and quantity; existing saved quantities remain editable and are not silently reinterpreted. Saving a corrected per-unit basis reuses the existing personal-preference contract. Source DBs and ingestion were not changed. README explains how to correct an existing saved basis.

Verification: all nine browser flows pass, including reproducing $2.20/kg with a saved 4.98 lb quantity, correcting it through per-unit pricing, reloading, and switching kg/lb. Existing package-quantity coverage also passes. Typecheck, ESLint, changed-file Prettier and diff checks pass. One initial browser run exposed a missing exact accessible name on the pricing selector; this was corrected before the passing run.

### Price-details wording revision

Renamed the editor to “Edit flyer price details”. Replaced the pricing dropdown with two visible radio choices answering “How is $X listed in the flyer?”: “Per lb, kg, or another unit” and “For the whole package”, each with a price-specific example. Unit names now expand abbreviations, package inputs say “Package weight or count”, and per-unit pricing only asks “Priced per”. Added a conversion preview and “Save price details” action with device-local scope. Switching to package pricing clears the one-unit denominator so the user supplies the actual package amount; invalid/missing comparison input disables saving. Existing stored preferences and calculation contracts are preserved.

Validation: all nine browser flows, TypeScript, ESLint, changed-file Prettier and diff checks pass. Browser flows retain package and per-pound save/reload coverage; inspected the new editor screenshot at 390 px. Updated README instructions to match the revised labels.

## 9. Flat UI and chart-library revision (authorized)

Review all browse/detail/filter/reference/data components and replace the Apple-inspired surface treatment with Tailwind CSS: neutral canvas, white bordered cards, modest corners, clear typography, teal actions, and restrained amber/blue status colors. Simplify store filters into scannable rows, keep category navigation and mobile focus containment, and preserve source-versus-calculated labels. Replace custom chart geometry with Recharts while retaining a complete calendar year, missing-data gaps, geography/year/unit controls, pointer/touch/month-button/keyboard inspection, and accessible monthly tables. Keep storage and all API/pipeline semantics unchanged. Verify existing end-to-end flows against the real chart-library DOM, responsive screenshots, types, formatting and production compilation. This work remains in the local repository.

Delivered Tailwind CSS 4.3.5 via its PostCSS plugin and Recharts 3.10.1. Replaced the 1,800+ line legacy stylesheet with a shared Tailwind theme/component layer for navigation, browse/detail cards, filters, forms, status badges, source administration, loading/empty/error states and reference panels. Removed translucent navigation, blur, gradients, floating shadows, pill-shaped controls and the platform-first font stack. Store filters are bounded, scannable rows; native checkboxes replace switch styling. Comparison badges use teal/blue/amber with text indicating below/near/above average; inferred evidence keeps dashed borders. Empty product names now receive an honest display fallback on cards, detail headings, image labels and metadata without altering source data.

Both chart views now share `ReferenceTrend` built with Recharts. Library-managed responsive layout, axes, tooltips, lines and reference markers replace hand-built SVG coordinates. Pointer/touch inspection uses the chart’s selected month label; all twelve ticks remain selectable even when fewer axis labels are printed. Linear segments preserve missing-month gaps. The app retains its own keyboard/month controls, persistent live readout, year selector, unit controls and values table; chart animation is disabled. Browser geometry checks now use the actual plotted area instead of obsolete SVG constants.

Validation: 13 TypeScript/data tests and all nine browser flows pass; TypeScript, ESLint, formatting, diff checks and isolated production build pass. Reviewed fixture and real-data browse/detail/chart screenshots at 390 and 1280 px. Final real-data production smoke checks found no horizontal overflow or browser exceptions and verified the unnamed-item fallback. A sandboxed build initially failed because Turbopack’s PostCSS worker needed local IPC; the isolated `.next-build` build passed with the required execution permission. Generated build/test directories are ignored, and temporary preview servers were stopped. No flyer/StatCan/matcher DB writes, ingestion runs, commits or deployments were made for this UI revision.

## 10. Shopping plan and price watches (authorized)

Default the price-details editor to per-unit mode without overwriting existing saved package quantities or changing trusted source calculations. Add a device-local combined shopping-plan page, one-tap list/watch actions on flyer cards and details, multiple named lists with a planned date, generic needs with requested amounts/units, store/category grouping and shopping checkboxes. Preserve source snapshots while checking current published offers through a bounded read-only API. Estimate required package counts (including multipacks), comparable unit costs, source-stated regular-price savings, complete single-store baskets versus split-store totals, and explicit expiry/limit/conditional warnings. Suggestions require user selection and remain text matches rather than guaranteed substitutes.

Watch product/brand/category terms with optional store, target unit price or source-stated percent-off, group and pause/snooze controls. Show grouped in-app matches, upcoming published offers and sale-ending context; refresh on opening/focus with a manual check. Persist versioned, validated browser state, report storage failures, synchronize tabs and allow JSON backup. There is no account, push/email service, continuous monitoring, complete retailer price history or loyalty/coupon feed: do not simulate remote alerts, regular prices, historical lows, promotion eligibility or predictions. Verify conversion/package rounding, missing/conditional prices, expiry/limits, basket completeness, storage safety, API bounds and mobile add→plan→watch workflows.

Shopping-plan implementation: added `/plan`, reusable per-item save/watch actions and navigation counts, an immutable validated browser store, unit-aware quote/watch/basket helpers, a shared unit picker and watch editor, and a read-only bounded `/api/planner` lookup. Price snapshots retain the original offer facts; changed or removed source rows are excluded from current estimates until reviewed. Source size/count evidence is parsed directly so rounding in legacy canonical unit prices cannot accidentally require an extra pack (including 12-count eggs). Alternatives preserve the originally requested quantity. Multi-buy groups are supported when explicit; unknown conditional pricing remains unpriced, and duplicate selections are checked against combined source-item limits. All totals, savings and normalized prices are labelled as estimates/calculations.

The list and watch tools support named lists, dates, generic needs, check-off, store/category grouping, per-store subtotals, complete quoted baskets, threshold/store/group watches, published upcoming offers, pause/snooze/resume, and backup import/export without overwriting existing lists. Imports re-key IDs and validate limits; corrupt saved data is preserved and failed saves are reported. Browser tabs synchronize, and price checks occur on open/focus, every five minutes while open, and manually. Expandable add/watch/store-comparison sections keep existing items and matches visible on phones. Existing per-package personal choices are preserved while new price editors select per-unit mode; source rates and common per-100 g/mL bases are supported, and draft conversion previews are explicit. Future flyers now receive a start-date message rather than an expired-price message.

Deliberate boundaries: there is no account, cross-device storage, push/email delivery, complete retail purchase/price history, unpublished-flyer prediction, automatic coupon stacking, or assumed eligibility for complex promotions. Suggestions are bounded keyword matches among loaded flyers, not guaranteed substitutions, inventory or globally optimal trips. No StatCan value is treated as a retailer regular price or cart discount. The lookup is capped at 20 KB, 40 search rules, 100 IDs and 500 candidates per rule; searches flag truncation. All feature-source DB connections remain read-only.

Final validation: 19 TypeScript/data tests and all 13 browser flows pass; the two phone/desktop planner flows also pass stronger assertions that actual positive watch matches appear after loading. Tests cover package/rate conversion, multipacks and counts, limits, incomplete baskets, damaged-state preservation, import, source-price changes and invalid/oversized API requests. Typecheck, ESLint, formatting, diff checks and the isolated production build pass. Reviewed final phone/desktop layouts and exercised a real source flyer through add→plan→watch in production at 390/1280 px: both displayed a real positive watch match, with no browser exceptions or horizontal overflow. Preview/test servers were stopped after checks. No source DB migrations/writes, external notifications, commits or deployments were performed; test DB changes remain isolated fixtures.

## 11. Simple cart revision (authorized)

Replace the shopping-plan dashboard with one cart: thumbnail, item/store, flyer price, quantity, sale end date and directly comparable StatCan price/dollar/percent differences. Remove watches, generic-need forms, list/date administration and trip optimization from the user flow. Use an accessible icon toggle on cards/details to add or remove the same item, with pressed state and synchronized cart count. Read fresh item/benchmark evidence in a bounded batch endpoint, apply valid browser reference choices, label comparisons as differences from an average rather than guaranteed retail savings, and handle missing/expired items gracefully. Reuse existing storage without deleting old lists/watches: show a deduplicated cart of unchecked saved offers across lists and preserve legacy quantities where reliably convertible. Keep a simple quantity control and saved-price fallback; verify toggling in both directions, persistence, benchmark freshness, personal choices, legacy data and phone/desktop layout.

Delivered one cart at the existing `/plan` URL with thumbnails, store/product links, original flyer prices, simple quantity controls, sale dates and an estimated total. Each available reference shows same-unit flyer/StatCan prices, dollar/percent differences, period/geography and applicable personal/approximate/stale/condition labels. Removed watch/list administration, generic search, trip optimization and backup forms from the UI, deleted unused watch/unit-editor components and replaced their styling. Accessible 44 px cart icons toggle add/remove membership on cards and details, with check/pressed state and a synchronized count. Removal offers undo; undo restores record order and quantity edits preserve row position. Item links retain region/location and return to the cart.

Existing storage stays backward compatible: unchecked saved flyer entries are deduplicated across lists, compatible legacy quantities are converted, and hidden legacy watch/completed/generic records are preserved. The new bounded read-only cart batch uses the same source-evidence checks as item pages; personal references additionally require the current item key, source generation and scope. Expired/missing/conditional quantities are handled explicitly, and source failures retain last available prices while suppressing unverified benchmarks. StatCan differences are not labelled as retailer regular-price savings.

Validation: 23 TypeScript/data tests and all 14 browser flows pass, including icon toggling from both cards/details, thumbnails, editable/persisted quantities, undo, back-navigation, current personal references, invalid requests, changed-source suppression and source outages. Typecheck, ESLint, formatting, diff checks and isolated production build pass. Inspected actual flyer thumbnails and benchmark comparisons in the production cart at 390/1280 px; both had no horizontal overflow or browser exceptions. All source DBs remained read-only; test writes used isolated fixtures. No live ingestion, commit or deployment was performed.

## 12. Per-unit default calculation fix (authorized)

Investigation reproduced a state mismatch in `BenchmarkLookup`: the editor defaults to rate mode and previews a denominator of one, but the main comparison still branches on the empty quantity state and falls back only to stored canonical prices. Missing/unsafe stored quantities therefore remain unavailable even though the UI shows per-unit pricing. Unify the effective quantity/unit used by the main price, chart, difference, conversion evidence and saved choice. Default missing per-unit quantities to one selected unit, infer stated source rate units when possible, preserve reliable stored package calculations until explicitly overridden, keep empty package input unavailable, and repair previously saved empty-quantity/no-price references. Add browser regressions for missing derived metadata and restored choices, plus unit coverage for the resolver.

Fixed the mismatched state by introducing a shared effective-price resolver. A missing per-unit denominator now resolves to one selected unit; the price card, differences, chart, conversion explanation and persisted choice all use that result. Explicit `/lb` and supported source rate labels initialize the unit picker even without legacy derived fields. Existing reliable package calculations remain intact, empty package input stays incomplete, and known incompatible dimensions stay blocked with a useful explanation. Default assumptions are labelled, including in saved cart references. Empty-quantity/no-price personal references are repaired after fresh lookup, item changes reset local state, and lookup refetches when item evidence changes.

Verification: 24 TypeScript/data tests and 15 browser flows pass. The new browser regression reproduces a $4.98/lb item with null derived metadata, verifies $10.98/kg without touching the already-selected rate option, repairs a saved empty denominator, reloads, converts back to $4.98/lb, and confirms the corrected cart reference. Existing package, source freshness, chart and cart flows pass. Typecheck, ESLint, formatting, diff checks and isolated production build pass. Source DBs were not changed; fixture writes stayed isolated. No live ingestion, commit or deployment was performed.

## 13. Pound default (authorized)

Use lb rather than kg as the fallback for new per-unit weight pricing and mass-unit resets. Keep explicit flyer rate units, saved unit choices and reliable stored package calculations intact; volume/count references keep L/each defaults. Clearing/resetting a reference uses the same default policy. Update existing unit assertions and exercise the existing pricing/browser flows.

Updated the new-unit initializer, mass-dimension fallback, and cleared-reference default to lb; resetting a suggestion reuses explicit flyer-rate inference. Saved choices and explicit kg/g/volume/count rates retain precedence. Validation: 24 data tests and four targeted browser flows pass, including the rendered pound default, saved package preferences, $4.98/lb conversion, and cart reference propagation. Typecheck, ESLint, formatting and diff checks pass. No source DB or saved-user-data migration was performed.

## 14. Everyday shopping review and fixes (authorized 2026-11-07)

The user authorized the six-phase review plan after a read-only checkpoint. Review baseline: 24 TypeScript tests, 47 Python tests and typecheck pass. Live checks at 390/1280 px reproduced a stored-price/editor-preview mismatch, package quantity 1 restoring as rate pricing, and optional dataset-status network failure blocking browsing. The default food view includes cookware and monitors; unnamed offers lead the name sort. First mobile tile began at 554.5 px. These are measured review findings, not future acceptance claims.

Implement in order: (1) unify editor/main/saved price basis and preserve explicit pricing mode, tolerate optional status failure and retain offer-link context; (2) conservative version-controlled browse exclusions for obvious non-food names, named offers first and order-independent word search; (3) compact browse introduction, searchable stores and expandable comparison settings with plain labels; (4) clearer item/cart actions, concise comparison context, expandable chart/conversion details and honest assumptions; (5) store-grouped cart, subtotals, explicit quantity bases and partial/unverified-total wording; (6) shared loading helpers, incremental pagination, focused offline regressions, mobile/desktop/keyboard checks and quality gates.

Preserve all existing API fields/parameters, source calculations, URL state, browser storage, saved selections and back-navigation. Browse exclusions are additive read-only presentation rules, not source reclassification; uncertain food remains available. No source DB writes, live ingest, external schedule changes, commits or deployments. Existing kg/lb controls and pound input defaults remain. Historical validation above stays unchanged; new measured results and any deviations will be appended below.

### Delivery and verification

- Phase 1: the editor uses the same resolved price as the main card/chart; reliable source calculations have an explicit “Use the flyer’s size or rate” option. New personal choices add `pricingMode`, preserving package quantity 1 across reload. Optional dataset administration no longer gates item loading. Other-offer links retain postal/province context. Initial regression gates passed 27 data tests and typecheck.
- Phases 2–3: narrow wording exclusions are stored in `data/curated/browse-exclusions.json` and applied to food browsing/facets in SQL, without editing stored categories or prices. `food=0` keeps these offers accessible. Name sorting prioritizes named/priced records without removing incomplete offers. Multiword search is order-independent across name/brand; stores are searchable. Compact browse headings, collapsed average-region settings/comparison options and plain comparison chips preserve the existing URL and preference keys. On the same 390 px real-data view the first tile now begins at **313 px**, versus the measured **554.5 px** review baseline.
- Phase 4: item details have a labelled Add to cart action and visible add/remove feedback. Product relationship/confidence, region/month, units and attribution remain visible; history and conversion evidence are expandable. Assumed pricing is explicitly labelled as an estimate and retained across saved-choice restoration. Cross-store matching now rejects conflicting percentages and decisive organic/lactose-free/preparation/cut qualifiers; unsafe quantities do not produce percentage comparisons. No StatCan matcher rules or source quantity parsing were changed.
- Phase 5: cart rows are grouped by store, with subtotals, partial-total inclusion counts and human-readable sale dates. Quantities show packages/offers or the explicitly stated rate unit. Display conversion keeps existing stored offer counts intact (e.g. 2.5 offers priced per 100 g display as 250 g). Unverified or inactive prices are excluded; source failure keeps saved facts while making the estimate unavailable. Removal/undo, cross-tab persistence, region context and personal references remain supported.
- Phase 6: browse loading is isolated in `useFlyerResults`/`loadItems`; additional pages are appended within the existing API cap and a generation change triggers a consistent reload. Optional-status network failure has browser coverage. The memory result cache is bounded along with session storage. Curated exclusions are evaluated once in the materialized current-items relation instead of repeatedly for each facet; the internal flag is excluded from public results.

Final gates: **29 TypeScript/data tests, 47 Python tests and all 21 Playwright flows pass**. Typecheck, ESLint, Prettier, diff checks and isolated `.next-build` production build pass. Browser regressions cover stored/main/preview agreement, explicit one-unit package restoration, independent optional-status failure, incremental pagination, preserved link context, compact mobile layout/store search/focus return, partial/unverified totals and rate-unit cart quantities, alongside all previous chart/cart/source-freshness/back-navigation flows. One initial new test had an ambiguous status selector, corrected before the passing suite. Visual review found and fixed a labelled-button width conflict; a size regression now protects it. Final production inspection at 390/1280 px used real flyer images, a temporary browser profile and read-only source access, with no horizontal overflow or browser exceptions. The final labelled button is 144.28 × 44 px on mobile. Owned preview servers were stopped; the existing development service was preserved.

Performance: production build on loopback, real data, Playwright HTTP client, one warm-up discarded and 20 sequential requests per query (median, nearest-rank p95; includes HTTP/body reading). These measurements are not directly comparable with the historical development-server/curl baseline. Within this revision, before moving the repeated exclusion checks into the materialized relation, default list measured **98.12 / 101.98 ms**; afterward:

| Query | Median / p95 |
| --- | --- |
| default, limit 48 | **62.43 / 64.68 ms** |
| produce, limit 48 | **55.89 / 57.14 ms** |
| unit sort, mass, limit 48 | **58.80 / 61.29 ms** |
| benchmark sort, limit 48 | **57.77 / 59.99 ms** |

Compatibility limits: legacy choices never stored package-versus-rate mode, so an old quantity of exactly 1 cannot be disambiguated retroactively; retain its previous interpretation until the user edits/saves it. New choices preserve mode explicitly. Food wording exclusions are intentionally narrow, not a claim of complete category accuracy; unclassified offers remain included. Search does not invent translations or synonyms. Source DBs, legacy unit calculations, external ingestion jobs/schedules and shared curated benchmark mappings remain unchanged. All automated writes used isolated fixtures; no commit or deployment was made.


## 15. Live flyer-ingest progress (authorized 2026-11-08)

The user clarified that re-fetch must rerun the existing ingest and display fetching live. Investigation confirms the button reaches the existing subprocess, but `subprocess.run` exposes no progress between start and exit. The child can also run matching automatically and then the worker repeats it; the worker currently makes successful flyer ingestion depend on matching even when StatCan is absent. Local flyer opt-in and server locations are now configured by the user.

Plan: add an opt-in structured progress stream to the existing ingest CLI, preserving ordinary invocation/output and stored calculations. Consume it in the detached worker with the existing timeout and process locking; publish bounded per-store activity/counters through the existing job/status APIs and polling UI. Disable the child's automatic matching only for worker-owned runs, then match once if StatCan is available; distinguish partial fetches and matching failures. Verify actual CLI delegation and live events with offline fixtures, process timeout/failure tests and browser flows; verify the configured local refresh after offline gates. Preserve authorization, source ownership, URL/preferences and external schedules.


Delivery: the current checkout had retained the header-control files without mounting them. The browse heading now mounts the control and shares one status poller with Data. The existing CLI has an opt-in `--progress-json` stream; ordinary output, invocation and derived-price calculations remain unchanged. Progress events are emitted after source commits, allowlisted by the worker, and published atomically as current counters plus the last 30 activity messages. The job API exposes these fields without PIDs, raw logs, operational paths or raw failure exceptions. The UI updates every two seconds, shows the current store and fetched/saved/error counts, and provides an automatically updating activity panel. Full output remains in the existing job log. Worker-owned ingestion suppresses the child's automatic matcher and runs matching once afterward if StatCan exists; partial fetches and successful flyer writes followed by matching failure have distinct messages. Child timeout/cleanup and existing writer/single-flight locks remain in place.

Offline verification: **53 Python tests, 30 TypeScript/data tests, 23 browser flows and 22 legacy ingest selftests pass**. New tests run the actual flyer CLI with an HTTP fixture shim, prove progress is observed before the next flyer request, check committed counters, compare normal/progress-mode source values, exercise partial fetches, one matching attempt, matching failure and timeout cleanup. Browser tests read real fixture job/status API responses while progressing per-store counters at 390/1280 px, then verify result reload on completion. API checks confirm bounded activity and omission of worker internals. Typecheck, ESLint, Ruff lint/format, Prettier, diff checks and isolated production build pass.

Real end-to-end verification: launched the isolated production build with the protected loopback launcher and clicked the header button using the user's configured location. Job `fa52ad16-df3e-4f29-a8c0-d38489a5cc48` ran from 2026-11-08 09:04:35 to 09:05:27 America/Toronto (about 51 seconds). Existing ingest run **7** fetched **36 flyers**, processed/saved **7,195 items**, removed **0**, and recorded **0 errors**. Counts are upsert work, not a claim that every item was newly added. Live source stages and increasing counts were observed in the browser and `/api/jobs/:id`; activity remained capped at 30 entries. The existing matcher rebuilt successfully afterward (one build; its own stage message may repeat the parent's stage announcement). The browser returned to an enabled refresh button with the new update time, without browser exceptions. Actual flyer/derived data were updated by their respective existing writers; StatCan source data was not refreshed. Phone/desktop live and completion screenshots were inspected. The owned preview server was stopped; the pre-existing development service, environment configuration and external jobs/schedules were preserved. No commit or deployment was made.

## 16. Simplicity and refresh UI review (authorized 2026-11-08)

Current UI review: refresh activity automatically expands within the browse heading; setup instructions and token fields compete with shopping. Historical flyer jobs can obscure the reason controls are disabled by another running job. Polling errors persist after recovery. The tablet navigation declares three columns for four controls; mobile already has a later corrective override, now consolidated. Reset/Clear all label the same action differently.

Plan/checkpoint for this presentation revision: retain the established teal/neutral visual language, correct navigation grids and shared touch targets, standardize Reset filters, and keep refresh feedback compact with optional activity details and credentials shown only when needed. Preserve live counters, explicit failure/partial-result messages, authenticated background refresh, URL/preferences, cart and item navigation. Separate status-check failures from start failures so recovery clears only the relevant error. Validate offline browser scenarios at phone/desktop widths plus typecheck, existing data tests and build. No benchmark feature/schema changes, source writes, live ingest, external job changes or publication are needed.

Delivered: heading metadata stays with its title; refresh has one consistent 44 px action and compact status/counters, with activity collapsed by default and user-controlled while polling. Credentials are requested on demand, remain editable after rejection, and are never persisted. Another running dataset now takes precedence over historical flyer success messages. Status errors clear after a successful check without silently clearing failed start requests. Setup details remain in Data, whose source timestamps now use the same local date/time format as the heading. Filter reset actions consistently read “Reset filters”; navigation columns now account for all tablet controls, and shared buttons/filter controls have 44 px touch targets. All existing source/refresh contracts and shopping state are preserved.

Verification: 30 TypeScript/data tests and all 29 browser flows passed; after final token-entry and copy corrections, all 9 affected refresh/navigation flows passed again. Typecheck, changed-file Prettier and diff checks pass. Reviewed fixture screenshots at 390 and 768 px; automated checks at 320/390/768/1280 px confirm a single navigation row and no horizontal overflow. Browser coverage retains live counters/activity, single request, completion reload, cart and back-navigation, and adds token editing/non-persistence, status recovery and another-dataset waiting feedback. Production build passed using a fresh isolated `.next-build/ui-review` cache. Initial sandbox runs could not bind local ports; the standard tsx runner was replaced by equivalent `node --import tsx --test`, browser runs used approved local execution, and Turbopack needed a fresh cache after its cached port failure. Fixture screenshots use placeholder product images; no live flyer refresh or source DB modification was performed. No deployment, commit or external schedule change.

## 17. Browse and settings UX (2026-11-09)

Investigation/checkpoint: the existing browse screen mixes shopping and administration, places reference-region settings before categories, and compresses navigation on phones. This is a presentation/navigation refactor authorized by the user's request; no new benchmark pipeline phase is being implemented. Preserve URL parameters, browser preferences, pagination, detail/back navigation, refresh authentication and background workers.

Design: use Apple's layout hierarchy and Wealthsimple's readable, restrained web design as references (https://developer.apple.com/design/human-interface-guidelines/layout and https://www.wealthsimple.com/en-ca/learn/web-experience-refresh). Keep search, categories, filters, results and cart prominent. Put flyer refresh and existing data administration on /settings, with an explicit return URL to the filtered browse view. Keep reference selection and freshness accessible on browse. Give phone search a dedicated row, use warm neutral surfaces, generous heading spacing and consistent rounded controls. Retain source attribution on browse. Verification pending: typecheck, existing data tests, updated navigation/refresh browser tests and production build.

Delivered: Settings is linked from the browse header; it owns flyer refresh, live activity, transient token entry and the existing Data panel. Return navigation retains the browse query. Browse retains read-only update polling so in-flight background jobs still refresh results. Desktop retains its sidebar and phone filters retain their focus-managed sheet. Warm neutral surfaces, rounded product cards, larger desktop headings, 44 px filter pills and a two-row phone header improve spacing. Mobile heading spacing was tightened after the existing density check detected the first product below 400 px; the check now passes unchanged. Existing source contracts, ingestion, schedules and storage semantics were not changed.

Verification: all 30 TypeScript/data tests and all 29 browser flows passed; typecheck, changed-file Prettier and git diff checks passed. Production build passed with an isolated `.next-build/settings-ui-verified` output. Browser checks cover 320/390/768/1280 px navigation with no overflow, absent refresh controls on browse, settings tokens/errors, live refresh counters, return filters, cart, pagination and item/back navigation. Reviewed desktop and phone fixture screenshots (placeholder product imagery). The matching test now waits for the newly submitted job ID, avoiding a false success from the previous job's message. Sandbox port restrictions required approved local execution for browser tests and build workers. Build-generated temporary tsconfig includes were removed. No live ingest, deployment, database schema change or external job modification was performed.

## 18. Backend storage investigation and consistent navigation (2026-11-09)

Phases 1–2 checkpoint for weekly history: read README, existing plan/guidelines,
architecture, ingest schema/upserts/removal/pruning, worker refresh, read-only DAL,
query/API paths, cart persistence/cache and navigation. Inspected the configured
flyer DB using SQLite `mode=ro`: version 1, 9 fetch runs, 65 flyers, 12,900 items;
latest run #9 `ok`, 35 flyers, 7,089 writes, zero removals/errors. Existing storage
retains old flyer rows by default but overwrites item revisions and removes absent
items after successful fetches. Numeric item IDs are not durable identities after
rebuilds. Cart snapshots are browser-local and already exclude inactive/unverified
offers from totals, but old-offer feedback needs to be explicit.

Created [DATA_PIPELINE.md](DATA_PIPELINE.md): current storage ownership, transactions,
refresh/provenance/failure behavior, retrieval paths and caches, with a separate
proposed additive history design. Recommend a single indexed source-owned DB with
immutable revisions, per-run/location observations, explicit complete-fetch outcomes,
stable offer identity and optional cart identity metadata. Separate weekly observed
versus valid interval queries; specify timezone/week boundaries, honest migration,
retention/recovery decisions and acceptance targets. This is the reviewable history
checkpoint; schema/migrations and weekly history APIs remain proposed pending next-phase
authorization. No source schema, source data, external ingest job or schedule changed.

The user's navigation and old-cart requests authorize presentation work in this pass:
one root-layout Browse/Cart/Settings navigation, active-page states, live cart count,
query-aware browse return, preserved detail Back, separate browse search/filter row,
and explicit expired/older-flyer, upcoming, absent and unverified cart messages.
Inactive offers no longer show historical benchmark comparisons. Browser snapshots,
existing API contracts and storage keys are preserved. Added focused availability
unit coverage and cross-route/old-cart browser regressions. Initial browser checks
found the first mobile tile at 408.5 px and a 2 px search/filter misalignment; adjusted
spacing and made search 44 px high. Verification results follow below.


Verification: 31 TypeScript/data tests pass; all 29 existing browser flows pass
with the revised navigation, and all 3 new navigation/old-cart flows pass on the
final targeted run. The first new 320 px cross-route test navigated away before
initial hydration saved browse context; it now waits for the loaded product grid,
and both 320/1280 px context checks pass. Navigation layout checks also pass at
390/768 px with no horizontal overflow. Reviewed fixture screenshots at 320 and
1280 px. Typecheck, ESLint, repository formatting and diff checks pass. Production
build passes with isolated `.next-build/navigation-history-verified` output;
build-generated temporary tsconfig includes were removed. Sandbox port restrictions
required approved local execution for Playwright and Turbopack workers. No live
refresh, source DB write, deployment, external schedule change or commit occurred.
Weekly historical capture remains the documented next phase, not delivered storage.


## 19. Product search in the shared navigation (2026-11-09)

User requested embedded navigation search available at any time. Moved the only
product search field and its keyboard shortcut into the persistent root navigation.
Desktop places it between the brand and primary links; narrow screens use a second
row inside the same sticky header. Browse retains 250 ms live search and URL/filter
state. Other pages submit with Enter or Search, opening Browse with saved context;
no navigation occurs while drafting a query away from Browse. Clearing the final
query uses an explicit empty query to avoid restoring the previous session search.
Pending debounce work is canceled on route/context changes. The `/` shortcut ignores
editable controls and modifier shortcuts. Mobile Filters moved beside results and
sorting, with compact controls preserving the browsing density. Verification pending.


Verification: all 34 offline Playwright flows pass, including search submission from
item/cart/settings pages at 390/1280 px, retained province/category filters, live
query changes, clearing search and the global `/` shortcut. Navigation/overflow
checks pass at 320/390/768/1280 px; compact browsing and filter focus return remain
covered. Reviewed final 390/1280 px fixture screenshots. Typecheck, ESLint, formatting,
diff checks and an isolated `.next-build/global-search-verified` production build
pass. Build-generated temporary tsconfig entries were removed. No source database,
API contract, saved cart data, ingestion job or schedule changed.

## Item category overrides and automatic option saving — 2026-11-09

The user authorized shared category correction from the item-specific **Product labels
& source details** section and automatic saving of individual options. Inspection found
category worker/editor files present but disconnected from the tracked item page and
query layer. Connected those components, preserving source SQLite ownership and the
existing protected local/token access. Corrections use an atomic curated seed file,
source evidence identity and optimistic conflict checking. Queries apply corrections
before filtering and label them manual; incompatible automatic benchmarks are suppressed.

Removed Save price details and Save reference preference. Explicit price edits debounce
450 ms; invalid/incomplete quantities keep the previous stored choice. Discrete reference
selection remains immediate after lookup. Success, validation and storage-failure messages
are visible. Category selections save on change; remote token entry submits on blur/Enter.
Source schemas, ingest invocations, schedules and existing navigation remain unchanged.

Validation: 31 TypeScript tests and 56 Python tests passed; type checking, lint and isolated
production build passed. Initial full browser run passed 35/37 and exposed two delayed
reference-save regressions; immediate discrete reference saving corrected both. Targeted
rerun passed all six tests, including both regressions, a new rapid-edit/invalid-quantity/
storage-failure autosave test, and three shared category/access-control tests. Category
coverage includes another browser, filters, cart, reset, stale evidence and token failures.

### Investigated reported category reset for item 30000

Read the running local API and correction seed. Existing Produce corrections belonged
to source items 1052703639 and 1052703787; the reported item 30000 maps to source
item 1052703712 and had no correction. Multiple DAIKON entries exist in the same
flyer. Saved Produce for the explicitly reported daikon item through the protected
API, preserving the other user corrections. A live Chromium check confirmed Produce
on direct visit, after opening this exact item from search results, and after reload.
The persistence failure was not reproduced for this exact listing. Clarified in the
editor that shared corrections apply to the individual flyer listing; identically
named listings are edited separately. No broader product identity propagation was added.

## November 10, 2026 — UI/UX watchlist and location refinement

Scope: user-authorized UI/workflow refinement, not a new StatCan benchmark phase.
Reviewed README, planner/cart storage, source queries, refresh authorization and
worker flow, and installed Next server/client and route-handler guides. Reused the
version-1 planner model and existing read-only planner lookup. The cart had hidden
legacy groups, needs and checked items; these now render as a reusable watchlist.

Implemented group creation/rename/order/move/non-destructive deletion, persistent
completion, inline needs and edits, remove/undo, strict new-flyer matching, baseline
price differences and explicit manual alternatives. Source row IDs alone cannot
replace different product evidence. No schema migration or source DB edits.
StatCan detail pages and legacy cart APIs remain available. Cart-only subtotal and
inline-reference UI tests were replaced with watchlist persistence/matching/failure
coverage; price/reference and legacy API unit coverage remains.

Location saving adds a validated postal parameter to the authorized flyer refresh
route and scopes its environment override to the worker. Existing default calls,
CLI, ownership and external schedules remain unchanged. Different-location jobs
cannot be mistaken for the requested refresh. Consolidated duplicate flyer refresh
buttons into Settings and linked that workflow from Browse. Visual direction:
neutral surfaces, bookmark saves, restrained typography, flat rows and responsive
group navigation, informed by https://www.wealthsimple.com/en-ca.

Verification: 33 offline TypeScript tests, 7 flyer-worker tests, TypeScript checking
and Python lint passed. The full 36-test browser run passed 35 with one obsolete
cart selector; after adapting that test, all 15 watchlist/refresh/navigation checks
passed, covering the failure and final workflow fixes. The other 21 browser checks
passed in the full run. Inspected the mobile screenshot and checked 320–1280 px
navigation without horizontal overflow. Production webpack build passed. Default
Turbopack build hit a sandbox port-binding restriction; no app build error was
reported by webpack. `npm test` hit a tsx IPC sandbox restriction, so the equivalent
`node --import tsx --test tests/web.test.ts` ran successfully.
No live remote flyer refresh was executed. Matching is intentionally narrow and
can miss equivalent products; manual alternatives remain available. This is a
saved-baseline comparison, not a weekly historical database or background alert
service. Groups remain device-local and constrained to existing storage limits.


### Follow-up — simpler watchlist controls and corrected flyer pricing

User requested group selection from Browse, submitted search, corrected local item
facts, calculation breakdowns, removal of the deal-query field, contextual help and
a simpler watchlist. Replaced the combined editor with direct quantity/unit/group/
remove controls, a small name editor, separate replacement offers and a disclosed
price breakdown. Collapsed group creation and shortened mobile setup content.
Added accessible native info disclosures for checking prices, estimates and groups.

Group selection saves without duplicating entries and makes its destination the
selected group. Product search now waits for Enter/Search. Source-row quantity and
term changes take precedence over snapshots while product identity is guarded;
exact-evidence personal quantity choices are loaded through the existing choice
key. Unit prices and totals recalculate from those choices rather than cached
reference values. Package rounding, incompatible dimensions, assumptions and
conditional offers stay explicit. Also recognized plural “members” conditions in
the existing quote guard. No source schemas or ingest workflows changed.

Verification: 35 offline TypeScript tests passed, including corrected lb/kg rates,
whole packages, incompatible units, conditional prices and group membership.
Browser checks cover chosen-group saves, direct moves, item-page corrections,
reload persistence, updated source rows, breakdowns, submitted search with zero
keystroke requests, help disclosures and 320/390/1280 px layouts. Final targeted watchlist suite passed 7/7; the
11 navigation/refresh checks passed in the combined run before the final compact
layout adjustment. TypeScript, changed-file formatting, diff whitespace checks and
production webpack build passed. No live ingest or user database mutation was used.


### Follow-up — shared flyer-item search suggestions

User requested flyer-specific dropdown selection under Add a grocery and matching
behavior for Search products. Added one shared `FlyerItemSearch` component for both
entry points, using the existing `/api/items` query, `loadItems` loader and
`useFlyerResults` hook. The hook adds optional polling and exposes query identity
so suggestions cannot select results from a previous query. Suggestion requests
are debounced 250 ms, limited to eight offers, cancelled on query changes/closing,
and refreshed on source updates, window focus and a five-minute timer while open.
Browse filtering still requires Enter/Search; selecting a header suggestion opens
that exact item with postal/province and back-navigation context.

Watchlist selection saves the actual flyer snapshot to the selected group using
the existing idempotent group helper. Generic groceries remain available through
Add item. Results show names, stores, prices, calculated unit prices and applicable
personal corrections. Added keyboard navigation, Escape dismissal, loading, empty,
retry and already-saved states. Header URL synchronization avoids resetting a
newly typed draft during initial effect setup. No source schemas or refresh workers
were changed for this follow-up.

Verification: 35 offline TypeScript tests passed. Combined browser run passed all
18 existing watchlist/navigation/refresh checks and four of five new search checks;
the timer test needed its simulated clock installed before interval creation.
The final five-test search rerun passed all checks: desktop/mobile exact selection,
duplicate prevention, context/back navigation, errors/retry, superseded requests,
focus/source refresh and simulated five-minute polling. Inspected the mobile
suggestion screenshot and verified no horizontal overflow. Final production
webpack build (including TypeScript), changed-file formatting and diff whitespace
checks passed.

### Follow-up — dedicated Browse product filter

Added a plain **Filter flyer products** search field below the Browse heading,
separate from header offer suggestions. Reuses the existing `q` URL parameter,
server-side name/brand filtering and flyer-results loader. Enter/Filter commits
the query; Clear removes it. Other filters, sort, location and reference context
remain intact; pagination parameters reset when the search changes. The field
reflects URL changes and item/back navigation. No new API or source writes.

Verification: TypeScript passed. Added desktop/mobile browser checks for draft
versus submitted filtering, empty results, Clear, retained URL context, header
suggestions remaining available, item/back navigation and horizontal overflow.
Final search browser suite passed 7/7; formatting and diff checks passed. The suite
also exposed a cached-dropdown keyboard timing issue on reopening: same-query
cached offers now stay selectable during revalidation, while different-query
results remain withheld. No additional ingestion or source mutation was needed.

### Follow-up — shared manual flyer price corrections (implementation plan)

Investigated category worker/seed/authorization, read-only query projections,
price rendering, browser choice identities and benchmark SQL. User authorized
implementation of the analogous item-page price editor. Use a separate versioned
price seed and worker; preserve source DBs and original prices. Corrections are
bound to exact listing/source-price/quantity evidence, optimistic-concurrency
checked, bounded, protected and atomically published. Reset restores the source.
Apply effective price and proportionally recalculated unit price in the shared
query projection before filtering/sorting. Recalculate existing comparable
benchmark payloads at read time; do not manufacture quantity or a product match.
Include price-seed revision in cache generations and label manually edited prices.
Verify worker failures/conflicts, all price consumers, security and cross-browser
persistence using isolated fixtures. Existing personal references remain keyed to
item evidence; a changed price invalidates their previous cached calculation.

Implementation: added a protected GET/PUT price endpoint, worker-owned versioned
seed, exact-evidence keys, conflict checks, restore and explicit shared/manual
labelling. Effective amounts and unit prices feed Browse, suggestions, planner,
cart compatibility API, item pages and other-store comparisons. Existing matched
benchmark payloads are rescaled only when previously comparable, preserving
confidence, geography, month, flags and attribution. Their filter/sort values use
the recomputed differences. The source and benchmark databases remain untouched.
Personal quantity/reference choices carry across the same listing’s price edit;
cached benchmark values are cleared and rebuilt from the live lookup.

Verification so far: 36 TypeScript tests and 10 price-worker tests passed (including
invalid amounts, idempotence, optimistic conflicts, concurrency, publication
failure and source preservation). Browser price/watchlist suite passed 10/10 and
all three existing category checks passed in the earlier run. Additional final
price coverage verifies preservation of personal quantities after editing. Final
build/format checks and rerun results recorded below. All changes used isolated
fixtures; no live price corrections or ingestion were executed.
Final price browser rerun passed 3/3, including shared propagation, restore,
personal-quantity preservation/recalculation, invalid/stale/cross-origin writes
and transient-token failure handling. Production webpack build (with TypeScript),
changed-file formatting, Python lint and diff whitespace checks passed. Source
prices remained unchanged in fixtures; no live database updates were performed.


### Follow-up — consolidate item editing

User identified editing controls spread across unrelated sections as confusing.
Moved price, category, quantity/pricing basis, reference product, province,
relationship and reset into one **Edit item** disclosure. Added a nearby Edit item
link beside the watchlist action and a stable hash destination that opens the
panel, including when following a watchlist link. Shared fields and personal
preferences have explicit scope labels. Reused existing editors and state/save
handlers; no backend, source, quantity or calculation semantics changed. Source
evidence, trend and other-store panels now contain inspection content only.
Removed separate price/quantity disclosures and shortened repeated instructional
copy. Desktop uses a two-column shared-fields row; mobile follows one flow.

Verification: TypeScript passed. Updated existing browser interactions to open the
single editor; added desktop/mobile checks for one destination, all fields,
read-only source evidence, hash/reload behavior and horizontal overflow. Browser
suite and screenshot review are in progress; final results follow below. Existing
uncommitted curated category changes are user data and were left untouched.
Final verification: full offline browser suite passed 51/51, including shared
price/category saves and restores, quantity/reference autosave, protected editing,
item/back navigation, responsive layout and hash reopening. Reviewed desktop and
mobile screenshots. Production webpack build (with TypeScript), formatting and
diff checks passed. Updated old checks to reopen the collapsed editor after reload,
verify Browse compactness with its dedicated filter, and compare actual suggestion
prices/names rather than relying on fixture values changed by earlier tests.

### Release preparation — navigation, onboarding and copy

Reviewed existing navigation, persistence, editing controls, unit/API tests and
local/token authorization. Kept Browse at `/` to preserve URL and preference
contracts; added `/welcome` as a linked landing/tutorial page. Reused existing
button, panel, disclosure, typography and color styles. Added a shared SVG logo
and browser icon. Removed promotional eyebrow headings and watchlist Edit item
controls; product-name links retain access to product editing. Existing saved
names and groups remain stored. No source or comparison semantics changed.

Reviewed unit coverage: retained legacy cart contracts because saved state and
APIs remain supported, added explicit price validation boundary/type cases, and
updated `npm test` to discover multiple test files without a tsx IPC dependency.
Browser checks now assert the removed watchlist controls and test onboarding and
navigation at 320/390/1280 px. Deployment/backup/rollback instructions and remaining
host acceptance steps are in `docs/RELEASE.md`. User's pre-existing category seed
edits remain untouched. No live ingest or deployment was performed.

Release validation: 38/38 Node tests, 67/67 Python tests and 54/54 browser tests
passed. Production webpack build (including TypeScript), ESLint, Prettier, Ruff
lint/format and `git diff --check` passed. Landing-page layouts reviewed at desktop
and mobile sizes. Browser tests use isolated fixtures; no live service claims are
made. Deployment-host/proxy acceptance, current dependency advisory review and
backup verification remain release-operator checks, not measured local results.

### Watchlist and Settings clarity

Replaced the narrow Manage group disclosure with a full-width Group settings
panel: explicit name/save controls and grouped actions for order, deletion and
checkmarks. Simplified the empty state, quantity labels and comparison guidance.
Current selected offers remain visible in comparison lists, dimmed and labelled
Selected; their replacement buttons are disabled. Product identity still uses the
existing listing ID and no new fuzzy matching is introduced.

Settings now exposes a visual data overview without opening an administrative
section: saved-item/reference counts, measured database storage with a segmented
bar and legend, comparable-item coverage, and bars for up to eight recorded flyer
updates. The API adds an optional overview object with file byte counts including
WAL files and bounded fetch-run metadata. Reads use the existing read-only
connection and filesystem metadata; no schema, worker or schedule changes.
Counts of processed offers are explicitly not a new-item or price history. Raw
source details and protected refresh actions remain expandable. Missing datasets
and absent history have labelled empty states. Removed em dashes from authored
application copy. Existing curated user changes were preserved.

Validation includes a read-only storage/history API test, responsive overview
checks, selected-offer state and rename/delete persistence in existing watchlist
flows. Final check results follow below.

Final verification: 39/39 Node tests and 57/57 browser tests passed. Production
webpack build including TypeScript, ESLint, Prettier and whitespace checks passed.
Reviewed desktop/mobile Settings charts and expanded group/offer layouts. Fixed
the selected offer falling beyond the eight-result display limit by pinning it
first, preserved existing manual-category labels, and gave the moved group panel
a distinct React key. No em dashes remain in app/component/library source copy.

### Settings explanations and protected flyer cleanup

User selected exact-duplicate removal with optional expired-flyer cleanup. Removed
Browsing preferences from Settings. Replaced the dense Source details text with
About the data cards explaining source offers, monthly averages, matching,
comparable quantities, update timing and browser-local watchlists.

Cleanup is an explicit preview/confirmation workflow, not an automatic retention
policy. The protected endpoint uses a separate Python process; flyer_ingest owns
source writes under its existing lock. Exact duplicate groups require the same
flyer and identical stored source/derived facts plus the source payload (excluding
only its top-level id). Missing names/prices or unusable source payloads are not
merged. Shared-correction groups are excluded from duplicate removal. The lowest
row ID stays. Different stores, periods, sizes, terms, links and source evidence
remain separate. Expired cleanup defaults off and offers 30/90/180/365 days. It
retains flyers with unknown or newer effective item end dates.

Apply revalidates the preview fingerprint under a SQLite write transaction, saves
and integrity-checks a SQLite backup, then removes only the previewed records.
Failure rolls back database mutations. No schema, external job or schedule changes.
No production data was removed. Removed offer pages become unavailable; browser
watchlist snapshots remain. The UI explains this before confirmation, along with
re-download and storage-reuse limitations. Backups are kept for operator recovery;
cleanup does not vacuum files or delete monthly averages/corrections/history.

Offline coverage includes distinct-evidence rejection, protected corrections,
optional expiry, stale previews, ingest locking, backups and rollback. Browser
coverage checks the confirmation flow, changed-option invalidation, explanations,
responsive layout and the protected API against isolated fixture data. Validation
results follow below.

Validation: 84/84 Python tests, 39/39 Node tests, TypeScript, production webpack
build, ESLint, Prettier, Ruff and whitespace checks passed. Ingest self-test passed
22/22. The full browser run passed the 57 existing cases and real protected cleanup
case; two new UI cases initially used a label-text locator that included nested
option text. Switched those locators to the dropdown's accessible role/name. The
three cleanup cases then passed together, covering all 60 unique browser cases.
Reviewed expanded Settings/cleanup screenshots at 390 and 1280 px. All removal
tests used temporary fixtures. No real dataset cleanup or deployment was run.

### Correction: remove data from individual update entries

Phases 1–2 checkpoint: the user wants delete buttons beside recorded flyer
updates and a similar removable comparison breakdown, replacing bulk-cleanup UI.
Flyer rows are upserted across runs, so a selected fetch run owns only items whose
last_seen_run_id still equals that run. Newer versions must remain. Comparison
builds likewise replace active matches rather than holding full per-run copies.
Show actual remaining row counts separately from historical processed counts.

Implement targeted previews/confirmation with the existing protected worker API,
source-owned writes, locks, backups and stale-preview checks. Flyer deletion
removes the selected history row, its remaining items and associated empty
flyers. Comparison deletion removes derived rows belonging to that build; a
small removed marker prevents an old build being mistaken for the current one.
The additive benchmark migration runs only in matcher-owned staged writes.
Preserve source offers, monthly averages, seeds and browser watchlists when
removing comparisons. Keep the previous bulk API additive for compatibility,
but remove its Settings UI. User has explicitly requested implementation.

Targeted-removal follow-up checks caught two integration issues: Settings location
updates could read preferences before Browse had saved them, and repeated DAL
helper calls during atomic file replacement could close a status connection that
was still in use. Refresh now uses the validated Browse URL context passed into
Settings; status resolves helpers before retaining one connection for all its
queries. Test fixtures now recreate only their generated database files, keeping
IDs deterministic after deletion tests. Browser route teardown waits for in-flight
mock requests; overview assertions use labelled regions to distinguish the two
update sections. No production data or external schedules were changed.

Final targeted-removal verification: 60/60 browser tests, 92/92 Python tests and
40/40 Node tests passed. Production webpack build/TypeScript, ESLint, Prettier,
Ruff lint/format and whitespace checks passed. Covered older-schema migration,
backup/rollback, stale previews, newer-source preservation, no historical-build
promotion, rebuilding removed comparisons, protected API writes, cancellation,
responsive layouts and Browse-filter preservation. Reviewed desktop/mobile
per-entry confirmation screenshots. All destructive tests used generated fixtures;
no live data was removed or deployment performed.

### Sequential deletion limits and multi-selection

Root cause: each entry deletion sends a preview and confirmation, both counted
against the same five-request/minute bucket and using a refresh-specific error.
A third normal deletion could therefore fail. Targeted deletion now has separate
preview (120/minute) and confirmation (60/minute) buckets per dataset. Existing
refresh limits remain five/minute. Deletion-limit errors use deletion wording and
return Retry-After. Authorization, origin checks and worker locks remain intact.

Each update section now has per-entry checkboxes, Select all shown, a count and
Delete selected. Shared DataRemoval handles single and batch previews; changing
selection invalidates an open preview. Confirmation submits a single request for
up to 100 distinct entries from one dataset. Source/matcher owners perform the
combined removal under one lock and transaction/publication, with one pre-removal
backup. Flyer counts account for shared parent flyers across selected runs and
preserve data owned by unselected newer runs. Invalid, missing or stale selections
fail without partial deletion. Single-target request/response fields remain
compatible; the previous bulk cleanup API remains supported without duplicate UI.

Validation adds a real seven-entry sequential API deletion regression, a batch
backup/count check, responsive selection/confirmation tests, invalid-selection
checks, combined flyer ownership/rollback tests and matcher batch/rebuild tests.
No live datasets were removed.

Final verification: 63/63 browser tests, 101/101 Python tests and 41/41 Node tests
passed. The sequential-deletion regression performs seven real fixture deletions
without throttling; a selected batch creates one backup and preserves unselected
entries. Desktop/mobile selection, preview invalidation and confirmation screenshots
were reviewed. Production build/TypeScript, ESLint, Prettier, Ruff and whitespace
checks passed. An initial build overlapped Next dev type-file regeneration; the
production build was rerun after the browser server finished. A new UI assertion
was corrected to compare selected IDs without assuming display order. No live
source data was removed.

### Reclaim physical database storage after deletion

Investigated the unchanged Settings sizes: SQLite DELETE left reusable pages in
source files, staging preserved free pages in comparison snapshots, and flyer WAL
files could retain allocated space. Verified VACUUM/checkpoint semantics against
SQLite's official documentation. User explicitly requested physical reclamation.

Flyer deletion now compacts after commit under the ingest lock and truncates WAL
storage. Comparison deletion compacts the staged database before publication.
No source ownership, schema or scheduling change is introduced. Results report
measured before/after bytes and reclaimed bytes. If source deletion committed but
compaction is blocked, the UI reports pending storage cleanup separately; matcher
compaction failure preserves the published snapshot. Recovery backups are kept.

Added protected Reclaim space controls for both live datasets, including when
all update entries were previously deleted. These preserve records and refresh
the same measured storage breakdown. Empty files retain honest schema overhead.
Added file-size/free-list tests, idle/pinned-reader checks, previous-deletion
recovery and compaction-failure coverage. No live deletion or compaction was run.

Final reclamation validation: 66/66 browser tests, 108/108 Python tests and 41/41
Node tests passed. Production webpack build/TypeScript, ESLint, Prettier, Ruff and
whitespace checks passed. Large fixture tests assert live DB plus WAL bytes shrink
to less than a quarter after full deletion, free-list pages reach zero, and saved
backups retain pre-removal rows. Verified idle read-only connections, pinned-reader
pending/retry behavior, recovery from earlier deletions, source/ID preservation,
zero item counts after removing all update history, and actual status-size refresh.
Reviewed desktop/mobile storage controls. No live deletion or compaction was run.

Reference semantics: [SQLite VACUUM](https://www.sqlite.org/lang_vacuum.html) and
[WAL checkpoint](https://www.sqlite.org/pragma.html#pragma_wal_checkpoint).

### Monthly averages and a unified data-management page

Phases 1–2 checkpoint: monthly observations reference the import that last wrote
each product/geography/month row. Older import metadata is not a historical copy.
Add StatCan-owned selected-import deletion, preserving newer observations, with
combined previews, backups, atomic publication and compaction. Rotate the latest
retained dataset generation after removing observations so cached comparisons
become stale. Source headers/processed counts remain historical; expose actual
remaining counts and date coverage separately. Clear conditional-download cache
metadata after removal so a later refresh can restore source data.

Make /data the canonical management page, linked from Settings. Reuse refresh,
preview, selection and storage controls across flyer, monthly-average and
comparison sections. Add explicit clear-dataset previews to cover all stored
records, including those beyond the recent-entry lists. Preserve schemas, curated
seeds and browser watchlists. No live data operations are authorized merely by
implementing controls; confirmations remain in the app. User explicitly requested
these controls and implementation. The user subsequently confirmed all three datasets, backups and downloads are
in scope.


Delivered `/data`, linked from Settings with Browse context retained. Shared
selection, preview and confirmation components cover all three datasets, recovery
backups and source downloads. Monthly import rows show actual remaining records
and coverage. Whole-dataset previews include records beyond recent history.
StatCan deletion preserves newer observations, invalidates conditional-download
metadata and rotates retained source generations so comparisons become stale.
Empty reference data no longer causes a subsequent flyer matching step to fail.

All owners retain their source locks, backup and atomic/transactional publication
rules. Every dataset supports physical compaction. Backup/download inventory is
restricted to recognized regular app-owned files and rollback snapshots, excludes
symlinks, and exposes no paths. Artifact deletion has explicit permanent-removal
confirmation, revalidates file evidence and reports partial filesystem failures
honestly. It does not create a replacement backup. Browser watchlists and curated
seeds are preserved. No source schema migration or external schedule change was
introduced. All destructive verification uses generated temporary fixtures.

New tests cover selected/full monthly deletion, newer ownership, generation and
cache invalidation, failed publication, refresh restoration, full dataset clears,
artifact allowlists/stale previews, permanent deletion and actual empty database
counts. E2E fixture state/download directories are isolated; fixture setup removes
old SQLite journals before recreating source IDs. Reviewed desktop/mobile data
management screenshots and selection state resets after dataset changes.


Final local verification, November 11, 2026: **116/116 Python tests, 41/41 Node
tests and 69/69 browser tests passed**. The final browser suite includes real
protected fixture deletion across all five data groups, empty-source browsing,
sequential and batch removal, cancellation and responsive layouts. Production
webpack build and TypeScript, ESLint, Prettier, Ruff lint/format and whitespace
checks passed. No live deletion, compaction, ingestion or deployment was run.

### Settings location and refresh UX — November 12, 2026

Investigated the existing Settings composition and refresh capability checks.
The working tree already had one Location & flyers heading; retained that single
section, removed redundant introductory copy and the Browse this location link,
and added a browser assertion against duplicate headings. Existing main Browse
navigation retains location, search, province and sort preferences.

Found two separate refresh gates: ordinary npm run dev did not assert the
loopback-bound capability, and server defaults were required even for explicit
postal submissions. npm run dev now uses the existing local launcher (restart
required); npm start and external jobs/schedules are unchanged. The additive
flyersPostal capability allows validated postal submissions without a default;
legacy no-postal requests still need configured locations. Explicit flyer opt-in,
local/token authorization, worker ownership and duplicate-job protection remain.
Unavailable controls show the actual configuration reason and submit handlers
also guard unavailable/busy states.

Location acceptance now says Location saved instead of indefinitely claiming
Fetching flyers. Accessible badges distinguish queued/running, applied, partial
errors and failed updates. No success badge is shown while a job is running.

Validation: 42/42 Node tests passed; TypeScript and git diff whitespace checks
passed. Targeted browser run passed 15 tests initially; the remaining new test
matched Next's route announcer as well as the intended alert. Scoped its selector
to the refresh panel and reran successfully (16 distinct browser tests passed
across the two runs). Coverage includes postal-only capability, validation,
completion badge transitions, single section, removed link, transient tokens,
server-disabled feedback, mobile navigation and retained Browse state. Browser
server needed sandbox escalation for loopback binding. No live ingest or source
data changes were performed. This is a focused flyer/settings correction, not a
new benchmark implementation phase.


### Item detail simplification — November 12, 2026 (authorized)

Checkpoint: the benchmark pipeline and Phases 1–2 are already delivered. This
request authorizes a local presentation/editor revision. Inspection found the
monthly chart collapsed and the Edit item anchor revealing all correction fields
ahead of the comparison. Keep calculations, protected correction endpoints,
reference preferences and source ownership intact. Lead with the calculated
dollar/percentage difference, retain basis/month/geography/confidence and cautions,
show monthly history directly, and collapse source/methodology details. Use an
inline task-based editor (Price & size, Comparison, Category) with keyboard
navigation, explicit close/focus return, existing price-save behavior and visible
autosave feedback. Verify editing persistence, chart interactions, responsive
layout, navigation, types and production compilation using isolated fixtures.

Delivered the local detail revision: a prominent calculated dollar/percentage
difference, quieter same-unit price cards, always-visible monthly history, and
collapsed methodology/source evidence. Smaller mobile imagery, validity beside
the price and expandable original-flyer links shorten the product overview. The
inline editor has three keyboard-operable tabs, contextual shared/device scope,
explicit price saving, automatic option feedback, Close/Escape and focus return.
Opening/closing it replaces the URL fragment rather than adding a history entry,
so Browse remains the Back destination. Unlinked items offer Choose comparison
directly; no numeric comparison is fabricated. Existing calculations, endpoints,
source DBs, preferences and ingestion remain unchanged.

Verification: **42/42 Node tests and 35/35 focused browser tests passed**. After
the final presentation-only spacing/source-link pass, all seven detail/price
browser checks passed again. Coverage includes shared price/category edits,
quantity/reference persistence, invalid input/storage failure, chart
hover/touch/keyboard/year/units, browse/back state, contextual editor opening,
focus return and transient tokens. Type checking, changed-file formatting,
whitespace checks and isolated production webpack build pass. The initial browser
run found obsolete heading assertions, an ambiguous category selector and a test
that interacted before an item navigation completed; these checks were corrected
before the passing suite. Reviewed fixture savings/history layouts at 390/1280 px
and actual item 98840 at 320/390/1280 px, with no page/tab overflow or browser
exceptions. That carrots-or-onions offer has no automatic reference in a fresh
browser; user-selected device references remain supported. No live correction,
source write, ingestion, schedule change, commit or deployment was performed.

### Previous flyer browsing — November 12, 2026 (authorized)

Checkpoint: read-only inspection found 6,341 expired items among 14,147 retained
items, all ending in November 2026 in this checkout. Browse currently applies a
current-validity predicate before all filters/facets; item pages already read
expired rows and show an inactive-price notice. This is an additive browsing
revision, not a new benchmark pipeline phase. Add Current flyers / Previous
flyers controls, an expiry-month selector and newest-flyer sorting. Reuse search,
store/category/location filters, pagination, cache, URL preferences and detail
back navigation. Mark past prices and their dates explicitly. Add bounded,
validated period/month parameters; preserve totalCurrentItems semantics and
existing defaults. Read retained source rows without snapshots, migrations,
ingestion or source writes. Verify date boundaries, facets, pagination, default
current behavior, persistence and mobile/desktop archive→detail→back flows with
isolated fixtures. Existing uncommitted UI changes and the user's price seed are
preserved.

Delivered Previous flyers next to Current flyers on Browse, with a saved-expiry
month selector, newest-flyer default order, existing search/store/category/location
filters, persistent shareable choices and pagination. Cards and search suggestions
mark past prices and include an expiry date/year. Empty states distinguish missing
retained history from restrictive filters. Reset filters keeps the selected
period; switching to current clears the archive month. During period changes,
old results are replaced by skeletons until correctly scoped data arrives, so
current offers cannot be temporarily labelled expired. Detail pages retain their
inactive-price notice and Back restores the archive URL and loaded count.

API additions: period=past, month=YYYY-MM (stored UTC expiry month), sort=recent,
and additive meta.period, totalPeriodItems and pastMonths. Existing
meta.totalCurrentItems keeps its original meaning. Source writes, ingest,
retention, schemas, schedules and user price corrections were not changed. This
is access to retained rows, not a new historical snapshot store.

Validation: **46/46 Node tests pass**, including separate temporary fixtures for
archive dates, item-over-flyer precedence, upcoming/unknown-date exclusion rules,
month validation, filtered facets, pagination beyond 200, retained current counts,
read-only access and preference migration. The first focused browser run passed
26/27; its new mobile archive test expected an exact Filters name despite the
existing active-filter badge. Corrected that selector and both new 390/1280 px
archive flows pass. All 27 distinct browser flows have therefore passed across
the two runs. Existing search, chart and browse/back checks passed in the first
run. Typecheck, changed-file Prettier, whitespace checks and isolated production
webpack build pass. One typecheck attempted while Next recreated generated test
types failed on missing temporary files; rerunning after initialization passed.
Live read-only inspection at 390/1280 px found 5,750 past grocery offers (6,341
before grocery filtering), a November 2026 selector, working detail/back, no
horizontal overflow and no browser exceptions. Reviewed both screenshots. No
live ingestion, data deletion, source correction, commit or deployment was run.

### Weekly archive navigation — November 12, 2026 (authorized)

Checkpoint: most retained expired flyer rows belong to Thursday-starting flyers
(23 flyers from November 5), with Wednesday/Friday starts and multiweek flyers
also present. Fetch runs repeat within one week and are not historical snapshots.
Use Thursday–Wednesday shopping weeks, in America/Toronto (Eastern time), based
on effective item validity with flyer-date fallback. Include retained expired
offers in every week they overlap; do not assign a four-week flyer only to its
start week or call repeated fetches separate weekly datasets. Unknown start dates
use the known end date for grouping. Expose week ranges, distinct flyer/store
counts and offer counts, with a directly linked weekly index, week selector and
newer/older navigation. Keep the index bounded visually and preserve filtered
search, pagination, preferences and item/back navigation. Preserve the existing
month contract as a secondary option; choosing a week clears month and vice
versa. Date grouping needs explicit Eastern-time conversion because source UTC
end timestamps fall on the following UTC day. Add only read-only query helpers
and additive week metadata/parameters. No source migration, snapshot retention,
ingestion or schedule changes. Verify overlap, DST/year boundaries, counts,
filtering and mobile/desktop weekly navigation with offline fixtures.

Delivered a Saved flyer weeks index with date ranges and filtered offer, distinct
flyer and distinct store counts. Week rows are real shareable links. A week
selector and Newer/Older controls skip weeks without matching retained data;
selecting a week collapses the index, while View all saved weeks reopens it.
The index initially lists eight rows with Show more, and its visible height is
bounded. Month filtering remains under Other date options. Week and month
selections clear each other, while filter reset keeps the selected week. URLs,
preferences, cache keys, incremental pagination and item/back behavior are
preserved. Current browsing does not compute weekly summaries.

Effective UTC timestamps convert to Eastern calendar dates using a deterministic
read-only SQLite helper; the same date fields drive both overlap filtering and
weekly summaries. Grouped date windows share the materialized source query with
facets and pagination, avoiding per-offer requests or source writes. Internal
calendar columns are excluded from API items. Connection identity includes the
new helper revision so the existing development server safely reopens an older
cached read-only connection without requiring a manual restart.

Verification: **49/49 Node tests pass**, including DST, Wednesday-night UTC expiry,
Thursday keys, invalid dates, year boundaries, unknown starts, overlap, distinct
counts, filtered summaries, month precedence, pagination and saved week URLs.
The first browser run passed 27/29 and exposed an exact week-label selector issue;
added an explicit accessible label and reran all four archive flows successfully.
Visual inspection then found mobile controls squeezing the date selector; stacked
mobile controls and added geometry assertions. All four archive flows passed
again, including weekly links, adjacent weeks, reload, month compatibility,
search/store filters and detail/back at 390/1280 px. Thus all 29 distinct focused
browser checks have passed across the runs. Production webpack build/TypeScript,
changed-file formatting and whitespace checks pass. Live read-only checks at
320/390/1280 px show no overflow or browser exceptions; reviewed phone/desktop
screenshots. The local grocery archive lists four weeks; November 5–11 has 5,750
retained offers across 30 flyers and 25 stores. These are filtered retained rows,
not a claim of complete historical retailer coverage. Existing ingestion,
retention, source schemas, user corrections and external schedules are unchanged.
No live data operation, commit or deployment was performed.

### Landing guide and history simplification — November 12, 2026 (authorized)

Checkpoint: verified the welcome page, Browse, watchlist, item editing, Settings
and weekly archive against current implementations. Welcome still gives an older
four-step workflow and omits weekly history and the now-visible monthly chart.
History repeats the selected week in its header/picker/status and presents both
a week list and a dropdown before selection. This is a local content/workflow
revision. Replace welcome with three short starting steps, six plain feature
summaries and collapsed practical notes. Link directly to current browsing,
history, Watchlist and Settings, without claims of complete history, guaranteed
savings or cross-device storage. Simplify history to a visible week list before
selection and a compact picker/adjacent navigation afterward; put month controls
and grouping explanations under Other date options. Preserve date semantics,
weekly counts, APIs, preferences, link context and item/back behavior. Check
landing links, selected/all-week transitions and mobile/desktop layout using
isolated browser fixtures; source data and pipelines remain untouched.

Delivered a shorter welcome page with a three-step start and six verified feature
summaries: finding offers, past weeks, unit/StatCan comparisons and monthly chart,
Watchlist groups/quantities/checklist, item corrections, and flyer/data updates.
Current/history actions are explicit; detailed storage, comparison, history and
editing-scope explanations are collapsed. No historical-low, guaranteed-saving,
complete-archive or cross-device claims were introduced.

History now starts with the week list rather than repeating it in a dropdown.
After selecting a week, only the picker, adjacent-week buttons and All weeks
return link remain. Removed the duplicate selected-date banner and nested index
disclosure. Grouping explanations and legacy month filtering stay under Other
date options. Week overlaps, counts, filters, saved preferences, API contracts and
item/back behavior are unchanged. The measured selected-week panel is 273.5 px
tall at 390 px and 225.5 px at 1280 px; these are current measurements, not a
claimed before/after benchmark. The mobile product-filter field is visible below
that panel.

Validation: **25/25 focused Playwright checks pass**, including welcome content
and current/history/watchlist entry links at 320/390/1280 px, weekly and monthly
history, filters, reload, item/back, adjacent weeks, picker geometry and existing
browse/chart flows. Production webpack build/TypeScript, changed-file Prettier
and whitespace checks pass. Reviewed live landing and both history states at
320/390/1280 px with no horizontal overflow or browser exceptions; a separate
clean-browser console check reported no warnings/errors. Source/benchmark logic
was not modified, so unchanged data suites were not repeated. No live data write,
ingestion, schedule change, commit or deployment was performed.

### Flyer grouping and dependent data management — November 13, 2026 (authorized)

Phases 1–2 checkpoint: inspected current query/week helpers, ingest date storage,
source-owned deletion workers, matcher provenance, storage compaction, management
components and offline fixtures. Flyer and item validity dates exist; item dates
currently override flyer dates. Current browsing tests exact UTC validity, whereas
Previous flyers summarizes overlapping Thursday–Wednesday Eastern weeks from
expired rows, allowing the active week into the archive. Live read-only inspection
found Farmer's Pick ended November 11 and Green Fresh Supermarket November 12;
these stores have no currently valid retained offers. Grouping must preserve
honest expired/upcoming labels rather than extend a recorded sale. Asked the user
which current-week scope they prefer; independent data-management work proceeds.

Deleting flyer updates currently removes source items/flyers but leaves matcher
records. Deleting monthly imports invalidates comparisons without removing their
stored copies. Plan: source-owned deletion includes a fingerprinted matcher
cascade, protected by existing writer locks, with dependent records published
before source removal so failure cannot leave dangling live comparisons. Preserve
newer source rows, unrelated matches, browser watchlists and versioned seeds.
Preview includes cascade counts; source cards lead the UI, with calculated-data
maintenance subordinate and expandable. Keep dataset storage compaction automatic,
remove manual Reclaim space controls, and automatically retry delayed flyer WAL
cleanup. Keep recovery backups/downloads independently manageable and explain
retained backup storage. Existing uncommitted changes and source databases are
preserved. Verify isolated fixture deletion, stale previews, lock/failure paths,
physical space reclamation, date boundaries and mobile/desktop navigation.

User selected **This week, with date labels**. Delivered additive `group=week`
queries for Browse; API callers without that option still use exact active/expired
UTC semantics. The current group includes effective offer dates overlapping the
current Thursday–Wednesday Eastern week, with ended, starts, valid-until and
unknown-date labels. Item dates override flyer dates. Previous-week summaries
exclude the active week; current/future archive-week selections return no rows.
Existing month URLs, preferences, filters, loaded counts, detail pages and Back
remain supported. Search suggestions and watchlist deal checks stay active-only.
Browse revalidates each minute and on focus so week changes do not require new
ingestion. Read-only connection helper identity advances for development reloads.

Delivered one source-deletion preview/confirmation covering its dependent matcher
records. Source adapters retain writer ownership and optional matcher callbacks;
no source schema or ingestion CLI changes. Dependencies use stable source identities
and match keys for flyers, and product/geography/month observations for averages.
Removing an affected item removes its regional cached set and relevant archives;
newer retained offers/observations and unrelated comparisons remain. Empty affected
build entries get existing removal markers. Preview evidence includes dependencies,
writer locks protect revalidation, and matcher publication is staged and compacted.
Regional payloads stream through fingerprints rather than retaining every payload
in worker memory. Full source and affected matcher backups precede changes.

Publication limitation: this is ordered publication across separate databases,
not a distributed transaction. Matcher deletion publishes first; if the later
source deletion/publication fails, source facts remain and some rebuildable
comparisons may already be removed. Failure tests verify that source data survives
and no newly dangling live comparisons appear. The UI asks the user to review the
current data after a failed operation. Source-generation checks still suppress
remaining stale comparisons until matching runs again.

Manage data now leads with flyer and monthly-average sources, collapsed per-update
lists, bulk selection and source-wide deletion. Comparison-only maintenance and
storage/coverage are subordinate disclosures. Confirmation lists dependent counts;
completion reports automatic compaction and reclaimed live-database bytes. Removed
manual Reclaim space component/buttons; existing maintenance API remains compatible.
A separate protected-context worker retries delayed flyer compaction, with durable
pending/attempt timestamps and a public pending flag; it does not change external
jobs or schedules. Recovery copies and downloaded archives remain separately
manageable. Recovery backups still consume disk space, clearly explained in the
UI and README; reclaimed database bytes are not a claim of net filesystem savings.

Validation: full Python suite **125/125 passed**; after streaming/identity and
cleanup refinements, **26/26 targeted cascade/cleanup tests passed**. Node suite
**50/50 passed**. **53 distinct focused Playwright flows passed** across runs,
including current-week ended/upcoming labels, archive filtering and pagination,
mobile/desktop detail→Back, data selection/confirmation, automatic space updates,
protected endpoint validation, search suggestions and watchlists. Final focused
management/archive/current-week rerun **21/21 passed** at 390/1280 px. Reviewed
phone/desktop current-week and management screenshots; viewport checks found no
horizontal overflow. Typecheck, ESLint, Prettier, Ruff lint/format and whitespace
checks pass. Production `npm run build -- --webpack` passes. Default Turbopack
build fails in this environment when its CSS worker tries to bind a port, including
an escalated retry; webpack is the verified fallback, not a change to package.json.

Live read-only comparison with default grocery filtering: active-only API has
6,758 offers across 29 stores; weekly Browse has 7,251 offers across 30 stores,
including 360 Green Fresh offers with expired labels. Farmer's Pick remains in
history because its last retained end date precedes the current November 12–18
week. Previous-week index now contains November 5, October 29, October 22 and
October 15, excluding November 12. Counts describe retained data at verification,
not complete retailer coverage. No live deletion, ingest, source correction,
external schedule change, commit or deployment was performed. Existing user
changes, browser preferences/watchlists and curated correction seeds are preserved.

### Compact grouped data management — November 13, 2026 (authorized)

Checkpoint: current source fetch/import IDs and matcher provenance already identify
source-owned deletion groups; the prior cascade worker deletes their dependencies
under one confirmation. The UI still separates comparison history, hides primary
updates, and inherits spacious settings cards with ambiguous triangle indicators.
Use fetch/import groups as the primary visible rows, show dependent comparison
counts alongside retained source counts, retain the protected cascading deletion,
and separate fetched data, stored files and maintenance. Tighten scoped spacing
and replace disclosure triangles with explicit Show/Hide text. Preserve sources,
preferences, ingestion invocation, backups and automatic storage cleanup.

Delivered compact Manage data styling scoped to this page, a three-column summary
on phones, visible newest-first fetch/import group rows, and clear Fetched data,
Stored files, and Tools & source information sections. Removed primary update
list disclosures. Optional sections replace triangle markers with explicit
Show/Hide labels. Source groups show retained records and dependent comparison
counts, using ingestion-owned run IDs and matcher source provenance; no synthetic
new grouping schema or source write was necessary. Matching completed after a
fetch is included through those identities. Monthly counts include full regional
sets affected by removed observations and products whose observations belong to
one import. Confirmation remains authoritative for archives and changing records.
Delete group / Delete entire group uses the existing protected cascade, with
newer source versions retained and automatic compaction unchanged. Hidden activity
bars no longer dominate the management view. Selection hides redundant zero counts.

Validation: 50/50 Node tests, ESLint, Prettier, typecheck, whitespace checks and
production webpack build pass. All 15 focused management/deletion browser flows
passed; final layout/selection/deletion rerun passed 9/9 at 390/1280 px. Added
checks for explicit disclosure labels, section headings and group row height.
The first geometry assertion found a 141 px mobile fixture row against a <140 px
target; tightened paragraph margins and row padding, and both layouts now pass.
Reviewed phone/desktop screenshots. Existing cascade behavior is exercised by the
protected fixture endpoints; unchanged Python implementation was not retested.
No live data deletion, ingestion, source migration, schedule change or deployment.

### Bounded data-manager history — November 13, 2026 (authorized)

Checkpoint: update sections render every returned row, file sections render every
file, and the status API only returns the latest eight updates. Add shared
three-entry pagination to each list, expose complete retained group history through
an additive overview field while preserving the original eight-entry API fields,
and keep selection confined to the visible page. Clamp pages after deletion and
retain source-wide Clear all actions independently of pagination. No source writes
or ingestion/schema changes are needed.

Delivered three-entry pagination shared by flyer groups, monthly import groups,
comparison updates, backup files and downloads. Controls show the visible range,
page count and Previous/Next actions; each list pages independently. Page changes
clear its selection, bulk selection covers visible entries only, and deletion
clamps both displayed and stored page state to the last available page. Source-wide
Clear all and file-wide Delete all remain independent of the selected page.
Backup/download lists start collapsed under Browse files, retaining totals and
Delete all outside. Optional advanced comparison maintenance remains collapsed.

The API adds overview.history arrays containing complete retained update metadata;
legacy update arrays still return at most eight entries. UI pagination operates on
those metadata arrays, rather than silently hiding older groups. Source ownership,
confirmation fingerprints, cascading deletion and automatic compaction are unchanged.
This bounds rendered rows/page height, not the total metadata payload; server-side
history pagination could be added if retained history becomes large enough to
justify it. No ingestion, source schema, preferences or live data changes.

Validation: 50/50 Node tests, 18/18 focused browser checks, lint, format, typecheck,
whitespace and production webpack build pass. After adding collapsed file lists,
the initial browser test attempted to navigate a closed disclosure; updated the
test to open Browse files, and all five final pagination/management checks pass at
390/1280 px. Checks cover older-than-eight groups through the real fixture API,
three-row bounds, independent pagers, page-scoped selection, last-page deletion,
remaining source/file-wide actions and horizontal overflow. Python code unchanged.

### Database-backed personal data — November 13, 2026 (authorized)

Investigation / design checkpoint: flyer facts already persist in `flyers.db`,
monthly source observations in `statscan.db`, and rebuildable comparisons in
`benchmark.db`; the browser is not their source of truth. Personal shopping
plans/watchlists, filters, reference geography and evidence-keyed comparison
choices currently exist only in localStorage. Session result caches, query text,
loaded counts and back-navigation flags are disposable UI state.

The user explicitly requested investigation and implementation. Implement an
additive, separate `user.db` owned by the personal-data API; all source connections
remain read-only and existing worker/ingest contracts stay intact. Use an opaque,
random HttpOnly cookie to isolate anonymous browser profiles (only its hash is
stored). No shared default user. Import legacy local data once, without replacing
existing server values, and preserve the originals until acknowledged. Hydrate
before preference restoration to avoid saving defaults over existing records.
Validate bounded payloads, use transactions and per-record revision checks, retain
delete tombstones, and report failed/conflicting saves with retry/export recovery.
Revalidate across tabs and on focus. Keep URL precedence and disposable navigation
caches. Expose storage/save status and export in Settings. Persistent disk and
SQLite-aware backups are required; cookie loss does not delete server records but
loses access unless a recovery mechanism is added. Cross-device access is being
clarified; anonymous browser profiles are the initial implementation assumption.

Flyer review: preserve the existing explicit `FLYER_DB` and historical default,
source ownership, worker updates, generation checks and retained-offer semantics.
Do not introduce browser copies as durable flyer storage or claim immutable
history. Add a guard against configuring personal storage to overwrite/initialize
any source database. No source migrations, live deletion or schedule changes.

Delivered: independent `USER_DB` (default `data/user.db`), application/schema
identity checks, 0600 creation permissions, WAL transactions and indexed profile/key
records. Opaque 256-bit profile cookies are HttpOnly, SameSite strict and Secure
over HTTPS; only credential hashes persist. Same-origin JSON API requests are
bounded and validated. Source paths, sidecars, backups, symlinks/hard links and
unrelated existing databases are protected from personal schema initialization.
All durable UI paths now use hydrated in-memory views of server records, with
per-key revision checks, deletion tombstones, atomic batches and idempotent
retries after lost responses. Initialization precedes URL preference restoration;
an initial-load retry remounts consumers before defaults can overwrite saved data.
Legacy imports run once without replacing existing records; damaged imports fail
atomically and can be exported or explicitly skipped, preserving their originals.

Settings shows save status, personal-data export and explicit restore. Failed
saves remain pending/exportable in the current tab, warn before ordinary unload,
and expose retry/discard recovery. Tab signals carry only a reload notification;
focus and one-minute revalidation retrieve saved records. Personal quantity and
benchmark choices also react to database updates. Only search, result previews,
loaded counts and navigation context remain in sessionStorage. Legacy durable
localStorage keys remain untouched as import backups; there are no new durable
browser writes. Flyer source APIs, retained history, refresh workers and read-only
source connections are unchanged; the full source Clear all test now asserts that
personal database records survive source and artifact cleanup.

Validation: **57/57 Node unit/API tests pass**. Real SQLite checks cover isolation,
reopen durability, hashed credentials, atomic migration, idempotency, stale revision
rejection, rollback, payload validation, profile quotas, schema/path protection and
integrity. EXPLAIN confirms hot profile reads use the profile/key index. Browser
verification covers **92 distinct scenarios across runs**: the full 90-test run
passed 87 and exposed three assertions still expecting browser-storage behavior;
these were revised to assert personal labels, successful saving with localStorage
blocked, and visible API-save failures. All **14 final targeted checks pass**,
including those three, the ten persistence/recovery/mobile scenarios and source
cleanup preserving user records. Reviewed Settings screenshots at 320/1280 px;
expanded restore controls have no horizontal overflow. ESLint, Prettier,
typecheck, whitespace checks and the production webpack build pass. Python and
source schema code were not changed for this task. Tests used isolated temporary
databases; no live ingest, deletion, external schedule change, commit or deployment.

Limits/deviations: no account system or automatic device synchronization was added;
profiles use the browser cookie, with explicit export/import for recovery or
manual transfer. Cookie loss loses access rather than deleting server records.
Unacknowledged edits exist only in the current tab and can be lost on forced
closure. Limits are 1,000 records including tombstones, 10 MB/profile, 8 MB/request
and existing plan limits; no automatic personal-data pruning is introduced.
Persistent disk and SQLite-aware backups must include `USER_DB`. The historical
Node/Python default flyer-path difference remains documented: configure the same
explicit `FLYER_DB` for both, avoiding a silent source switch. Temporary browsing
caches remain client-side to preserve back navigation. No new dependencies.

### Personal database marker compatibility fix — November 13, 2026

Reported 503 reproduced by read-only inspection: the live personal database has
schema version 1 and the expected two tables, one profile and seven records, but
application_id is zero. The initialization guard treated this unmarked personal
schema as unrelated. Added a narrowly scoped compatibility upgrade: compare the
complete non-internal schema against a freshly constructed v1 reference (including
constraints and any additional schema objects) before assigning its marker in the
initialization transaction. Unrelated and lookalike databases remain rejected.
No records or profile credentials are rewritten. Created a SQLite online backup
in /tmp before opening the live database through the corrected path; verified all
profile/record values identical before/after, with one profile and seven records
retained and the application marker set. This is an additive metadata repair.

Validation: 59/59 Node tests, typecheck and ESLint pass. New regression tests cover
unmarked v1 upgrade, credential/record preservation across reopen, and rejection
of lookalike tables missing the expected constraints.

### Startup loading appearance — November 13, 2026

Replaced the plain saved-preferences message with a centered Flyers logo, a slim
teal loading indicator and “Getting things ready…” copy on the existing canvas.
The status remains accessible and animation is disabled for reduced-motion users.
Personal-data hydration and error recovery behavior are unchanged. Typecheck,
ESLint and whitespace checks pass; no database changes or new dependencies.

## 20. Statistics Canada search, price history and consistent actions — November 14, 2026

### Phases 1–2 checkpoint and scope

The user requests searching existing Statistics Canada data and its price trends,
plus a review and revision of buttons, selection and show/hide interactions.
Interpret existing data as the already imported retail-price table, rather than
introducing a search across all StatCan datasets. Implement locally in this
checkout after authorization. `AGENTS.md` explicitly requires presenting this
checkpoint before implementation. Historical authorizations above refer to their
own delivered work; they do not mark this follow-up implemented or approved.

Read the README, benchmark guideline, implementation history, current source
schema, lookup/connection code, chart and conversion helpers, navigation,
preferences/personal storage, relevant browsing/editing/management components,
shared styles and offline tests. Consulted the installed Next.js server/client,
route-handler and custom-build-directory guides. The working tree contains
substantial existing work, including personal database persistence, weekly
history, data management and curated corrections. Preserve that work and append
this plan without replacing previous findings or results.

### Phase 1: verified findings

- `statscan.db`, inspected with SQLite `mode=ro` and `query_only`, currently holds
  **110 products, 13 geographies and 142,740 observations**, spanning **January
  2017–September 2026**. There are **37 missing values**, all flagged `..` and
  non-comparable. These are measured local contents, not guaranteed future counts.
  The latest import is successful, with source release November 4, 2026 and import
  completion November 11, 2026. Release, reference month and import time are
  distinct fields.
- Geography rows are Canada, ten provinces, **Whitehorse, Yukon**, and
  **Yellowknife, Northwest Territories**. The last two are city series, not
  territory-wide averages. The existing `ProvinceSelect` intentionally only
  supports Canada/provinces; a general explorer must use actual geography rows.
- Products retain their source labels and published quantity basis. Display names
  alone are insufficient to distinguish package variants. `unit_quantity` is a
  multiplier in canonical units, not necessarily the original package quantity;
  reuse `seriesBasis` rather than displaying it directly as grams/litres.
- Product/geography/month keys and the geography/product/month index already
  support bounded history reads. Product FTS exists, but a parameterized,
  order-independent token search over the small catalog avoids a new dependency
  on FTS syntax/build support. Search original labels as well as display names so
  sizes and qualifiers remain discoverable.
- There is **no standalone StatCan search page or API**. The existing
  `/api/items/:id/benchmark` lists products for an existing flyer item and limits
  history to that flyer's applicable date. It serves personal matching and must
  retain those semantics. It is unsuitable as the explorer's data contract.
- `getDb()` requires a flyer DB with an `items` table before attaching StatCan.
  Reusing it directly would make source exploration fail when flyers are absent.
  The explorer needs an independent read-only StatCan connection, with the same
  configured path and atomic-replacement detection.
- `ReferenceTrend` already supports nullable flyer prices, year/month selection,
  keyboard and touch inspection, gaps and a monthly table. Its chart accessible
  label still mentions a dashed flyer line when `flyerPrice` is null, and year is
  currently internal state. Reuse it additively, correcting the label and allowing
  optional URL-controlled year without changing existing consumers.
- UI findings are from source inspection: Manage data alone replaces native
  disclosure markers with Show/Hide; other pages use several triangle/chevron
  treatments. Shared buttons have 44 px minimum height, shared selects 40 px, and
  text actions can be smaller. Destructive triggers and confirmations use mixed
  styles. Header offer search and Browse filtering have distinct existing jobs;
  the new StatCan search needs its own explicit label. Native editor deep links,
  autosave versus explicit price saving, filter selections and confirmation
  workflows already encode meaningful differences and must be preserved.

Source verification: the official [table 18-10-0245-01](https://www150.statcan.gc.ca/t1/tbl1/en/tv.action?pid=1810024501)
still identifies monthly retail averages and the November 4, 2026 release.
Direct opening initially timed out; official search results supplied the table
metadata. The [methodological supplement](https://www150.statcan.gc.ca/n1/pub/62f0014m/62f0014m2022007-eng.htm)
explains that transaction prices include promotions. Its interpretation guidance
and the [official visualization](https://www150.statcan.gc.ca/n1/pub/71-607-x/71-607-x2024005-eng.htm)
caution that changing product composition affects historical and regional
comparisons. Present descriptive monthly averages with that caveat, without
labelling them an inflation index or regular-only prices. Continue source and
adaptation attribution under the [Open Licence](https://www.statcan.gc.ca/en/terms-conditions/open-licence).
No source download or live refresh is needed to expose the stored observations.

### Phase 2: explorer design

1. Add **Price trends** at `/trends`, reachable from the shared navigation and
   welcome/price-comparison guidance. Its heading and search label explicitly
   identify Statistics Canada. Keep the header's flyer search behavior intact.
   Adapt navigation spacing/wrapping for the additional destination and verify
   sticky-header offsets, active states and touch targets at narrow widths.
2. Provide a labelled search form: drafting does not change results; **Search** or
   Enter submits, **Clear search** removes only the query. Results list source
   product names including package sizes. Choose a product through a real link,
   with an explicit selected state. Paginate the catalog; keep selection separate
   from the current search, so a query cannot silently select another series.
3. Use bookmarkable `/trends?q=…&product=…&geography=…&year=…` state. Explicit URL
   choices take precedence. Without a geography URL, an available existing saved
   reference province may supply the initial default; otherwise use Canada.
   Explorer changes do not overwrite flyer filters, personal product mappings or
   the shared reference preference. Browser Back/Forward restores the submitted
   search and selection. Preserve the existing Browse destination independently.
4. Show the selected series' published basis, exact selected geography and type,
   latest available usable observation with its own month, dataset coverage,
   release/import context and source flags. If that price predates the dataset's
   latest month, say so. No automatic geographic fallback: missing Ontario data
   stays missing rather than joining a Canadian value into the Ontario line.
   Geography choices come from retained source rows and label cities explicitly.
5. Show the shared annual chart and monthly table for the selected series and
   geography through the latest imported reference month, independently of flyer
   dates or matcher availability. Start at the latest available year. Keep gaps,
   missing/flagged explanations and future-month labels. Default to published
   package units; reuse established kg/lb conversion for compatible mass series.
   Unknown numeric bases remain inspectable as source values with their original
   label, without inventing a canonical conversion. No flyer line appears unless
   a flyer price was explicitly supplied by an existing chart consumer.
6. Keep methodological context, full original labels, source table/licence links
   and attribution accessible. For raw observations show source attribution;
   identify conversions as calculated. Source quality flags are not matcher
   confidence scores. Any existing flyer comparison continues to display its
   actual match confidence, basis, region and reference month. Do not add an
   invented high-confidence badge to an unmatched source series.
7. Include loading, empty catalog/search, missing series/geography, unavailable
   source and retry states. Keep errors beside the affected task. A missing or
   emptied StatCan dataset links to existing Manage data; opening the explorer
   never starts a refresh. Cancel superseded requests, clear stale series output
   during selection changes, and revalidate on focus/source-change notifications.

### Additive access and API design

Add a source-only read-only connection helper in `lib/db.ts`, used by a new
`lib/statscan.ts` query module. It resolves `STATSCAN_DB` using existing path rules,
sets a busy timeout/query-only mode, validates required source tables and reopens
when the configured file or inode changes. Node never initializes or migrates a
source. Existing flyer/benchmark connections and per-item APIs stay supported.

Proposed new Node-runtime GET routes, with explicit no-store responses:

| Route | Request | Response responsibilities |
| --- | --- | --- |
| `/api/statscan/products` | `q` up to 100 characters; `limit` default 25/max 100; nonnegative bounded `offset` | Stable ordered product page, total, retained geographies and source generation/reference coverage |
| `/api/statscan/products/[id]` | Validated table-scoped product ID and existing `geography` ID | Source product/basis, exact geography, complete selected-series history, latest usable value, per-observation flags/reasons and source metadata |

Use typed response contracts shared with the UI, bound SQL values and escaped
literal LIKE searches. Return 400 for malformed identifiers/parameters, 404 for
unknown source members, and 503 for an unavailable/incompatible source. A valid
empty dataset is an empty state, not fabricated prices. Return both raw source
values and nullable canonical prices, preserving status, symbol, termination,
comparable/reason, vector/coordinate and reference month. Unusable observations
stay in the values table but cannot become plotted numeric prices. Cautionary
estimates retain their warning. Read response rows and provenance in one source
transaction; use generation metadata to prevent mixing catalog/detail releases.

No source schema, pipeline, matcher or external schedule changes are necessary.
No new dependency or personal preference key is planned. Catalog search is
bounded server-side; history is fetched only for the selected product/geography.

### Consistent user-action design

Review Browse, item detail/editor, Watchlist, Settings, Manage data and the new
explorer against this shared pattern; revise affected controls in one focused
pass while preserving established behavior:

| Intent | Consistent presentation and behavior |
| --- | --- |
| Navigate | Real labelled links with current-page indication; retain item-editor hash destinations and Browse context |
| Perform/submit | Shared button styles, explicit verbs, correct button types; primary teal for the main task, neutral secondary actions |
| Show/hide supporting content | Native `details`/`summary`, stable descriptive title and visible Show/Hide state; one focusable trigger, no nested buttons |
| Select/filter | Native selects, checkboxes or existing pressed buttons as appropriate; visible selected state plus semantic state, independent of color |
| Save automatically | Existing discrete/debounced saves with Saving/Saved/error feedback; no new redundant Save action |
| Save explicitly | Preserve Save price/Save name and their validation; no automatic conversion into autosave |
| Remove/delete | Shared danger styling for destructive actions, preserved preview/confirmation and Cancel; keep Watchlist Undo |
| Load more/page | Show more/Previous/Next remain pagination actions, rather than show/hide disclosures |

Extract a small reusable disclosure-title treatment or shared style so visible
Show/Hide is available beyond Manage data. Native expanded state remains
accessible; decorative state text must not duplicate announcements. Keep info
tips and group-creation/editor workflows distinct where their content calls for
specific labels. Give affected controls consistent focus, hover, disabled/busy
and approximately 44 px touch targets, including selects and compact text actions.
Do not turn entire cards into competing click targets or rely on hover alone.

### Ordered implementation and acceptance gates

| Next phase | Work | Acceptance |
| --- | --- | --- |
| 3 | Independent StatCan DAL, typed contracts and GET routes | Works with no flyer or matcher DB; read-only behavior, input bounds, literal search, package variants, exact geography, empty/missing/flagged observations, and atomic replacement verified offline |
| 4 | Price trends page and shared chart additions | Search → choose series → region/year/month/table works by keyboard/touch; URL reload and Back/Forward restore state; superseded requests cannot display old data; source unit and provenance remain clear |
| 5 | Shared controls, disclosure and navigation revision | Consistent action patterns on all affected pages; native semantics and focus return; preserved editing saves, filter toggles, Watchlist, deletion confirmations and browsing context |
| 6 | Documentation and final verification | Update README and this log; relevant Node/browser tests, types, lint, format and isolated production build pass; record measured results and unresolved limits |

Use temporary SQLite fixtures with missing months, cautionary/unusable flags,
package variants, city geography and absent flyer/matcher sources. Add focused
Node/API tests and end-to-end explorer flows, including zero results, unavailable
source/retry, generation replacement, direct URLs and focus/state transitions.
Run existing affected search/chart/editor/watchlist/data-management/navigation
browser coverage. Check 320/390/768/1280 px for overflow, labelled touch targets,
sticky navigation, readable tables, keyboard operation and screenshot review.
Measure selected-series query plans and response timings after implementation;
responsive reads without per-product queries are an acceptance target, not a
measured new endpoint result today. Existing flyer tests protect additive behavior.

### Checkpoint verification and limits

- `npm test`: **59/59 pass**, using isolated fixture databases.
- `npm run typecheck`: **pass**.
- Real source inspection was read-only; no live ingest, database deletion,
  correction, schedule change, publication or dependency installation occurred.
- Browser rendering and control geometry have **not** been reverified for this
  checkpoint. UI findings above are code findings; responsive/browser checks and
  the new endpoint's performance remain implementation acceptance work.
- This checkpoint changes documentation only. The proposed routes/components,
  independent connection and interaction revisions do **not** exist yet.
  Resume at Phase 3 after user authorization, as required by `AGENTS.md`.

### Authorized delivery and verification

The user authorized implementation after the checkpoint. Delivered locally:

- **Phase 3:** independent read-only StatCan connection, schema-contract checks,
  replacement reconnection, parameterized catalog search and selected-series GET
  endpoints. Transactions bind each response's observations and provenance to
  one source snapshot. No flyer/matcher file is required. Unknown/missing source
  members, malformed parameters, empty sources and unavailable files have
  separate responses. Both success and failure responses explicitly use no-store.
- **Phase 4:** `/trends`, navigation/welcome/item-comparison entry points, submitted
  product/package search, paged results, selected state, exact geography including
  city labels, URL search/product/geography/year/page state and saved-province
  default without preference writes. Selected series show their own latest
  available date, published basis, source flags, annual chart and monthly table.
  Source values are retained even where flags prevent numeric plotting. Shared
  charts accept an optional controlled year and release boundary; null flyer
  prices have no dashed flyer line or misleading accessible description. A
  series with no usable values now initially inspects its latest recorded month
  rather than January. Unit choices stay with the selected product/geography.
  Source generation mismatches and superseded responses cannot display stale
  series values. Focus, dataset notifications and minute polling revalidate data.
- **Phase 5:** reusable `DisclosureTitle` supplies visible Show/Hide hints while
  native summaries own keyboard/expanded state. Applied to supporting panels
  across Browse, details, Watchlist, Settings, welcome and Manage data. Dedicated
  info tips, group creation and the deep-linked editor keep their established
  behavior. Shared selects, text actions, monthly controls and data-delete
  actions have 44 px minimum targets. Destructive confirmations/group deletion
  share a danger style. Existing explicit/automatic saves, previews, cancellation
  and Undo are retained. Navigation accommodates Price trends on narrow screens;
  measured header height drives sticky/scroll offsets.
- **Phase 6:** README documents the explorer, source semantics, navigation and
  additive API. No dependencies, migrations, source writes, ingestion invocations,
  external schedules, shared price seeds or personal preference formats changed.

Validation:

- **63/63 Node tests pass**, including four new source/API scenarios covering
  independent source access, bounded/literal/multiword/package search, stable
  pagination, source evidence and quality flags, exact geography, missing data,
  no-store errors, read-only enforcement, atomic replacement and empty sources.
- **71 distinct affected browser scenarios passed across runs.** The broad run
  passed 70/71 and exposed the all-withheld-month default described above; after
  that correction and final touch-target refinements, **29/29 final focused
  browser checks pass**, including all eight new explorer scenarios. Coverage
  includes 320/390/768/1280 px, keyboard/month/year/unit controls, source values,
  city labels, paging, retries, stale-generation/superseded requests, URL reload
  and Back, saved-province defaults and unchanged flyer context. Existing flyer
  search, chart conversion, editor/autosave, Watchlist, refresh, onboarding and
  data-manager flows passed. Initial new-test selectors also needed scoping to
  main because Next supplies its own alert announcer; an expectation was corrected
  to explicitly save the province rather than assume a URL rewrites preferences.
- TypeScript, ESLint, repository Prettier and whitespace checks pass. Production
  `NEXT_DIST_DIR=.next-build/statscan-verified npm run build -- --webpack` passes,
  including TypeScript and both new routes. Used the repository's previously
  verified webpack fallback rather than revisiting its documented Turbopack
  sandbox restriction. Build-added temporary tsconfig include paths were removed.
- Read-only production browser smoke checks used the real **110-product,
  142,740-observation** source, a temporary personal DB, and isolated loopback
  preview. At **320/390/1280 px**, Ontario Apples showed the actual **$4.54/kg,
  September 2026** source value, with no horizontal overflow or page exceptions.
  Explicit Whitehorse selection displayed a city series. Reviewed phone/desktop
  fixture and real-data screenshots; owned previews were stopped afterward.

Performance: actual source, one warm-up discarded and 20 sequential in-process
GET handler calls per route, including queries and JSON/body consumption. This
**excludes HTTP/network and browser rendering**, and is not a production-host SLA:

| New handler | Median / nearest-rank p95 |
| --- | --- |
| Catalog, default page | 8.80 / 9.53 ms |
| Catalog, apples search | 8.62 / 9.06 ms |
| Selected product/geography history | 8.79 / 9.27 ms |

EXPLAIN selects `prices_geo_product_month (geography_id=? AND product_id=?)` for
history. Catalog and history each execute a bounded group of SQL statements;
there are no per-result requests or queries. Existing flyer endpoint timings and
matching coverage/precision were not remeasured because their logic is unchanged.

Limits/deviations: this explorer covers imported table 18-10-0245-01, not a general
StatCan search engine. Descriptive price history is not an inflation calculation;
no cross-region substitution or new match confidence is invented. Searches match
literal English source words and sizes, without inferred translations/synonyms.
Unit display choices are temporary UI state; query/selection/year/page are in the
URL. Browser tests use temporary fixtures, including destructive management checks;
no live source refresh, deletion, correction, commit or deployment was performed.
The user's pre-existing working-tree changes remain intact.

## 21. Duplicate offers from republished flyers — November 16, 2026

The user requested investigation and a fix for carrot items **98366** and
**87815**. This is a flyer browsing correction, separate from benchmark matching.
Read-only inspection found Green Fresh Supermarket's November 6–12 edition
published under source flyer IDs **8221595** and **8224633**, with source item IDs
**1052703657** and **1053396858**. Both have the same name, $2.97 price, dates,
page coordinates and offer payload apart from publication IDs and the image URL.
The November 12 Eastern expiry is stored as November 13 04:59:59 UTC. Existing
ingestion correctly retains each source identity; the read layer previously
displayed both. This was not caused by repeating an unchanged ingest.

Implemented a common read-only visible-offer relation before list filtering,
facets, pagination, archive month/week counts, similar-offer queries and planner
search limits. Candidate publications must share merchant, flyer name/type,
flyer dates and their complete location set. Offers must also have identical
stored product/price/quantity facts, effective dates and source payload, including
page placement and unknown offer conditions. Only source IDs and image delivery
fields are ignored. Missing placement, invalid payloads and incomplete dates
keep separate records. A corrected row takes precedence when its effective
price/category agrees; conflicting corrections stay separate. Item 87815 has an
existing $2.97 shared correction, so it remains the visible representative.

Individual item, saved planner and cart lookups still resolve both original IDs.
No source rows, schemas, ingestion commands, jobs, benchmarks, personal records
or correction seeds were changed. Manage data still reports retained source
counts. The disposable response-cache prefix advances to prevent old duplicate
results being restored after loading the new code. Source connection identity
also advances so a running development server registers the new SQL function.

Measured checks:

- `npm test`: **69/69 pass**, including six new duplicate regression tests.
  Covered current/weekly/archived browsing, totals/facets, pagination, planner
  results, saved IDs, read-only enforcement, correction priority/conflicts,
  differing quantity/price/terms/position/date/store/edition/location, malformed
  evidence and JSON key order.
- `npm run typecheck`, targeted ESLint and Prettier checks: **pass**.
- Running local app's read-only `/api/items` request for the supplied postal code,
  Ontario and the expired carrots: **one result**, item **87815**, **$2.97**;
  category/store/storage/comparison facets each count one. Both supplied item
  pages return **HTTP 200**.
- Current database has **14,417** retained source items. The visible relation has
  **14,291** rows; the 126 suppressed copies remain stored and directly addressable.

Performance investigation: an initial approach ranked all offers and measured
roughly 330 ms for current browsing and 666 ms for archives. Restricting detailed
payload comparison to editions with multiple publications reduced that work to
817 candidate source items across four edition groups. The final measurement
below uses synchronous DAL calls, one warm-up and 20 sequential samples per mode,
on the same database/host. Baseline bypasses only duplicate suppression in SQL;
these are not HTTP or production build measurements.

| Query | Baseline median / p95 | Fixed median / p95 |
| --- | --- | --- |
| Current, limit 48 | 173 / 186 ms | 187 / 191 ms |
| Archived exact carrot search, K1N7K8 / ON | 202 / 221 ms | 244 / 249 ms |
| Archived, limit 48 | 211 / 219 ms | 251 / 255 ms |

The old <100 ms target is not met by either baseline or final measurements on
this dataset/revision. Measured added median cost is 14 ms for ordinary browsing
and 40–42 ms for archives, which run additional unfiltered metadata queries.
No ingestion or matcher refresh, live deletion, commit or deployment was run.

## 22. Not Expired filter — November 16, 2026

Added the requested **Not Expired** switch under Filters → Show only, with a
removable active-filter chip. The additive `not_expired=1` parameter is retained
in URLs and saved preferences and cleared by the existing reset action. The
server applies `valid_to >= datetime('now')` using effective item/flyer expiry,
before pagination, facets and filtered archive-week summaries. Expiry uses the
stored UTC timestamp, so an Eastern end-of-day offer remains included until its
actual expiry. Unknown expiry dates are excluded; upcoming offers remain included
within the selected period. Selecting it in Previous flyers yields no expired
results. Existing API defaults and source records remain unchanged.

Extended offline history regression checks for ended, upcoming and undated offers,
facet/total agreement, archived filtering, default parsing and saved preferences.
Validation: `npm test` **69/69 pass**; TypeScript, targeted ESLint, Prettier and
`git diff --check` **pass**. No live ingestion, source edits or deployment.

## 23. Navigation stalls and focus revalidation — November 16, 2026

Investigated the reported stuck development “Rendering…” indicator and focus
requests. No mousemove listener triggers these requests. Personal-data, dataset
status and flyer hooks all independently listen for window focus. Browse called
`useDatasetRefresh()` without using its returned status, causing full management
history/storage/dependency queries on mount, focus and every 30 seconds. Those
synchronous SQLite queries share the Node event loop with item rendering; the
reported 713 ms status request can therefore delay navigation. Flyer focus also
unconditionally invalidated results and could abort/restart an in-flight request.

An isolated browser against the live app completed three item/back cycles without
page errors, with item navigation taking 869, 1834 and 2333 ms. An indefinite hang
was **not reproduced**; these findings establish unnecessary work and restart
risks, not a proven explanation for every development-indicator stall.

Removed unused management polling from Browse. Settings/Manage data keep their
job polling. Flyer focus/timer checks now skip hidden documents, in-flight loads
and recently fetched data (one minute on Browse, five minutes in suggestions).
Explicit dataset-change events still invalidate immediately. Successful responses
remain visible during ordinary fresh focus events; stale revalidation retains
the existing benchmark-verification behavior. Item-list loads have a 15-second
timeout so a stalled request reaches the existing error/retry UI. Personal-data
focus checks continue to synchronize saved changes, with their existing timeout
and in-flight deduplication. No source refresh, database edits or schedule changes.

Validation: 69 offline tests, TypeScript and targeted ESLint pass. Added browser
coverage for repeated focus during a held response, fresh/stale focus, explicit
updates, zero Browse management requests, repeated item/back navigation, retained
query state and page errors. Existing focus tests use an elapsed freshness window.
The navigation and flyer-search browser suites pass **8/8** checks.
The targeted external-source-change browser regression also passes (**1/1**).

## 24. Reference clarity and consistent autosave — November 16, 2026

Authorized by the request to revise Comparison, remove Save price and review
save feedback throughout the app. Existing comparison identity was a small
display-name line; price saving was manual, category/reference edits automatic,
and group rename required Save name. Personal persistence already centralized
pending/error/conflict state but showed no acknowledged-success confirmation.

Added a shared selected-reference card in the main comparison and Comparison
editor: full original StatCan label, published unit, actual observation geography,
reference month, native published monthly value and relationship. Missing values
are explicit; promotional-price methodology and existing confidence, attribution,
fallback and calculation information remain. Change comparison opens that tab.
Reviewed the mobile screenshot at 390 px and browser checks cover 390/1280 px.

Price edits debounce 600 ms and flush on blur/Enter, retain validation and
expected-value conflict protection, time out writes after 15 seconds, and keep
failed drafts visible with Retry save / Reload price. Restore source price stays
explicit. No new source correction is written for an unchanged numeric price.
Tokens remain transient and required under the existing server authorization.
Success wording is Saved / Source price restored. Removed the price/category
“for everyone” notifications. Group names also autosave with validation and
retain focused input while typing; new-group creation remains an explicit action.

Shared SaveFeedback provides polite pending/success status and assertive errors.
Global profile feedback shows Saving… then Saved for 3.5 seconds only when a
pending write has been acknowledged without error. Comparison feedback observes
that same pending/error state. Existing persistent conflict/retry/export controls
remain. Refresh, import, delete, search submission and source restoration remain
explicit actions, rather than triggering side effects from partially typed forms.
No persistence contracts, source schemas, matching rules or ingestion were changed.

Checks: offline suite **69/69**, TypeScript, targeted ESLint/format checks pass.
Initial price/category/item/watchlist browser checks **17/17** passed. Subsequent
profile/failure/editor checks passed, with one old watchlist text assertion needing
replacement after the confirmation wording changed; its focused rerun is recorded
below. No live source edits, jobs, commit or deployment were performed by this work.
Final focused rerun: **5/5 pass**, including invalid input without a write,
autosave/restoration across views, token rejection and updated watchlist pricing.
The intervening broader run passed **23/24** with the sole failure being that
outdated assertion, now corrected and verified.

## 25. Reference selection render loop — November 16, 2026

Reproduced the user's exact Maximum update depth exceeded error in an isolated
browser before fixing it. Choosing a volume reference for a mass-priced flyer
triggered the saved-choice restoration effect at `setAssumed`. Restoration
treated an empty quantity / null calculated price as unfinished work, rearming
autosave. Unit normalization and restoration of that autosave's own data then
repeatedly changed local state. A legitimate not-comparable result was mistaken
for a missing calculation cache.

The editor now restores only initial/external changes, without replaying its own
autosaves. External changes clear the local-write marker. Only a null benchmark
cache triggers reconstruction; a stored benchmark whose price is null remains a
completed not-comparable decision. Autosave waits for quantity-unit normalization
to settle, and unknown canonical units do not cause arbitrary unit changes.
Aborted lookup responses cannot replace the current reference selection.
Source quantities, comparison eligibility and saved-choice contracts are unchanged.

Reviewed the existing pricing/choice/unit tests and browser editor tests. The
helper tests covered incompatible-unit calculations but did not mount the React
effects, while existing browser fixtures only offered one compatible mass series.
Added four browser regressions for volume, count, unknown units and missing values.
They check selection, exactly one persistence request, no page errors, reload
without another save, responsive reference search and switching back to a
compatible reference. A mocked catalog extends the offline fixture; no live
source data is edited.

Measured results: baseline volume regression reproduced the exact React error;
after fixing, **11/11** combined selection/editor/price browser checks passed.
The final expanded regression suite passes **4/4**. Existing offline suite
**69/69**, TypeScript, targeted ESLint, Prettier and diff whitespace checks pass.
No production database writes, ingestion, schedule edits, commit or deployment.

## 26. Duplicate save confirmation and default flyer-price visibility

Investigated item 99817 read-only: its stored offer is $3.99, with a legacy mass
calculation from the 1 lb wording in the combined avocado/lime listing. A fresh
browser has no automatic reference selected; this does not reproduce the user's
personal reference choices. Selecting an incompatible reference can leave the
calculated flyer unit price null even when the stated offer price is available.
The comparison card incorrectly displayed that null calculation as Unavailable.
It now retains the stated flyer price when normalization is unavailable and
keeps the existing incompatibility/quantity explanation. No incompatible unit
conversion, quantity assumption or invented monthly reference is introduced.

Removed editor-level Saved confirmations; profile writes and successful shared
price/category writes use the single app-wide confirmation. Local validation,
errors and explicit source-restoration notices remain. Browser regressions now
assert exactly one Saved and a visible stated price for incompatible/unknown
reference units and missing comparable values. Existing confirmation assertions
were updated to the shared feedback location. Live source facts were not edited.
Validation: **11/11** reference/price/category browser checks, **69/69** offline
tests, TypeScript, targeted ESLint and whitespace checks pass.

## 27. Additional StatCan dollar-price references — November 16, 2026

### Phases 1–2 checkpoint and clarified scope

The user requested investigation and a plan before integrating
[table 18-10-0004-03](https://www150.statcan.gc.ca/t1/tbl1/en/tv.action?pid=1810000403)
alongside the existing source to obtain more product references, particularly
berries. During investigation the user explicitly chose **actual average dollar
prices only**, excluding CPI trend context, and **StatCan sources only**,
excluding other Canadian public datasets. These answers govern the recommendation.
This section is a reviewable plan, not authorization to implement it.

Read README, the working plan/guideline, source migrations and Python
fetch/parse/validate/normalize/load stages, configuration, matcher normalization
and scoring, curated mappings, source-only DAL/contracts, per-item lookup and
dataset registry. Inspected the configured local source databases using SQLite
`mode=ro` and `query_only`. Public WDS requests retrieved metadata and a small
CPI sample into temporary storage only; no pipeline refresh or matcher build ran.

### Verified source findings

| Source | What it supplies | Decision for the clarified goal |
| --- | --- | --- |
| 18-10-0004-03, supplied URL | Food CPI percentage changes; an alternative view of parent cube 18100004 / table 18-10-0004-01 | Valid official dataset, unsuitable as an average dollar-price source; do not integrate |
| 18-10-0245-01, existing source | Monthly retail averages in Canadian dollars, with product/package units | Keep as the current benchmark source |
| 18-10-0245-02, Food view | Food selection from the same 18100245 cube | Adds no new source products or observations to the full-table import |
| 18-10-0002-01, predecessor | National historical retail dollar prices, January 1995–February 2022 | Potential separately labelled historical work, not an ongoing source or a berry-coverage solution |

The supplied table and its
[parent](https://www150.statcan.gc.ca/t1/tbl1/en/tv.action?pid=1810000401)
are index data. Parent metadata has 359 product/group members and 30 geography
members across all subjects; these counts do not mean 359 additional food prices
or universal regional availability. Its berry member is **375**, “Berries
(including cherries) (202304=100)”, a category under fresh fruit. It is not a
separate blueberry, raspberry or package-price series. A public WDS request for
Canada, coordinate `2.375.0.0.0.0.0.0.0.0`, returns an October 2026 index of
**86.2**, not $86.20. The equivalent Ontario coordinate returns no series. Do not
infer regional coverage from the table's overall geography list.

An index or percentage change cannot establish an absolute retail dollar price
without a compatible independent price anchor. Using strawberries, a flyer price,
or an assumed basket price as that anchor would create an estimate, not another
published StatCan average. It is outside the user's clarified scope. Never use
these values for dollar differences, savings sorting, or $/kg history. StatCan's
[2023 basket explanation](https://www.statcan.gc.ca/o1/en/plus/3975-more-delicious-fresh-fruit-and-veggies-published-new-consumer-price-index-basket-less-old)
also identifies the newly detailed berry series as a price index.

The [Food Price Data Hub](https://www.statcan.gc.ca/en/topics-start/food-price)
distinguishes CPI from retail dollar averages and directs the latter to
18-10-0245-01. The
[Food view](https://www150.statcan.gc.ca/t1/tbl1/en/tv.action?pid=1810024502)
links to that same parent cube and full-table download. Targeted official-source
searches and these related sources did not identify an additional current
StatCan retail-average dataset containing blueberries, raspberries or blackberries.
This is a bounded search finding, not proof that no unpublished/custom data exists.

The [predecessor catalogue](https://www150.statcan.gc.ca/n1/en/catalogue/1810000201)
identifies its replacement, and the
[discontinuation notice](https://www150.statcan.gc.ca/n1/en/daily-quotidien/220316/dq220316a-eng.pdf)
states that publication ended after March 16, 2022. WDS metadata confirms 62
product members, one geography (Canada), and last reference month February 2022;
none of its product labels contains berries. Its metadata still says CURRENT,
so that flag alone is not evidence of an actively updated source. Older cuts,
package definitions and methods must not be silently spliced into today's series
or substituted for missing current provincial prices. Historical import is not
included in the recommended next phase.

### Measured local coverage and implementation constraints

The configured `statscan.db` contains **110 products, 13 geographies and 142,740
observations**, January 2017–September 2026. Its recorded release is November 4,
2026. WDS metadata queried during this investigation reports the same 110 members,
142,740 datapoints and reference boundary. Comparing every product member ID and
original label yields **zero missing members, zero extra members and zero label
differences**. This proves catalog completeness against the checked release; it
does not assert a full cell-by-cell revalidation of all prices.

Two berry products already exist and have usable September 2026 observations:

| Source member | Published product | Canada | Ontario |
| --- | --- | ---: | ---: |
| 84 | Strawberries, 454 grams | $5.19 | $4.89 |
| 89 | Frozen strawberries, 600 grams | $5.28 | $5.20 |

These are prices for the stated packages, not per-kilogram values. Fresh/frozen
products stay distinct. Blueberries, raspberries, blackberries and a generic fresh
berry average are absent from this catalog. Refreshing the same release or
loosening matching cannot supply those missing source observations.

Read-only flyer examples distinguish source absence from existing mapping limits:

- Items **86309** (blueberries, 170 g) and **86338** (raspberries, 170 g) have
  mass-price evidence but no corresponding source product. They must remain
  unmatched rather than use strawberries as a proxy.
- Item **95000**, “fraises cultivées en serre PC, 340 g”, has stored mass-price
  evidence but an uncategorized/unknown-storage label and French-only identity.
  The current matcher excludes it. Resolving this needs reviewed category,
  identity and fresh/frozen evidence; a translation alias alone is insufficient.
- Item **95982**, “FRAISES DE SERRE | HOTHOUSE STRAWBERRIES”, produces a strawberry
  identity suggestion but lacks a comparable stored quantity. An additional
  source table would not resolve that missing denominator.
- Normalization currently produces `strawberrie` for “Strawberries” and
  `strawberry` for “Strawberry”. A narrow identity correction is possible, but
  requires negative cases for cakes, jam, milk, powders and supplements because
  some such items already have misleading ingest categories.

These are raw retained source examples and in-memory matcher probes, including
past/repeated offers. They are not counts of unique current products, an audit of
personal choices, or verification that a given result appears in the live UI.
A broad berry-word sample also found inappropriate candidate suggestions such
as cranberry-almond tart to almonds; precision safeguards must precede any
coverage expansion. No shared seed, classification or match was changed.

The existing importer is intentionally table-specific: ZIP member names are
`18100245.csv` and its metadata CSV; parsing requires `Products`; validation
requires `UOM=Dollars`; product/geography IDs and natural keys are table-scoped.
Merely changing `STATSCAN_SOURCE_URL` would fail validation and would not create
a safe second-source integration. Source contracts, personal mappings, lookup
URLs and benchmark generations also currently assume this one price catalog.
Do not weaken these checks to accept CPI.

### Proposed next phase and acceptance gates

Recommendation: **do not implement the supplied-table overlay**. Within the
clarified scope, no additional current dollar-price source has passed verification.
The viable next phase is improving use of existing valid references, subject to
user authorization and with no promise of additional source product types.

| Phase | Proposed work | Acceptance gate |
| --- | --- | --- |
| 3 | Audit source-backed gaps across retained/current flyer products; separate missing source, identity/category, quantity, and observation/region failures | Reviewable examples and distinct denominators; no treating repeated offers as added source products |
| 4 | Apply only independently reviewed identity/translation mappings and narrowly justified eligibility fixes; add decisive prepared-food/non-food exclusions before broadening berry identities | Hand-labelled positives and negatives; preserve fresh/frozen, units, conditional/ambiguous-quantity and quality gates; no false positive in the expanded golden set |
| 5 | Make genuine source coverage and absence clear in existing reference search/lookup; explain unavailable blueberry/raspberry references | Existing product IDs, URLs, API fields, saved personal choices, geography/month behavior and Back remain compatible; no automatic strawberry fallback |
| 6 | Verify and document any authorized changes, then run the existing matcher only if that phase is authorized | Relevant offline Python/Node/browser checks pass; record measured before/after matched and comparable coverage separately; report limits without a minimum coverage target |

No source-schema change or new dataset DB is needed for that scope. Curated
mappings remain version-controlled; shared/source classifications are not silently
rewritten. The matcher remains the only writer of derived comparisons; source
connections stay read-only in Node and refresh/matching stay in protected workers.
Existing flyer ingestion, external schedules, saved preferences and quantities
remain intact. Benchmarks retain basis, confidence, region, month and attribution.
Monthly averages include promotions and changing product mix; historical values
must not be described as regular-only prices or pure inflation measurements.

If a genuinely additional StatCan dollar-retail source is later identified,
return to a source-specific checkpoint first: verify new product/region/month
coverage, currency, package definitions, methodology, flags, revisions, cadence
and licence. Design an independent source-owned store and namespaced
table/member/geography identities, with additive DAL/API contracts and explicit
source selection. Preserve current IDs and personal mappings; never merge on
bare member IDs or cleaned names. Require offline replay, idempotence, atomic
publication, source-failure isolation and generation invalidation before enabling
the source. Do not build speculative multi-source infrastructure now.

### Checkpoint verification and limits

- `npm test`: **69/69 pass**.
- `.venv/bin/python -m pytest -q tests/test_pipeline.py`: **47/47 pass**.
- Public WDS `getCubeMetadata` requests checked products 18100245, 18100004 and
  18100002. `getDataFromCubePidCoordAndLatestNPeriods` checked the national berry
  index and absence of the Ontario equivalent. Request/response semantics are in
  the [official WDS guide](https://www.statcan.gc.ca/en/developers/wds/user-guide).
- No application code, schema, source data, personal records, curated mappings,
  jobs or schedules were changed. Only this planning document is edited.
- No UI/build/performance result is claimed for this investigation. Automated
  checks use isolated fixtures; public research requests are not network tests.
  There is no measured increase in reference products or match coverage.
- Implementation remains at the requested Phases 1–2 checkpoint. The original
  dataset-integration proposal is rejected on verified semantics; the replacement
  plan requires authorization before work proceeds.

## 28. Personal custom price references and reference removal — November 16, 2026

### Phase 1: investigation and scope

The user explicitly dropped additional-source research and requested creating,
editing and deleting manual average prices per unit, clearly distinguishing
Statistics Canada from Custom sources, and removing an existing item reference.
Interpret custom values as personal, reusable reference estimates in the existing
cookie-scoped profile, rather than shared published statistics. No external data
service, ingestion change or source-schema change is needed.

Reviewed the existing source/benchmark plan and contracts, comparison editor,
selected-reference display, tile badge, saved choices and personal-data validation.
Consulted the installed Next.js client-component guide. Current findings:

- `user.db` already owns profile-scoped versioned records with validation,
  conflict detection, export/restore and cross-tab updates. Its key allowlist
  currently accepts filters, geography, shopping plans and item choices only.
- Personal choices retain product ID, pricing basis, source generation and a
  calculated benchmark cache. These currently assume StatCan products; custom
  prices must not be invalidated by an unrelated StatCan release or outage.
- `ReferenceSelection`, `BenchmarkBadge` and comparison copy hardcode StatCan
  attribution. Custom estimates must never inherit this attribution, published
  month/geography, confidence or promotional-price methodology.
- A no-reference choice already exists inside reference search. It is obscure
  and its save path requires a successful StatCan lookup. Resetting a choice
  restores the automatic suggestion, which is different from removing it.
- The source explorer is explicitly StatCan-only. Keep its URLs and dataset
  semantics intact; custom references need a separately labelled library.
- Existing source quantities, missing/dimension-incompatible comparisons and
  recent render-loop safeguards must remain supported.

### Phase 2: proposed behavior and additive design

1. Add a **Custom references** library linked from Settings and accessible from
   **Edit item → Comparison**. Support search, create, edit and delete, and reuse
   a saved entry on several flyer items. Required fields: product/reference name,
   positive finite CAD amount, quantity and unit. Support the existing mass,
   volume and count units, including kg/lb/100 g, L/100 mL, each and dozen.
   Optional fields: reference date, area description and notes describing where
   the estimate came from. State **Custom · Your estimate** beside every custom
   reference. Do not require a fictitious StatCan geography or reference month.
2. In Comparison, offer clearly identified **Statistics Canada** and **Custom**
   sources. Choosing a custom reference uses its actual unit basis and the same
   dimension-aware flyer conversion. Show the entered amount/unit, calculated
   difference, notes/date when provided, and a clear approximate-reference label.
   Missing flyer quantities retain the existing correction workflow. Never assume
   density or convert mass to count. A custom value is a point estimate: do not
   fabricate monthly observations or a published-history chart.
3. Expose **Remove reference** directly whenever a reference is selected. Persist
   an explicit no-reference choice, even if an automatic match exists, and allow
   removal with StatCan unavailable. Keep **Reset to suggested reference** as a
   separate action. Removal survives reload, reference refresh and back navigation
   for the same listing evidence. It does not delete a reusable custom entry.
4. Editing a library entry updates every item using that entry. Deleting it asks
   for confirmation and explains that linked items lose that custom reference;
   linked choices must not silently revert to an automatic reference or keep a
   stale cached amount. Retain explicit unavailable/removed selection state until
   the user chooses another reference or resets to the suggestion.
5. Store library entries under a new allowlisted personal-record prefix, with
   stable UUIDs and bounded field lengths/counts. Validate on the server as well
   as in the form. Reuse existing record revision/conflict handling and save/error
   feedback; include the new keys in export/restore. No new SQLite schema is
   needed. Keep records private to the current profile.
6. Extend item choices additively with an explicit source discriminator and custom
   reference ID. Legacy records default to StatCan. Derive custom comparisons from
   the latest saved entry and current flyer evidence rather than trusting cached
   prices; guard deleted entries and pending/conflicted saves. Use a shared
   resolver for tiles and detail so edit/delete/removal behavior agrees across
   views. Preserve personal quantity choices and the existing item evidence keys.
7. Audit every comparison consumer for provenance: badges, reference selection,
   price cards, breakdowns and saved displays. Label StatCan observations
   **Statistics Canada** and custom observations **Custom · Your estimate**.
   Show custom source notes as user-entered text, not independently verified
   provenance. Keep the existing shared API comparison filters/sorting semantics;
   explain that personal references affect personal display, as today.

### Ordered implementation and acceptance gates

| Phase | Work | Acceptance |
| --- | --- | --- |
| 3 | Typed custom records, validation, personal persistence and shared calculation/selection resolver | Positive finite bounded input; exact kg/lb conversions; dimension guards; legacy choices, export/restore and profile isolation preserved |
| 4 | Reusable library and item source selector; direct removal/reset | Create/edit/select/delete works; linked items follow edits/deletions; explicit removal survives reload and works without StatCan |
| 5 | All consumer labels, freshness and missing-reference behavior | No custom value labelled StatCan; no invented history; source refresh cannot erase custom values; tiles/detail agree; no render loop or duplicate autosaves |
| 6 | Regression checks and documentation | Relevant offline Node and browser scenarios, types, lint/format and production build pass; record measured results and limitations here |

Meaningful checks must cover custom $/kg ↔ $/lb calculations; volume/count
compatibility; invalid/zero/nonfinite input; cross-profile separation; optimistic
conflicts; shared entry edits/deletions on multiple items; no-reference versus
reset; StatCan absent/refreshed; profile export/restore; source attribution;
saved quantity preservation; mobile/keyboard operation and item→Back behavior.
Tests use isolated fixtures. No live corrections, source refresh, matcher build,
database deletion or external schedule changes are needed for implementation.

Checkpoint status: documentation only; application code and databases remain
unchanged. No new implementation tests or UI verification are claimed. This
checkpoint is presented before implementation as required by AGENTS.md; proceed
with Phase 3 after authorization.

### Authorized delivery

The user approved this plan. Implemented a personal Custom references library in
Settings and the item Comparison editor, with search, explicit create/edit saves,
validated CAD amount/quantity/units, optional date/area/source notes and confirmed
deletion. Item selection is immediate and uses existing profile save feedback.
Reference cards, tile badges and legacy cart displays distinguish Custom from
Statistics Canada. Custom values have no synthetic monthly history or StatCan
attribution; their displayed comparisons are calculated from the current entry.

Direct Remove reference persists an explicit empty choice independently of source
availability. Reset to suggested reference remains separate. Deleted custom IDs
stay selected as unavailable until the user removes/replaces/resets them, so old
cached amounts and automatic suggestions cannot reappear silently. Editing one
entry updates all linked items. Source outages and unrelated StatCan generations
do not invalidate custom values. Existing conversion/quantity guards and assumed
price/conditional-offer labels remain applicable.

Design adjustment: the bounded library (100 entries) uses one atomic versioned
personal record, `flyer:custom-references:v1`, rather than one record per entry.
Stable custom IDs still identify item selections. This fits the existing profile
API/export/restore and detects concurrent catalog writes without new SQLite
tables or multi-record deletion transactions. Stale open edit drafts are rejected
when their reference changed or disappeared. Legacy choices retain their default
StatCan semantics; new records add an optional source discriminator. Existing
shared comparison filters/sorts continue to use their original source results.

No source database/schema, ingestion, worker, external schedule or shared curated
mapping was changed. Tests use isolated source and personal fixtures. No live
custom records were created and no deployment or commit was performed.

### Verification

- Offline Node suite: **72/72 pass**, including validation at the personal API
  boundary, exact lb/kg conversion, volume/count incompatibility, missing-quantity
  handling, current-value recalculation, deleted references, profile isolation,
  persisted reopen, stable-ID restore and stale-write rejection.
- Browser checks: initial existing reference-selection suite **4/4 pass**;
  price/editor/reference combined run passed 11/14, with two new tile selectors
  requiring correction and one existing editor test exposing a missing reference-
  cleared notice. Both fixes were verified. Final custom/editor combined run
  **6/6 pass**, and expanded custom-library checks **3/3 pass**, including phone
  and desktop create/edit/select/remove/delete, unavailable StatCan, reload,
  tile source/amount, reuse on two items, linked edit/deletion and resetting to
  the automatic suggestion. No React page exceptions occurred in these flows.
- Final Node suite **72/72**, typecheck, ESLint, repository formatting and
  `git diff --check` pass. Final isolated production webpack build passes,
  including TypeScript. Build-added temporary tsconfig paths were removed.
- Screenshot inspection at 390 px found the generic `grid` class inherited the
  product grid's two-column layout. Scoped custom-form layout replaces that class;
  the final form and deletion states are reviewed at phone/desktop widths.
  The final custom-library rerun passes **3/3**, including linked items and reset.
  A dedicated automatic-reference removal check passes **1/1** with the StatCan
  lookup returning 503, including persisted removal after reload.
- The initial sandbox browser launch could not bind loopback. The same offline
  checks ran with approved local execution. No network data was used by tests.

Limits: estimates are personal to the cookie profile, without statistical sample
size or population-accuracy claims. Optional dates are entered by the user, not
publication dates. No custom time-series editor or shared-server benchmark sort
is introduced. Existing personal-data conflict/recovery and cookie-loss limits
still apply. Source-product coverage itself is unchanged.

## 29. Dedicated custom-reference page and compact selection — November 16, 2026

User-authorized navigation/presentation follow-up to section 28. Inspection found
custom selection hidden behind a disclosure containing the whole management form,
and change/remove actions repeated in the main panel, editor and search results.
Implement `/references` for management, linked from Settings and the item picker.
Show explicit Statistics Canada / Custom choices in the picker without changing a
saved selection merely by switching sources. Use one aligned Change/Remove row,
neutral/teal navigation and muted red removal, compact consistently sized controls,
and concise Edit/Delete labels with descriptive accessible names on library rows.
Preserve private storage, conversions, deletion confirmation, item/back context and
source attribution. This is an authorized UI revision, not a new pipeline phase.
Validate creation/selection/edit/deletion on the new route, source switching,
removal/reset, keyboard/mobile layout, offline tests and a production build.

Delivered `/references`, linked from Settings and the product Comparison picker.
The library has concise Edit/Delete actions with descriptive accessible names,
teal primary actions, muted red destructive actions and retained confirmation.
Forms focus their first field on opening. Product management links retain the
item URL/query and return directly to the Comparison tab through an additive
`#edit-reference` destination. Only local item return URLs are accepted.

The product editor now shows Statistics Canada and Custom source buttons directly;
switching the picker source does not modify the saved reference. Custom search
lists saved estimates and provides management/create links for empty states.
StatCan search remains keyboard operable and can load its catalog while a custom
reference stays selected. Change/Choose reference and Remove reference appear
once together in a compact aligned toolbar; duplicate editor/search/empty-state
actions were removed. Colors distinguish navigation from removal, retaining
44 px touch targets. Private data contracts and calculations are unchanged.

Verification: **72/72 Node tests**, typecheck, ESLint and repository formatting
pass. New phone/desktop management/picker/return/source-switching/removal checks
pass **3/3**. An initial 26-test browse/editor/reference run passed 21 and exposed
a focus regression plus outdated persistence assertions. Source selection now
explicitly focuses its search. Quantity tests wait for the persisted quantity
instead of a prior save notification; the repair fixture correctly marks a cache
missing rather than treating a completed null comparison as missing. Updated
Escape expectations reflect the now-visible picker. The final affected rerun
passes **8/8**, covering all five previous failures and the three new workflows.
All **29 distinct browser scenarios** have passed across these runs. Reviewed
390/1280 px library/picker screenshots and verified one aligned action row, no
horizontal overflow, source labels and return-tab behavior. An isolated production
webpack build passes, including the new `/references` route and TypeScript.
Build-generated temporary tsconfig includes were removed.
No live data, shared correction, external job/schedule or deployment was changed.

## 30. Custom dropdown and shopping-list sharing — November 16, 2026

Authorized UI/export follow-up: make Custom reference selection a searchable
keyboard-operated dropdown matching StatCan, and export wishlist groups as a
shopping checklist for PDF and email. The user revised direct SMTP sending to
opening their email service; prepare a draft for review/send in their email app.
No sending service, credential or external message is needed. Remove the unused
mail dependency from the interrupted SMTP investigation.

Use a clean browser print view with Save as PDF, and a plain-text email draft.
Share the current group by default, optionally all groups/completed entries.
Include names, requested quantities, store and checkmarks; omit changing prices
and private profile URLs. Use the same checklist model for preview, print and
email. Keep long lists available through copy/download when email-client URL
limits would truncate them. Printing must hide application navigation and forms.
Preserve all durable data and source/selection semantics. Verify dropdown pointer
and keyboard behavior, content/escaping/scope, print CSS and email draft links,
clipboard failure feedback, mobile layout and existing watchlist flows offline.

### Delivery and verification

Implemented the Custom picker as a labelled searchable combobox with a bounded
result list, active-option announcement, Arrow/Enter selection, Escape dismissal,
pointer selection and preserved saved choice after reload. Its dropdown closes
without closing the product editor. Source labels and library management remain.

Watchlist now has Print / PDF & email controls for the current group or all groups,
with completed entries optional. A shared checklist model supplies print, email,
preview, clipboard and text download. PDF generation uses the browser print dialog
and Save as PDF; it is not an automatic file download. Print CSS removes the app
navigation, status notices and controls, preserves checkmarks/Unicode product
names, and permits paginated tables. Email uses an encoded mailto draft without a
recipient, for the user to address/review/send in their configured email app.
No email is sent by this app and no PDF is attached automatically. Long lists
retain complete copy/download/preview options instead of a truncated email URL.
No new dependencies, credentials, SMTP settings, backend routes or storage keys
remain. Flyer ingestion, source schemas, saved groups and reference data are
unchanged. README explains the new controls and their limits.

Measured checks: **74/74 offline Node tests pass**, including group/completion
scope, requested quantities, Unicode, absence of price/profile URLs, email encoding
and long-list handling. **13/13 production browser flows pass**, including Custom
keyboard/pointer selection, library management, source failure/removal, PDF/print
and email drafts at 390/1280 px, and the existing watchlist/persistence/location/
price-correction/search flows. Browser tests produced real fixture PDF files and
verified PDF headers plus printable content and hidden navigation/controls. PDF
preview confirmed checkbox and accented product text rendering. No email client
was launched or message sent during tests.

Typecheck, ESLint, repository formatting and diff checks pass. Isolated production
webpack build passes; generated temporary tsconfig includes were removed. Initial
development tests timed out during slow hydration/reloads; the final browser gate
used the built app on its own loopback port with isolated temporary databases.
Next emitted an existing dependency security advisory and initially stopped its
dev/build commands once; retries continued. No security upgrade was bundled with
this feature. The SMTP investigation was superseded by the user’s revised email
preference, and its temporary package was removed. No live source operations,
external schedule changes, deployment or commit were performed.

## 31. Product and reference details in shopping-list exports — November 16, 2026

User-authorized export enhancement: include product facts, flyer price/unit basis,
reference presence/source and signed dollar/percentage comparison in print/PDF,
email, preview and text downloads. Reuse the existing read-only cart batch for
freshness-checked saved listing facts and reference generations, and existing
personal/custom reference resolution. Resolve every exported group, bound reads
to 100 IDs/request, and keep missing/expired/unverified data explicit. Never reuse
a stale StatCan percentage or label a custom estimate as an official average.
Use one detail model for all export formats; retain scope/completion preferences
and long-email fallbacks. No source schema/writer or matching rule changes.

Delivered a single enriched checklist model for print/PDF, email draft, preview,
clipboard and text download. Linked items include retained/saved listing status,
brand/description, flyer price and quantity basis, offer terms and end date.
References include Statistics Canada or Custom attribution, product, region,
reference period, comparable unit prices, signed percentage/dollar differences,
confidence and conditional/assumed/stale/quality notes. Missing, removed, deleted
or unverified references are explicit. Differences describe below/above reference,
not guaranteed savings. Generic groceries explicitly have no linked reference.

The share panel fetches existing `/api/cart` batches only on opening/export-scope
changes or source/focus refresh, validates generation consistency across batches,
and provides loading/retry states with bounded fetch timeouts. Personal references
are resolved against current item evidence, source generation and scope; custom
entries are read from the current library, not their old comparison cache. All
selected groups are covered. Source failures keep saved prices labelled unverified
and suppress unverifiable StatCan calculations. PDF columns were resized for
readable product/reference details. No source API contract/schema/writer changed.

Verification: **75/75 Node tests pass**, including below/above/equal arithmetic,
units, unknown/incompatible basis, source/confidence/period notes, removed
references and existing scope/email-encoding checks. **3/3 production browser
checks pass** at phone/desktop sizes, including actual PDF creation, draft contents,
StatCan reference details, custom reference edits changing below to above, and
reference removal clearing the calculation. Typecheck, lint, formatting and diff
checks pass; isolated production webpack build passes after correcting a typed
test fixture. Build-added temporary tsconfig paths were removed. Tests used
isolated temporary data and did not launch email clients or send messages.

Limit: exports describe the retained saved flyer listing, with expired/upcoming/
unverified labels. They do not guarantee current store stock, sale eligibility or
exceptional savings. Long detailed lists still use complete copy/download fallback
when an email-client URL would be too long. Existing profile/export privacy and
source attribution behavior remain intact. No live data, ingestion, external
schedule, dependency, deployment or commit changes were made.

## 32. Concise shopping exports and clear sharing controls — November 16, 2026

User-authorized presentation refinement: reduce each exported product to its name,
quantity/store, flyer price and basis, reference/comparison and expiry. Compress
source provenance and keep material availability/conditional warnings; omit brand,
long descriptions, source notes and repeated explanatory boilerplate. Use the
same concise model for email, print/PDF, preview, copy and download.

Replace the action-looking panel toggle with the existing native Show/Hide
disclosure pattern, titled Print and share. Keep Print / PDF and Email list as
separate actions, with brief descriptions of the print dialog and email draft.
Verify scope, disclosure state/keyboard operation, compact contents, comparison
direction/removal and print output at phone/desktop widths. No data/API changes.

Delivered the shared concise export model and native Show/Hide disclosure. Normal
matched products use four detail lines: flyer price/basis, expiry, attributed
reference price with compact provenance, and signed comparison using consistent
units. Availability and material reference caveats appear only when needed.
Generic groceries retain a simple reference status. Print / PDF and Email list
are independent actions; copy/download and complete long-list fallbacks remain.

Verification: **75/75 Node tests** and **3/3 production browser tests** pass.
Tests cover concise contents/expiry, comparison arithmetic and reference removal,
keyboard disclosure open/close, mobile/desktop overflow, email drafts and actual
PDF creation. Typecheck, lint, formatting and diff checks pass. Isolated webpack
production build passes after retrying the existing dependency advisory; temporary
build-added tsconfig paths were removed. No email was sent, live data changed,
source refresh run, dependencies upgraded, deployment or commit performed.

## 33. Local flyer image analysis and automatic reference selection — November 16, 2026

### Phases 1–2 checkpoint

The user requested investigation and a detailed plan before implementing a local
small-LLM pipeline to inspect flyer items/pages/images, extract classification and
quantity evidence, populate appropriate Statistics Canada or Custom comparisons,
and expose logs/progress. They specified a Mac chip, ideally CPU only, with about
4–8 GB RAM. This request authorizes planning, not implementation.

The detailed design is in [ITEM_ENRICHMENT_PLAN.md](ITEM_ENRICHMENT_PLAN.md).
It covers evidence/page acquisition, candidate local models, JSON contracts and
validation, deterministic reference gates, personal Custom-reference precedence,
optional worker-owned storage, cache keys, resumable publication, progress/review,
unit/integration/browser tests, independent model evaluation and release gates.
All interfaces and commands in that document are proposals, not existing features.

### Read-only findings and feasibility

- Source DB: **14,417 retained offers across 74 flyers**, including **7,356 active
  offers** by exact effective timestamps, before Browse duplicate suppression.
- `image_url` is absent on all rows; **14,412** retained offers have cutouts, with
  **7,354** active cutouts. Their URLs are distinct, so URL deduplication does not
  currently promise large savings. Byte-level redundancy is not yet measured.
- **5,464 active offers lack stored unit calculations; 2,462 are uncategorized.**
  Identity, quantity and actual reference availability must remain separate gates.
- StatCan has **110 products**. Latest stored matcher build has **1,478 linked
  identities / 14,417 decisions**, but only **180 comparable items**. These are
  stored build counters, not a correctness audit or fresh-current coverage result.
- Existing structured item APIs, retained raw payloads, source-image links,
  detached protected jobs and conservative matching can be reused. Sample image
  coordinates include negative vertical values; crop semantics require verification.
- Custom references belong to cookie-scoped personal records, not a shared source
  catalog. Shared analysis must never publish private custom mappings or replace
  explicit personal choices, removal states or shared corrections.

At a hypothetical two seconds/image, all active offers require **4.09 hours** of
vision alone. No model throughput was measured. Recommend explicit fast incremental
and resumable full-image policies, with optional literal visit-every-page behavior;
do not pretend cached/text-only/deferred work received image analysis. A sub-hour
CPU-only full audit cannot be promised on the specified memory budget.

### Recommended next checkpoint and correctness strategy

After authorization, begin with a **read-only 50–100-offer feasibility pilot**:
inspect actual cutouts/pages, compare CPU OCR and 500M/feasible quantized 2B vision
candidates, and record model/backend/hardware, extraction errors, cold/warm timings,
peak memory/swap and app responsiveness. Present those measurements before building
the remaining store, matcher, personal resolver and job/UI phases.

Keep image-derived quantities review-required initially. Expand the independent
golden set with bilingual offers, wrong-product/qualifier negatives, ranges,
conditions and unsupported references. Separate calibration/holdout by offer/image
family. Automatic identities need explicit safety gates and sufficiently supported
precision; an undersized or failing evaluation stays in suggestions mode. No minimum
coverage target, invented reference, source rewrite or silent unit-parser change.

### Verification and limits

- `.venv/bin/python -m pytest -q`: **125 passed**, 27.28 seconds.
- `npm test`: **75 passed**, approximately 1.66 seconds.
- Inspected configured source DBs read-only; did not read personal profile contents.
- Ollama exists but no local server was reachable; no model was downloaded or run.
- Direct sample source-page/image fetches failed sandbox DNS resolution and web
  fallback could not retrieve them. Image quality/page/crop feasibility is unverified.
- Exact chip/free RAM is unverified; the hardware target comes from the user.
- No application code, dependency, runtime configuration, DB, curated seed, personal
  record, ingest/matching run, external schedule, commit or deployment changed.
  No new browser/build/model-quality/performance result is claimed.

The requested Phases 1–2 checkpoint is complete. Implementation remains pending
review and authorization of the next phase under the project agreement.

### Clarification: textless cutouts require original-flyer capture

The user confirmed grocery cutouts contain no text and needs opening a source
link to screenshot the relevant flyer offer. Corrected the earlier cutout-first
recommendation in [the detailed plan](ITEM_ENRICHMENT_PLAN.md#11-simplified-screenshot-first-pilot).
Cutouts can supplement identity, but do not establish price/quantity/conditions.
The actual source site's capture behavior is still unverified here.

Simplified the immediate next phase: first a **10–20-offer capture-only pilot across
2–3 flyers**, saving screenshots and a JSON manifest, with manual checks that each
image belongs to the intended offer and includes legible text/conditions. Only after
capture succeeds, expand to the 50–100-offer CPU OCR/model evaluation. Production
storage, custom automation and app controls stay later phases, not prerequisites
for this experiment. Existing Playwright testing tooling can support a fixed source
adapter; it does not mean browser scraping is already implemented.

Capture serially in small batches, close the browser, then infer to limit peak RAM.
One capture per flyer page with multiple crops is a later possible optimization;
canvas/pan/zoom/tiles and unverified coordinates mean a full-page browser screenshot
cannot be assumed to contain the whole flyer at readable resolution. Reject wrong
editions/items, packshot-only panels, loading/consent overlays and clipped terms.
Add capture-stage timing/progress and tests for these failures. Reuse existing
matching/source-ownership rules; no source schema or ingestion change is needed.

This is a documentation-only revision. Checked official Playwright screenshot and
browser-setup docs and existing test configuration. No screenshot adapter, browser
run, model run or application implementation was performed; prior test counts are
historical baseline checks, not new screenshot-capture validation.

### Authorized screenshot pilot delivery

The user requested implementation. Delivered Phase 3a before the broader model/
matching architecture: separate read-only Python inventory/orchestration and a
serial Playwright source-item capture adapter, terminal progress, durable atomic
manifest/events, a local HTML review gallery, checksummed source-bound screenshots,
resume/retry/cancellation, cross-process locks and explicit accepted/rejected review.
README includes setup, capture/status/review commands, output location and limits.
No application route, ingest invocation, source schema, source/benchmark writer,
curated correction, personal data, external schedule or dependency was changed.

Live inspection found source popup descriptions/quantity and conditional terms
that are absent in stored item-list payloads. Capture the popup with its image,
price, description and expanded terms, not the product photo alone. A preliminary
11/12 capture count concealed collapsed terms. Added Show more handling and clipped-
content rejection; the final stricter run saved **9/12** and rejected **3/12**
(two clipped expanded-term panels and one missing/undersized image).

Final run `cbfd435a-32ad-4d1f-94b8-c08a446cac5e` covers 12 active records across
Lufa Farms, T&T and Walmart. Worker elapsed **30.95 s**, command wall **31.13 s**;
successful captures median **2,512 ms**, nearest-rank p95 **3,778 ms** (n=9).
An unchanged resume had zero remaining work and launched no browser/network.
The actual host is **M1 Max, 32 GiB**, Node 24.3.0, Chromium 158.0.8127.18.
Command-reported maximum RSS was **523,173,888 bytes**, zero reported swaps;
this is not aggregate concurrent browser-tree peak or proof of 4–8 GB suitability.

Verification: **131/131 Python**, **78/78 Node** and **8/8 offline capture browser
tests** pass, plus typecheck, targeted ESLint, Ruff lint/format, changed-file
Prettier and whitespace checks. New tests protect identity/source changes, cache
reuse/checksum repair, locks, cancellation, failed workers, safe report rendering,
URL/DNS policy, incorrect offers/prices, unreadable/obscured/clipped evidence,
consent preferences and expanded conditions. Actual screenshots were inspected;
all successful captures stay review-required and do not certify complete terms.

Measured feasibility checkpoint: source capture works for the verified popup
cases; full-flyer fallback and the rejected cases remain open. No new model was
downloaded, run or evaluated; installed Tesseract has English but no French data.
**The full classification/automatic-reference pipeline is not implemented.**
Follow the approved sequence: resolve capture/review issues, then evaluate small
CPU models/OCR before proceeding to production store, matching, private Custom
resolution and app controls. Full-flyer conditions and precision gates cannot be
replaced by a screenshot success count. Details and limits are in
[the implementation checkpoint](ITEM_ENRICHMENT_PLAN.md#13-authorized-phase-3a-implementation-and-measured-checkpoint).

### Authorized next step: capture recovery and CPU extraction evaluation

The user requested the next step. Implemented Phase 3b research tooling and ran
the live/local feasibility evaluation. Capture adapter 3 records overlapping
native scroll screenshots, handles the source sticky header without modifying
source markup, validates every image/checksum and binds review to the full bundle.
Aspect-aware resolution checks recover the narrow 163×400 source asset; real
dimensions and pending legibility review are retained. The CLI supports up to
100 offers across three flyers for the planned sample, with 12 still the default.

Run `3a7e9673-92eb-4fd5-8d09-cdb7623552cd` selected 50 active source records.
The initial pass captured 40 in 136.46 s; targeted retries after fixes recovered
**47 capture candidates, 53 images**, including six two-image scroll bundles.
Three promotional panels still fail exact displayed-title association. This is a
small deterministic sample before Browse duplicate suppression, not a population
coverage/accuracy claim. Captures remain pending review; full-flyer canvas fallback
is still a later feature.

Added optional checksum-pinned OCR/model setup, English/French OCR evaluation,
small-model JSON extraction, strict schema validation, suspicious-unit/repeated/
omitted-condition warnings, complete-evidence cache validation, runtime lifecycle,
CPU placement checks, 0.5-second server RSS sampling, run budgets/circuit breakers,
durable results/history and local reports showing proposals with source images.
Inference runs in an authenticated owned loopback server and never changes source
facts or selections. The standard Python requirements and existing source writers,
APIs, preferences, item pages, navigation and external jobs remain unchanged.

Measured on M1 Max / **32 GiB**, CPU only:

| Engine | Sample | Elapsed | Median / p95 per offer | Result |
| --- | ---: | ---: | ---: | --- |
| Tesseract eng+fra | 47 offers / 53 images | 27.161 s | 0.363 / 1.615 s | OCR text available; accuracy not independently labelled |
| SmolVLM 500M Q8, 1024 px | 47 offers | 268.824 s | 4.656 / 10.776 s | 39 schema-valid, 8 invalid/truncated; factual mistakes; ~2.19 GiB peak sampled server RSS |
| Qwen3-VL 2B Q8, 1024 px | 3 offers | 83.114 s | 18.066 / 43.055 s | Schema valid but factual mistakes; ~5.12 GiB sampled server RSS |
| Qwen3-VL 2B Q8, 768 px + clarified instructions | Same 3 | 51.467 s | 11.909 / 26.431 s | Errors remain; ~4.97 GiB sampled server RSS |

The last experiment is tuning on inspected examples, not a held-out quality test
or isolated resize comparison. Its unchanged rerun made **zero inference calls**
with three cache hits in **0.006 s** worker time. The reports preserve original
timings and prior runtime measurements in history. The official checked artifacts
were Q8, a documented deviation from the proposed Q4 comparison. Numbers do not
prove 4–8 GB host feasibility; RSS is server-only and the real host has 32 GiB.

The 500M model labelled lasagna produce and copied prices into quantities. The
2B model still labelled lasagna meat and returned `5.25` as tofu quantity;
membership terms were omitted in some outputs. Valid JSON and source-word overlap
are not accuracy. The source/OCR and model reports therefore retain
`automatic_population_allowed: false`, null independent accuracy/reference
precision, `review_required: true` and `numeric_eligible: false`.

Verification: **142/142 Python**, **78/78 Node**, **10/10 offline browser capture
tests** pass; types, ESLint, Ruff, Prettier and whitespace checks pass. Model
execution is tested separately from offline mocked inference tests. Inspected
native-scroll screenshots and verified the OCR review gallery's 47 entries and
53 images. No new production database, matching run, source correction, personal
record, schedule, deployment or commit was created. Runtime/model/language files
live only in ignored workspace data directories; no existing Ollama service changed.

Phase 3b is complete with an adverse automatic-use result. Recommend **OCR-first
validated proposals and independent labels/review** next. Neither tested VLM
meets the correctness gate; do not build auto-population on their unreviewed fields.
Detailed pins, measurements, deviations and remaining gates are in
[section 14 of the detailed plan](ITEM_ENRICHMENT_PLAN.md#14-authorized-phase-3b-extraction-evaluation).

Weekly app action implementation and verification (November 17, 2026):

- Added **Manage data → Analyze weekly flyer offers**, protected POST and download,
  single-flight durable background worker, two-second status polling, counters,
  remaining-time estimate, visible latest-30 event log, and results/full-log JSON.
- Weekly scope matches Current flyers' effective item-date fallbacks and Eastern
  Thursday boundaries. Tested 121 offers across four flyers to prove the pilot
  limits do not truncate the weekly workload. Batches contain at most 16 offers
  from one flyer, with browser/model lifetimes separated.
- OCR runs on intact multi-image evidence before text-only inference. The pinned
  500M decoder uses no projector/GPU. Store per-item results atomically and keep
  the polled index small, avoiding quadratic rewrites of large OCR/result payloads.
  Resume reuses screenshot checksums and successful extraction caches. Missing
  runtime/browser/language dependencies fail before work; no model auto-download.
- Schema checks, copied OCR evidence, explicit quantity units, source name/price,
  missing membership/limit terms, duplicate/date conditions, and conflicts with
  existing high-confidence name-category rules flag proposals. These are sanity
  checks, not independent accuracy. Every result remains review-required and
  numerically ineligible; no source or benchmark DB is changed.
- A new saved-image OCR→text-only smoke test on three offers measured **11.926 s**
  total, **0.774 s** model startup, **1.398 / 1.941 / 5.032 s** model requests,
  and **1,138,688,000 bytes (~1.06 GiB)** peak sampled server RSS. CPU placement
  was verified; projector hash was null. Two responses were schema-valid but
  factually wrong; the third failed output validation. This does not establish
  whole-app memory feasibility on a 4–8 GiB machine or independent accuracy.
- Actual read-only inventory: **8,076 offers / 45 flyers**, week November 12–18.
  A first full run at measured extraction speed can take hours plus page-capture
  time. The default **900-second resumable session** is an explicit deviation
  from a single uninterrupted all-week run, not a total-runtime improvement.
  `ENRICHMENT_SESSION_SECONDS=60..3600` is server-owned. No real full-week job was
  started while verifying the button.
- Browser tests cover start/progress/logs, pause/resume after reload, download,
  unavailable setup, transient tokens, preserved errors and mobile overflow.
  New unit tests cover weekly boundaries/overrides, large inventory, unchanged
  retry with zero inference, budget pause, three-error circuit breaker, copied
  evidence/conditions/category conflicts, text-only transport/CPU flags, damaged
  cache, missing dependencies, job single-flight, sanitized status and protected
  APIs/download. Final check counts are recorded after verification completes.

Final verification: **152/152 Python tests**, **81/81 Node tests**, and
**17/17 browser tests** (weekly analysis plus existing data-management/refresh
regressions) pass. TypeScript, ESLint, Prettier, Ruff lint/format and whitespace
checks pass. A production build succeeds with
`NEXT_DIST_DIR=.next-build npx next build --webpack`. Default Turbopack production
builds fail in this environment when their CSS worker attempts a restricted local
port; no build configuration was changed to conceal that failure. The installed
Next CLI also emitted an existing security-upgrade notice, initially terminating
fixture servers; the documented retry completed the browser regression checks.
No dependency upgrade, source DB write, weekly ingest, full-week analysis,
external schedule change, deployment or commit was performed.

## 35. Extraction control, compact logs and per-item provenance — authorized follow-up

Implement the user's requested cancellation, smaller logs, item-level timestamps and
success/failure, manual versus OCR/LLM indicators, visible accuracy warning, and a
clearer waiting experience. No source DB schema or ingestion invocation changes.

Cancellation uses an authenticated, same-origin, job-specific durable marker.
The worker checks it and stops only its owned browser/OCR/model subprocesses;
completed evidence/results survive and can be resumed. Distinguish requested,
finished cancellation, budget pause, extraction failure and validation warnings.

Keep counters/settings once in run metadata. Persist only compact meaningful stage
changes in activity logs, suppress low-level duplicate capture logging, and make
the default export a small result/activity summary. Preserve full diagnostic
evidence as an explicit optional download. Item history stores source-scoped,
timestamped automatic attempts and outcomes separately from source databases;
manual category/price history is committed atomically with its existing curated
seed file. Imported/rule-classified data must never be labelled manual or OCR.

Expose provenance through the existing DAL additively, with source-change guards
and cache invalidation. Show small badges on cards and accessible item history/
proposals on detail pages. The waiting view names the store/product and current
stage, keeps counts and cancellation visible, and explicitly warns that automatic
classification/extraction can be inaccurate or wrong. Validate cancellation during
capture/OCR/model work, idempotent retries, compact export size, accurate source
attribution, manual reset history, stale evidence, mobile layout, keyboard controls,
loading/errors, and existing back navigation with offline/unit/browser tests.

Section 35 implementation and verification — November 17, 2026:

- Added a protected, same-origin, job-ID-specific cancellation endpoint. It writes
  an idempotent marker, never signals a request-supplied PID, and cannot cancel a
  newer/different job. A worker control context checks the marker and terminates
  only registered child processes, escalating an unresponsive owned child after
  one second. Browser/model/OCR cleanup completes before terminal cancellation.
  Completed captures, OCR caches and extraction results survive for Resume.
- Waiting UI shows the actual product/store and stage, an item link in another tab,
  counts, estimates, Cancel/Cancelling state, timestamped recent activity and errors
  beside the controls. Instructions and large evidence download are disclosures.
  Reading older log entries no longer forces scroll to the bottom; Jump to latest
  resumes following. Status/action requests have timeouts, and a failed cancel
  request leaves the run visibly active rather than claiming it stopped.
- Canonical weekly activity records contain only timestamp, stage, message and
  optional item ID. Progress counters/settings remain in the run index, not every
  event. Duplicate consecutive activity is suppressed; weekly runs omit duplicate
  low-level capture output and per-stage job stdout. Default downloads project
  compact fields/results/activity and omit OCR copies, fingerprints, hashes and
  repeated counters; `download=evidence` preserves the full optional diagnostic
  export. Legacy event files are projected to the compact shape on download too.
  A fixture with repeated OCR verifies the summary is **less than one tenth** of
  the full evidence size; this is a fixture result, not a universal size ratio.
- Source-scoped atomic audit files track capture/OCR/classification/validation
  timestamps and outcomes. Cache reuse preserves original classification time and
  does not invent repeat classifications. Changed source versions are archived;
  identity/hash/source-price guards withhold stale automatic history. Failed,
  cancelled and unfinished attempts remain distinct from successful extraction
  with flagged validation. A working badge requires that this item belongs to the
  live worker's current operation, so crashes/budget pauses cannot leave false
  working labels. Optional/corrupt audit metadata never gates source browsing.
- Existing curated category/price seed workers atomically save manual edit/reset
  history alongside corrections, including idempotence/conflict/failed-publication
  behavior and the existing storage-size limit. No source schema changes.
- Cards and item detail distinguish imported source/rule data, manual price/category
  corrections and OCR/LLM proposals. View data history exposes timestamps, outcomes,
  validation issues and the separate extracted proposal. Missing legacy timestamps
  are explicitly unknown. Visible warnings state automatic classification/OCR/LLM
  extraction can be inaccurate or wrong. No extracted field was promoted into live
  source values, classifications or benchmark/reference matches.
- Updated DAL/cache handling additively: compact provenance on lists/planner/cart,
  detailed history/proposals on item pages, no internal source hashes in returned
  models, new browse-cache namespace, and withholding cached extraction metadata
  until fresh retrieval. URL/preferences and back navigation remain intact.

Verification: **159/159 Python tests**, **84/84 Node tests**, **21/21 relevant
browser regression tests** passed (the six extraction/cancellation tests were run
again after the final mobile layout changes). Production webpack build, types,
ESLint, Prettier, Ruff lint/format and whitespace checks pass. Visually inspected
390px waiting and item-history screenshots; tested 390/1280px history layout and
existing 320/390/768/1280px navigation, data management, errors and back navigation.
Real offline child-process tests confirmed cancellation in under three seconds,
including a child ignoring SIGTERM, without stopping an unrelated process.
Integration fixtures cover cancellation during capture, OCR and LLM stages,
resume/no false failures, protected/idempotent cancellation, compact exports,
manual save/reset history, source change archives and stale/failed worker badges.
The installed Next CLI still emits its existing security-upgrade notice; fixture
servers that stopped for this notice succeeded on retry. No dependency upgrade,
production source changes, full-week job, schedule change, deployment or commit.

## 36. Verify item-only capture and explicit analysis actions — authorized follow-up

Investigation: browser capture already navigates to the stored exact HTTPS Flipp
item URL and captures its verified item dialog, with no flyer-page/cutout fallback.
The inventory nevertheless includes non-product records published as Flipp items.
Read-only current-week inventory: 8,076 rows; display types 1/5/7 have 7,711/339/26
rows. Some type-5 rows are genuine priced products and some type-1 products lack
prices, so neither display type nor missing price alone is a universal banner test.
The supplied item 1052936844 exists locally and a live browser confirmed HTTP 200,
exact item URL, Maxi merchant, flyer 8222334, matching French produce title, price
1.0 and November 12–18 validity. Web text retrieval was unavailable; browser DOM
inspection supplied the evidence. These display-type observations are inferences
from data, not claimed documented Flipp type semantics.

Implement a versioned shared eligibility policy with explicit promotion/CTA/numeric
label checks, conservative exclusion of unpriced annotation-type records, and exact
item URL validation. Preserve legitimate unpriced product rows; repeat checks on
live metadata before saving a screenshot. Record skipped counts/reasons and show
that OCR receives verified item-dialog screenshots. Tighten redirect checking,
invalidate prior capture/policy caches, and test English/French banner/product
counterexamples and the supplied link.

Add explicit Start / Resume / Cancel / Restart actions. Resume reuses the saved run;
Restart creates a fresh independent run without deleting previous evidence/history.
Disable fresh starts/restarts while a worker is active and explain cancelling first.
Protect all actions with existing authorization/single-flight; keep legacy empty
POST supported. Give start/resume/cancel/restart distinct colors and labels, move
all downloads into a Results & downloads disclosure, and verify mobile/desktop,
keyboard, errors, action payloads, resume source-change guards and fresh restart.

Section 36 implementation and verification — November 17, 2026:

- Shared versioned `data/curated/extraction-policy.json` gates retained inventory
  and live source dialog metadata. It rejects explicit promotion/loyalty/CTA/page
  labels, unsupported item URLs, and unpriced annotation-style entries. Genuine
  unpriced product candidates and descriptive priced annotation-style products
  remain eligible. The policy is deliberately conservative, not an independently
  labelled guarantee of product/promotion precision. Source databases are unchanged.
- Current selection measurement: **7,721 candidates / 355 skipped** from 8,076
  retained weekly rows; **557 unpriced candidates retained**. The skip breakdown
  is 284 unpriced annotations and 71 promotion/page labels. Skipped counts/reasons
  are recorded in report/download/history. Additional non-product entries discovered
  in a live dialog are skipped before OCR and excluded from successful-check counts.
- Tightened final URL matching to the exact source item ID (including suffix/query
  handling) and retained ID/flyer/title/merchant/price/date checks. There is no
  full-flyer or bare cutout fallback. Capture adapter `capture-4`, policy version
  and source fingerprints participate in run/cache identity; previous captures are
  not silently resumed under changed eligibility rules.
- Real browser verification used the supplied produce URL and a separate promotional
  entry. The produce dialog was captured successfully in **2.662 s** with the
  correct source title, Maxi branding, $1.00 price and validity; local eng+fra OCR
  detected the title and price from that PNG. The promotion `Raise the bubbly bar`
  was rejected as `non_product_offer` in **2.111 s**, saving no screenshot. The
  two-offer diagnostic took **5.37 s** browser-worker time. Original diagnostic
  files are in ignored `data/raw/enrichment/item-url-verification/e610e634-f139-4637-8a62-7d6916229f29/`.
- Start/Resume/Cancel/Restart are separate labelled/color-coded controls (teal,
  blue, red, amber); disabled controls use neutral colors. Resume reuses an exact
  saved run; source/policy changes give a controlled restart message. Restart uses
  a new independent run directory, repeats capture/OCR/model work, and leaves old
  evidence/results/history intact. Starting/restarting while active is blocked
  both in the API and under the Python single-flight lock. Cancellation must finish
  first. Legacy empty POST and CLI defaults preserve prior automatic reuse behavior.
- Downloads moved into a collapsed **Results & downloads** disclosure below
  progress. The current offer has a direct original Flipp item link alongside
  the internal item link. Mobile/desktop layout, compact logs, warnings and source/
  manual distinction remain intact. Older runs should use Restart for this policy.

Verification: **175/175 Python**, **86/86 Node**, **22/22 app browser regression
checks**, and **11/11 offline capture-browser checks** pass. The 31 eligibility/
lifecycle Python checks were rerun after final cache-key changes. TypeScript,
ESLint, Ruff/Prettier and whitespace checks pass; webpack production build passes.
Browser tests cover fresh restart versus cached resume, protected actions, action
payloads, button colors, collapsed downloads, cancellation/error recovery, retained
back navigation and mobile overflow. Live screenshot was visually inspected and
passed through actual OCR. No full weekly analysis, production source write,
schedule change, deployment or commit was performed. Existing Next CLI startup
upgrade notices required retrying fixture servers; no dependency changes made.

## 37. Browse comparison consistency, continuous analysis and origin colors

Authorized follow-up investigation: item 97490 is ACORN SQUASH at $0.99. Both
read-only item/list queries return the same not-comparable stored benchmark:
product 85 (Squash), no explicit flyer unit/quantity. The live detail UI (personal
requests mocked to avoid profile writes) independently calculates a 33.9% below
Ontario estimate using its labelled assumed per-pound rate. Browse only renders
stored/cached comparisons, hence no badge. This is a display-preview discrepancy,
not evidence that OCR approved a quantity or wrote new source values.

Implement a shared comparison calculation and an additive, clearly labelled
reference preview for eligible list rows lacking a stored numeric comparison.
Use current StatCan product/geography/month data and the detail view's rate
assumption, while withholding previews for ambiguous/conditional offers. Preserve
stored benchmark statuses, SQL filters/facets, manual choices, cache freshness and
source ownership. Show the assumed basis beside any preview; do not promote OCR
proposals into factual quantities or matches. Also correct saved-choice scope
validation when Browse has an explicit area but no automatic match.

Remove the weekly worker's wall-clock session budget (including the old server
setting) so it runs to completion or explicit cancellation; retain per-operation
timeouts, cleanup, resumability and explicit failure reporting. Update UI/docs and
clock-advance regression coverage. Keep historical paused runs resumable.

Use consistent method colors: neutral imported data, blue category rules, amber
manual corrections, purple OCR/LLM records, preserving textual status/error labels
and visible warnings.
Verify the provided item through the live read-only query path, calculation tests,
list/detail parity, cached preview withholding, manual-choice/no-reference behavior,
continuous operation beyond the old deadline, cancellation, and mobile/desktop UI.

Implemented the follow-up:

- Added shared reference arithmetic for the item editor and a separately named
  `comparison_preview` on Browse responses. A per-query quote cache limits source
  lookups. Numeric stored benchmarks and user selections retain precedence;
  previews expose their assumed price basis and low/approximate confidence, retain
  geography/month/attribution, and never change stored benchmark status or SQL
  comparison-filter membership. Unavailable source data fails closed. Ambiguous
  quantities, multi-buy/member/conditional terms and missing observations do not
  get a default estimate. Saved selections can display with an explicit province
  even when an automatic benchmark is absent. Response-cache version was bumped;
  preview values are withheld until a fresh generation is verified.
- Removed the overall weekly session deadline and its environment setting. Clock
  advancement through nine hours now processes every test offer without pausing.
  Per-operation timeouts, owned-process cleanup, explicit failure reporting,
  cancellation and resume remain. Existing paused jobs can Resume; already-running
  processes load the change on their next launch.
- Source labels are gray, existing rule classifications blue, OCR/LLM purple and
  manual price/category corrections amber. Outcome text and accuracy warnings
  remain. The history panel explains the legend. Category rules are explicitly
  distinguished from OCR/LLM evidence.

Verification: **175/175 Python**, **90/90 Node** and **17/17 focused app browser
checks** pass. Python covers cancellation/resume and the former session deadline;
Node covers quantity conversions, incompatible references, explicit removals,
manual selection precedence, assumptions, conditional-offer rejection and stale
caches. Browser tests cover 390/1280px list/detail/back-navigation parity, origin
colors, custom and StatCan selection/reload, and weekly cancellation/resume/restart
controls. TypeScript, ESLint, Ruff, formatting and whitespace checks pass; the
webpack production build completed and served the browser regression suite.

The actual local API returns item 97490's preview as **33.8613% below**, assuming
**$0.99/lb**, against **$3.30/kg, Ontario, September 2026**. Its stored benchmark
remains not comparable. Visually inspected its rendered Browse tile using that
actual API response replayed into a browser with personal-data writes blocked:
it clearly displays **34% below (estimate)** and **Assuming $0.99 per lb · verify
flyer**. The direct development-server UI requests exceeded their existing
15-second fetch timeout during host contention (read-only API requests returned
200 after 19–35 seconds); the isolated production suite passed in 15.3 seconds
once contention cleared. These are diagnostic timings, not whole-week runtime or
low-memory acceptance measurements. A synthetic browser offer now updates/restores
its source timestamp/hash so matcher idempotency cannot leak its changed quantity
into subsequent tests. No production source/profile data, schedules or running
analysis were modified, and no full weekly job, deployment or commit was performed.

## 38. Produce-only weekly OCR/extraction

Authorized scope change: limit the weekly OCR/LLM action to offers whose existing
category is Produce, honoring saved manual category corrections. Filter before
capture, OCR or model startup; unclassified and all other categories are outside
scope. Keep product/promotion and supported-link checks for produce candidates.
Count non-produce exclusions once in the progress summary rather than writing a
new OCR audit entry or full skipped-item record for every non-produce offer.
Include the produce restriction in snapshot identity so prior all-category runs
cannot resume silently. Preserve prior evidence/history; explain Restart in the
scope text. Update offline tests for mixed categories, manual inclusion/exclusion,
empty produce scope and resume identity, and verify the displayed scope.

Implemented: retained inventory now carries the imported category. Weekly selection
reads the same versioned manual category seed as Browse, validates it before work,
and admits only effective `produce` candidates. Missing/unknown categories are
excluded. Non-produce entries do not reach capture, OCR or inference and receive
no new automatic audit records. `excluded_non_produce_count` records their aggregate
count; `skipped_count` includes both this aggregate and individually recorded
produce promotion/link exclusions. Compact downloads retain the aggregate without
expanding non-produce entries into per-item logs.

The produce restriction is explicit in settings and the weekly version/snapshot
identity. Category edits that change the selected set prevent Resume and request
Restart. Previous reports/evidence remain intact. UI scope text explains Produce,
manual corrections, exclusions and migration; an empty produce scope completes
with a clear no-eligible-offers message and never starts capture/OCR/model work.

Verification: **180/180 Python**, **7/7 focused Node**, **5/5 weekly-analysis browser
checks**, TypeScript, ESLint, Ruff, formatting and whitespace checks pass. New
Python cases cover a mixed inventory including unclassified/missing categories,
manual inclusion/exclusion with resume revalidation, no-produce completion,
legacy all-category resume rejection, invalid-category-seed failure, and unchanged
source bytes. Browser checks verify the visible restriction/Restart instruction
and retained cancellation/resume/restart behavior at mobile width. Node verifies
that compact exports retain the exclusion count. The fixture server's existing
startup notice required a retry; no dependencies changed. No live weekly job was
started, no production source/profile/history data was changed, and the existing
cancelled analysis was left untouched. No deployment or commit was performed.

## 39. CPU runtime portability and actionable analysis failures

Investigation of the failed local run found CPU placement was verified and OCR/model
assets were installed. It stopped after three HTTP read timeouts against the owned
model server, each using a fixed 45-second deadline. Runtime logs show slow token
generation; the public status incorrectly substitutes an installation warning for
every failure. Separately, setup has an Apple-Silicon-only guard/path, Unix-only
locking, POSIX process/RSS assumptions and Unix Python launcher paths.

Authorized correction: retain produce-only CPU inference and saved evidence;
make per-request CPU timing configurable, discard a timed-out owned server before
another offer can queue behind it, and report item-level timeouts without treating
three slow offers as missing dependencies. Expose only allowlisted actionable
failure reasons. Add verified platform-specific pinned CPU release packages for
macOS/Windows/Linux where available, a configured local runtime route for other
architectures, shared binary discovery, Windows-safe locking/liveness and Python
launching, and platform-specific setup instructions. Verify offline platform
selection/extraction/security, timeout cleanup, cancellation/resume, status/UI
messages and actual local CPU smoke inference. Distinguish simulated Windows/Linux
coverage from native execution; do not claim arbitrary hardware speed or support
for every operating system. Do not start a full weekly run or replace existing
models/source data to perform this repair.

Implemented CPU portability and recovery:

- Setup selects SHA-256/size-pinned b12359 CPU packages for macOS, Windows and
  Linux x64/ARM64. Tar/zip extraction checks paths/links, discovers the actual
  executable layout and checks its version. A configured local b12359 server
  supports other compatible architectures/distributions; unsupported bundled
  targets fail before downloading any wrong-platform executable. Manifest-based
  binary lookup preserves the legacy Mac installation. Release metadata/digests
  were checked against the official GitHub release API; README links upstream
  release, build and Tesseract installation documentation.
- Added Windows byte-range locking, query-only process liveness (no os.kill
  liveness probes on Windows), owned process-tree termination, portable optional
  RSS sampling, platform-aware Python paths and UTF-8 worker/JSON handling. The
  enrichment npm launcher loads the app's environment and preserves command
  arguments without a shell. Existing flyer ingest invocation/schedules remain
  untouched.
- CPU inference uses a configurable 180-second offer limit (30–600); startup also
  defaults to 180 seconds (15–600). A model HTTP timeout records a safe named-item
  outcome, closes the owned server/queue, and continues with a fresh server.
  Resume retries failed offers using retained captures/OCR and cached successes.
  Three actual systemic extraction errors still stop the runtime. Informational
  text-model logs avoid per-token debug output while CPU placement is verified
  from model buffers; mixed/GPU placement is rejected. Optional vision retains
  its prior debug evidence. Public status uses allowlisted failure causes and
  never substitutes an installation diagnosis for every error.

Verification: **204/204 full Python tests**, plus the subsequently added
unsupported-platform guard **1/1**, **93/93 Node tests**, and **5/5 production app
browser checks** pass. TypeScript, ESLint, Ruff/formatting, whitespace checks and
webpack production build pass. Offline tests exercise all six platform packages,
archive escape rejection, external-binary setup, CPU placement, Windows lock
contention/release, liveness handle cleanup, owned-tree cancellation, consecutive
HTTP timeout recovery and retained-cache Resume. Node checks validate interpreter
paths, native/external availability and allowlisted errors including prototype-key
counterexamples. The npm setup launcher was checked with --help without reinstalling.

A single previously timed-out saved carrots offer (item 95872, 311 OCR characters)
completed extraction using the existing local CPU-only text model in **33.01 s**,
with actual CPU placement verified. Only a separate private runtime log was
written; no source, profile, comparison, item audit or existing run data changed.
The failed run's saved settings were compared read-only with current preflight
settings and remain compatible, allowing Resume without discarding successes.
No full weekly analysis was started and no runtime/model reinstall was performed.
Windows/Linux behavior is covered by platform fixtures, not native execution;
no arbitrary-OS, hardware-speed, model-accuracy or 4–8 GiB whole-app claim is made.
No deployment or commit was performed.

Final portability audit also added the tzdata dependency required for Windows
Eastern-time selection and applied the shared interpreter/UTF-8 defaults to the
manual category, price and cleanup entrypoints without changing their arguments
or authorization. Model body-read timeouts wrapped by requests as ConnectionError
are normalized to the same recoverable timeout path; other transport errors keep
the systemic-failure behavior. The final targeted Python run passes **60/60**,
including this body-timeout case and the unsupported-platform guard, covering all
**206 distinct Python tests** across the full and targeted runs. Production build
was rerun after the shared callsite changes. Three additional real fixture
category/price/cleanup browser checks pass, bringing focused app verification to
**8/8**; category assertions now distinguish product tags from origin badges.
The final shared-route checks exercised only temporary fixture databases. The
93-test Node suite, lint/type/format checks, CPU smoke result and retained-run
compatibility findings above remain valid.

## 40. Continue after offer failures; stop only for critical worker failures

The quoted 13:58 timestamps belong to the retained failed run investigated in
section 39. Current timeout recovery fixes that case, but a separate generic
three-consecutive-extraction-error counter still stops weekly analysis. Generic
OCR, response parsing, validation and transport exceptions do not establish a
critical worker failure; the counter is therefore too broad.

Authorized plan: remove the generic failure-count threshold. Record recoverable
per-offer failures, preserve evidence/caches, recycle an abandoned transport/server
where needed, and continue even when multiple consecutive offers fail. Stop only
for explicitly identified failures that prevent safe work: model initialization/
CPU safety, capture-worker infrastructure, unavailable persistent storage or
exhausted process/memory resources. Preserve cancellation, produce-only scope,
snapshot identity and Resume behavior. Persist the failed offer before a critical
stop whenever storage permits. Logs should explicitly say continuing versus
stopping and show safe actionable critical reasons. Test repeated ordinary errors,
critical boundaries, partial completion/Resume, cancellation and UI progression.

Implemented: removed the generic extraction-error streak/circuit breaker. Ordinary
OCR exceptions/timeouts, invalid output/validation, transport failures and unreadable
individual captures are recorded and processing continues across later offers and
flyers. Transport errors recycle the owned server. Logs/history distinguish
continuing after an offer failure from stopping for a critical worker error.
A completed partial run reports its failed-offer count and keeps Resume available.

Critical failures now have explicit boundaries/codes: model initialization or CPU
safety cannot complete, capture infrastructure fails globally, the OCR executable
is unavailable, or storage/access/memory/process resources prevent safe work.
Where writable, the failed offer is persisted before stopping. Critical messages
are sanitized and allowlisted publicly; private details stay in the worker log.
Input-image access failures remain per-offer failures. Snapshot identity, source
ownership, successful extraction timestamps/caches and cancellation are unchanged.

Verification: **220/220 Python**, **93/93 Node**, **6/6 weekly-analysis browser
checks**, TypeScript, ESLint, Ruff, formatting and whitespace checks pass. Tests
cover more than three consecutive ordinary OCR/model/validation/connection errors,
later successful offers and cache-preserving Resume; immediate critical startup,
missing OCR, storage/permissions and memory failures; image read races; source
byte preservation; named continuing logs; active Cancel after four failures; and
Resume after partial completion. Existing cancellation and CPU timeout recovery
checks pass. The fixture server's existing startup notice required a retry; no
dependencies changed. No live weekly analysis was started, old failure history
was not rewritten, and no production source/profile/comparison data was changed.
No deployment or commit was performed. README and ITEM_ENRICHMENT_PLAN section 21
supersede the older weekly three-error stopping behavior.

## 41. Simplified item AI labels, activity controls and single-offer analysis

Authorized UI/workflow follow-up: remove the Source data, Rule classified and
failure/status badges from cards/item headings. Rule classifications are existing
keyword heuristics, independent of OCR/LLM. Show one Manual price label next to
an overridden price and one AI extracted badge for completed extraction. Do not
claim independently verified data: existing evidence checks are not factual
accuracy verification. Keep issues/outcomes in the simplified results/activity
section and retain the warning that suggestions can be wrong and are not applied.

Implement a per-item Clear activity action that removes currently listed automatic
events and hides previously listed manual audit entries, preserving current
corrections, AI results, caches and raw run evidence. Use the existing protected
Python worker/locking pattern, source identity validation and atomic writes. New
activity can appear after clearing, including during analysis. Add a direct source
price reset by reusing the existing price correction/reset path.

Also expose single-produce-offer capture → OCR → CPU model → validation using the
same background runner with explicit item scope, progress and cancellation. Keep
item run snapshots/latest pointers separate from weekly runs while retaining one
global enrichment/CPU single-flight constraint. Prevent scope changes on Resume,
validate the current item identity and retain the produce-only restriction.
Do not write to source databases or silently apply extracted suggestions. Verify
clear/reset behavior, single-item isolation, authentication/conflicts, compact
labels, success/review/failure states, mobile layouts and retained weekly controls.

Implemented: replaced source/rule/failure badges with purple **AI extracted** for
completed suggestions, and amber **Manual price** beside a corrected price.
Manual categories retain the existing amber tag. The section is now **AI results
& activity**, with short explanatory text, separate suggested details/review notes,
and a collapsed timestamped activity list. A confirmation explains that Clear
activity keeps current corrections, proposals and saved run evidence. Clearing
runs through a protected Python worker and atomically clears automatic events;
source-key/timestamp fingerprints hide only the manual events already listed.
New manual/automatic events remain visible. Price identities include source price
and calculation fields; category identities differ, and tests cover both. Clearing
works without installed model assets and never manufactures a successful AI state.

Added **Use source price** beside item actions using the existing correction API;
it carries personal comparison settings to the restored item's key. Added
single-Produce-offer Analyze/Analyze again, Resume and Cancel controls with stage,
named progress, failure explanations and live results/activity. The existing
capture/OCR/CPU-model/validation engine accepts a validated item scope, including
retained expired offers. Its snapshots/latest pointer are isolated from weekly
runs; history and the enrichment worker/CPU single-flight lock remain shared.
Different scopes cannot attach to an active job; status links to the blocking run.
No source schemas, source databases, manual correction values, personal references,
ingest schedules or automatic-population policy changed. “AI extracted” deliberately
replaces the requested verified wording: current checks do not establish factual
accuracy, and review notes remain visible. README and ITEM_ENRICHMENT_PLAN section
22 document these controls and supersede the older badge wording.

Verification: **225/225 full Python tests** plus **2 additional focused item
cancellation/worker-scope tests** pass; **98/98 Node tests**, **17/17 browser checks**,
TypeScript, ESLint, Ruff, formatting and whitespace checks pass. Browser coverage
includes 390/1280px layouts, activity clearing with proposals/manual categories
retained, source-price reset preserving the selected comparison quantity, item
start/cancel/resume/progress, blocking links, and existing weekly controls. Offline
worker tests cover exact selected URL/ID, unchanged weekly pointers/source bytes,
expired/nonproduce/stale offers, shared lock conflicts, cancel/cache-preserving
Resume, identity-bound activity clearing and worker dispatch. Node tests cover
same-origin protection, bounded bodies, current keys, produce filtering, no bogus
extraction state after clear, private-field withholding and compact badge states.
Screenshots were inspected. No live model/Flipp extraction or production analysis
was started; model correctness/accuracy is not newly measured by these UI tests.

The standard Turbopack production build hit this environment's CSS-worker socket
permission restriction, including on retry. The **production webpack build passes**
(`npx next build --webpack`) without changing repository build settings or packages.
The fixture server's startup notice required one retry; no dependency upgrades were
performed. No deployment or commit was made.

## 42. Diagnose item 91984 capture obstruction and clarify failure reporting

The saved November 17 19:53:46 Eastern attempt for Giant Tiger's 3 pack rainbow
peppers failed at capture with `obscured_or_clipped`: “Another element obscures
the offer capture.” It passed Produce eligibility and exact live product identity
checks; OCR/inference did not run. The final generic validation-stage audit masked
this cause. A read-only diagnostic visit obtained a readable popup screenshot with
the expected name/merchant/$3.97, but exceeded its 30-second budget. At diagnostic
inspection no obstruction remained. No specific overlay or false-positive cause
has been established; source timing/layout remains a plausible explanation.

Authorized corrective follow-up: add a bounded wait (1.2 seconds) when the capture
visibility check reports an obstruction, rechecking full geometry/visibility and
retaining failure for a persistent obstruction. Do not remove unknown overlays,
weaken identity/terms checks or extend the overall per-offer budget. Report a safe,
code-specific capture explanation and the correct failed stage instead of claiming
validation ran. Expose the saved reason for older matching item audits without
rewriting historical files. Verify transient/persistent overlays, no OCR after
capture failure, error privacy, per-item wording and continued weekly processing.

Implemented the bounded obstruction wait and shared safe capture-failure messages.
Failed capture records now retain `phase=capture` and report that OCR/inference did
not run. Single-item failure text does not claim there are remaining offers;
weekly failure text still says processing continues. Item provenance exposes only
allowlisted explanations. For a matching legacy failure, the final generic
validation event is displayed as a capture failure using its saved code and final
timestamp, without altering the audit file. Other historical events remain intact.

A second read-only live diagnostic capture of the exact Flipp item succeeded in
**2,549 ms**, with matching item/flyer identity, merchant, dates, name and **$3.97**.
It used a diagnostic-only 90-second budget but completed well within the unchanged
30-second production limit. The screenshot was visually inspected; no covering
element remained. This confirms current capturability, not a specific cause for
the earlier obstruction or completed OCR/model accuracy. Diagnostic artifacts are
under `/tmp/flyer-debug-91984/`; the temporary repository script was removed. Saved
production item results, audit evidence, prices, references and worker jobs were
not rewritten or rerun. Resume can retry the existing failed capture.

Verification: **229/229 Python**, **99/99 Node**, **12/12 capture-browser** and
**12/12 item/weekly UI browser checks** pass, plus TypeScript, ESLint, Ruff,
formatting, whitespace checks and a production webpack build. Regression checks
cover temporary obstruction recovery, persistent overlays still rejected without
evidence, clipped terms/wrong offers/promotional content rejected, no OCR/model
calls for capture failures, continued weekly processing, item-only failure wording,
legacy reason privacy and correct final stage without file mutation, and the
mobile failure explanation. The fixture UI server/build startup notices required
retrying the same commands; no dependency upgrades or unrelated changes were made.
No full production OCR/model run, commit or deployment was performed.

## 43. Custom reference fallback for analyzed Produce offers

Phases 1–2 checkpoint: enrichment currently saves proposals, not reference choices.
Existing matcher-owned StatCan mappings feed item/Browse comparisons. Custom
references and explicit reference/empty decisions belong to the active personal
profile and must not be read or published by the global OCR worker. User request
authorizes automatic reference fallback only; source prices/categories and manual
reference choices remain unchanged.

Implement a shared comparison fallback for analyzed Produce offers: retain any
existing StatCan product match first; otherwise find one exact normalized product
identity in the current profile's Custom library with compatible known units.
Require a completed, source-current extraction with model product/category agreeing
with the source item; identity/category review issues prevent automatic matching.
Quantity-only review notes may still allow selecting a product, but automatic
Custom arithmetic must use a reliable existing flyer quantity; never invent weight
or silently apply OCR quantities. Reject alternatives, broad generic names,
conflicting qualifiers/units and tied Custom matches. If none qualifies, leave the
reference empty. Preserve all explicit saved choices/removals ahead of fallback.

Resolve this default in both Browse and item comparison views using the same pure
matcher and live Custom records; do not persist it as a manual choice, copy prices
into shared files, leak profile data into weekly jobs, or add LLM calls. Library
edits/deletions should update the default immediately. Show automatic Custom origin
and approximate comparison basis honestly. Strip analysis eligibility from cached
Browse responses until fresh data arrives. Test precedence, successful/flagged/
failed/stale extraction, profiles, ties, units, alternatives, no reference, Custom
changes/removal, explicit choices/removals, and consistent item/Browse behavior.

Implemented: added a source-current `reference_eligible` flag to automatic item
provenance only when completed extraction product/category agree with the item
and no identity/category issue is recorded. Browse and item detail share a pure
Custom matcher: existing StatCan product IDs take priority, then a unique exact
normalized Custom identity with compatible known units. Product qualifiers,
frozen state, alternatives, generic names and ties are handled conservatively.
No match remains empty. Both views resolve live profile records and preserve
explicit selections/removals. The automatic default is labelled Custom/personal/
approximate and never saved as a manual choice. Reset restores it; library edits
or deletions change it. Missing quantities can keep the selected product but no
numeric difference; default arithmetic never assumes weight or applies OCR fields.

Updated weekly/item copy and README/ITEM_ENRICHMENT_PLAN section 24 to explain
reference defaults and distinguish them from proposal writes. The existing cache
withholds all provenance until fresh responses, including this new eligibility
flag. No Python/LLM calls, source database/schema/seed changes, shared matcher
publication, profile writes on automatic selection, or new dependencies are needed.
The rule deliberately retains existing StatCan product matches, including those
without a published observation; this fallback concerns absent product mappings,
not changing a selected product because its historical/geographic quote is missing.

Verification: **103/103 Node tests**, **12/12 fallback/custom-library/item-analysis
browser checks**, **6/6 weekly-analysis browser checks**, TypeScript, ESLint,
formatting and whitespace checks pass. Tests cover StatCan priority and manual
choices/removals, analyzed/unanalysed/failed/stale identity, identity warnings versus
quantity-only review, compatible/incompatible units, organic/frozen qualifiers,
alternatives/generic names and ambiguity, current Custom prices/deletion, missing
quantities and consistent Browse/item comparisons. At 390/1280px a fixture compares
$4/kg with a $8/kg Custom estimate as 50% below, shows an automatic Custom label,
never saves an implicit manual choice, preserves removal/reset across reloads,
returns empty after deleting the reference, and does not expose another profile's
reference. Screenshots were inspected. Python was unchanged; its prior 229-test
baseline was not rerun. No live analysis, production data edits, commit or
deployment were performed. Fixture server/build startup notices required retries;
no unrelated package upgrades were performed.

The final **production webpack build passes** (`npx next build --webpack`); no build
settings or packages were changed.

## 44. Garlic item 95833: verified title, bilingual identity and general Custom references

Phases 1–2 findings: item 95833 is Metro's **AIL BIOLOGIQUE | ORGANIC GARLIC** at
$4.99. Its current audit completed capture/OCR/model/validation but the model's
product is incorrectly `metro`, with identity/date/duplicate-condition review
warnings. No StatCan product is matched; the user's Custom library contains
`Garlic` per kg and no saved choice overrides this item. Source quantity fields
are empty. The existing fallback blocks it on model-title disagreement, then
would reject bilingual tokens and the organic/general qualifier difference.

Authorized correction: use the verified flyer title for reference identity when
a source-current completed validation result confirms the captured offer and the
Produce category agrees; preserve model mistakes and review notes rather than
claiming that its product extraction was correct. This success state is reached
only after exact live item/flyer/name/merchant/price/date capture verification.
Use this invariant for older completed audits as well, including cleared activity;
failed/pending/stale/invalid extraction and category conflicts stay excluded.

Add a bounded version-controlled produce alias vocabulary for ail/biologique/bio.
Treat pipe-separated bilingual text as one identity only when every part normalizes
to the same product and qualifiers; different products remain ambiguous. Prefer a
unique specific Custom match. When the source is explicitly organic, allow a
unique general version of the same Custom product as an approximate reference,
with the organic-versus-general difference visible in Browse and item detail.
Never infer organic status in the opposite direction or discard other modifiers
such as dried/roasted/frozen. Preserve units, StatCan priority and explicit saved
choices/removals. Keep quantity unknown and do not apply the model's 115 g guess.

Verify this real source/audit/library read-only, then test bilingual duplicates
versus alternatives, mistaken merchant extraction, source-current verification,
cleared activity, organic/general direction and preference/ties, unrelated garlic
products, units and absent numeric comparisons, profile privacy and Browse/detail
consistency. Do not rewrite production audits, prices, references or databases.

Implemented: completed current-source validation now enables reference identity
from the verified flyer title independently of the model's product string. The
model's `metro` proposal and three review warnings remain untouched. Capture-only,
failed/pending/stale/invalid results and Produce-category conflicts cannot enable
fallback. This also works with older audits and cleared events; it relies on the
existing completed-validation invariant rather than reconstructing deleted logs.

Added the curated produce alias file and equivalence checks for bilingual pipe
segments. Specific Custom matches take priority; the one-way organic-to-general
fallback has an explicit approximation note in the item view and Browse. Other
qualifiers, products, unit mismatches, ambiguous ties and manual decisions remain
protected. Browse now shows an automatic Custom product even without a numeric
comparison, asking for price/quantity confirmation rather than hiding the match.
README and ITEM_ENRICHMENT_PLAN section 25 explain this refinement and supersede
the older model-title gate/blanket organic rejection.

Read-only replay using item 95833's actual saved audit and the existing profile
library now selects **Garlic**, with the organic-versus-general note and no numeric
difference. The source price remains $4.99; the source quantity remains unknown.
The proposed 115 g is not applied. No production audit, profile, reference, price
or source database was changed, and no full OCR/model job was rerun.

Verification: **104/104 Node tests**, **14/14 browser checks**, TypeScript, ESLint,
formatting and whitespace checks pass. The Garlic regression reproduces the
bilingual title, model extracting the merchant, current successful review status,
no source quantity and a Garlic/kg reference at 390/1280px. Both item and Browse
select Garlic, show its general/organic limitation, display no invented percentage,
retain model-review notes, honor removal/reset and library deletion, and keep
another profile's reference empty. Unit checks additionally cover exact organic
preference, candidate ties, reversed organic inference, bilingual alternative
products, roasted/dried/frozen differences, units and invalid/stale/category
failures. Mobile screenshots were inspected. Python was unchanged and its prior
229-test baseline was not rerun. The fixture server needed a retry after its
startup notice; no unrelated dependency changes, commit or deployment were made.

The final production webpack build passes (`npx next build --webpack`) after the
same-command retry for its startup notice. No package or build-setting changes
were made. Refreshing item 95833 applies this default to its existing saved
analysis; another OCR/model pass is not required.

## 45. Explicit reanalysis after reference removal; corroborated extraction correction

Phases 1–2 checkpoint: the new 12:40:54 UTC Garlic run completed with the same
`product=metro` and repeated validity-date conditions. Its OCR clearly contains
`AIL BIOLOGIQUE | ORGANIC GARLIC`, $4.99 and 115 g. The user's profile now contains
an explicit `source=none`/empty-product choice, so the correct Garlic fallback is
suppressed by the existing manual-removal priority. Section 44 fixed default
matching but did not fix model output or the remove-then-analyze workflow.

Authorized fix: an accepted explicit item Analyze again/Resume restores automatic
reference mode for that initiating profile when its current choice is a removal.
Keep manually selected products, quantity/pricing preferences, weekly behavior,
other profiles, failed enqueue attempts and later user removals unchanged. Persist
an additive automatic reference-mode marker so completion survives reloads, and
show that analysis will restore suggestions when a reference was removed. Provide
a direct way to restore suggestions from the current saved result as well.

Add deterministic, evidence-gated reconciliation after valid model output (and
when reading old successful caches): correct the product from the exact verified
capture title only when that full title is also present in OCR. Deduplicate
identical conditions and remove validity-date-only entries, retaining real
purchase restrictions and unrelated unsupported conditions for validation. Preserve
original model fields in evidence; record small field-origin notes in proposals
and history. Do not change prices/categories, infer quantities or claim improved
independent model accuracy. Revalidate reconciled fields, retain existing capture/
OCR caches and cancellation/failure rules, and record the reconciliation version.

Verify the user's actual saved OCR/title read-only, remove/reanalyze/completion/
reload, manual preferences and newer removal precedence, failed starts, multiple
profiles, weekly noninterference, title-missing/wrong metadata failure gates,
validity versus purchase conditions, cached and fresh results, and corrected UI.

Implemented: explicit item reanalysis now changes a removed reference to an
additive personal `referenceMode=automatic` after successful enqueue, preserving
quantity/unit/pricing mode and assumption preferences. Manual product selections,
failed enqueue attempts, cancel/clear actions, weekly analysis and other profiles
are unaffected. A later removal remains manual and wins. The item view offers
**Use suggested reference** for direct recovery without another run and explains
the remove/reanalyze behavior. Browse and item comparison share automatic mode;
reference caches preserve compatible entered quantities without labelling them as
manual product selections, and stale quote caches cannot ignore those quantities.

Added evidence-gated field reconciliation to fresh and cached valid extraction
results. The source popup type, nonempty source item/flyer IDs and full title must
agree, and the title must be present in OCR before replacing a mistaken product.
Original model fields remain in run evidence. Condition cleanup removes normalized
duplicates and date-only entries corroborated by OCR, retaining genuine or
unsupported restrictions for validation. Corrected fields are revalidated; compact
field-origin notes/reconciliation version are stored in audit/results and shown in
Suggested details. Activity names evidence-corrected fields. No model calls are
added; old caches are upgraded without reinference. Prices/categories/quantities
and source databases remain unchanged. README and ITEM_ENRICHMENT_PLAN section 26
supersede the earlier explicit-removal/extraction-proposal wording.

Read-only replay of item 95833's real captured metadata, saved OCR and original
model fields now yields `product=AIL BIOLOGIQUE | ORGANIC GARLIC`, `category=produce`,
`quantity_text=115 g`, `price_text=$4.99`, no purchase conditions and **zero current
validation issues**. The original `metro` output is retained as model evidence;
115 g remains a proposal and is not applied as a flyer quantity. The saved profile's
current manual removal was not rewritten through tools: the new UI action or an
explicit item reanalysis restores its suggestions. No production OCR/model job,
source data or profile record was changed during verification.

Verification: **238/238 full Python tests** and **57/57 final focused Python
checks**, **105/105 Node tests**, **18/18 browser checks**, TypeScript, ESLint,
Ruff, formatting and whitespace checks pass. Browser tests at 390/1280px cover the
actual remove → failed start (still empty) → accepted reanalysis → completed
corrected proposal → reload sequence, followed by direct suggestion restoration;
Garlic is selected and correction notes remain visible. Existing price corrections,
Custom library/picker behavior, other-profile isolation, manual removal/reset and
analysis controls pass. Python checks cover wrong/missing source IDs or OCR title,
real purchase restrictions versus validity entries, untouched original model data,
fresh reconciliation, old cache upgrade with no extra inference, and existing
weekly cancellation/error handling. Screenshots were inspected. The production
webpack build passes after retrying its startup notice; no package/build-setting
changes, commit or deployment were performed.

## 46. Product corrections, AI analysis tab and comparison summary — November 18, 2026

### Phase 1 — Findings

- The item page renders offer details, comparison, the correction editor and
  analysis activity in one view. The pencil action can reuse the existing
  **Edit item** entry point, which currently exposes shared price and category
  corrections and personal comparison settings. There is no shared editor for
  product name, brand, description or package quantity.
- The analysis worker verifies the Flipp item and flyer IDs, title, merchant,
  dates and any existing source price before capturing the offer. Its model
  returns product, category, quantity text, price text and purchase conditions.
  The worker retains original model fields and corroborates selected fields
  with OCR, but saves proposals only. In particular, capture rejects a changed
  live price when a stored price exists, and validation flags model prices that
  disagree with the stored value. A missing ingest price can be checked against
  verified popup metadata and visible screenshot text. The popup explicitly
  marks its condition evidence as incomplete.
- A read-only scan of saved per-item audit results found 1,145 records with
  completed proposals: 9 recorded as passing checks and 1,136 needing review.
  Frequent issues included ambiguous/unsupported quantity text (931), title
  disagreement (854) and price disagreement (466). These are counts of stored
  results, including older validator versions and possibly stale offers.
  They do not measure current-model accuracy or automatic-apply coverage.
- The matcher precomputes StatCan decisions from original flyer data. Analyze
  can enable a unique, compatible personal Custom reference after StatCan,
  and the existing explicit reanalysis path can restore suggestions after
  removal. Current user selections, quantities and assumptions are stored
  against an offer-specific key that includes mutable display inputs. Changes
  to those inputs need a compatibility path for previously saved choices.
- Shared price/category changes have protected atomic seed writers with their
  own audit rows. The item audit also stores OCR/LLM lifecycle events. Its
  current clear action hides existing manual rows and clears listed automatic
  events. It does not support deleting individual entries or showing a field
  diff. The comparison currently renders the chart and display-unit controls
  alongside the main result and clears the quote during reference changes.

### Phase 2 — Proposed implementation

1. Add a protected shared correction overlay scoped to the existing flyer/item
   identity and current source fingerprint. The Python worker will commit
   editable values and their before/after audit event together under a lock,
   reject stale revisions, and avoid writing duplicate events on retries.
   Expose effective display values with additive provenance and stable source
   keys. Reuse the existing shared price/category correction contracts and
   precedence. The pencil will open a focused form for product name, brand,
   description, price and explicit package quantity or advertised pricing unit.
   Keep personal comparison inputs available under comparison settings.
2. Use deterministic, per-field evidence checks on fresh and cached analysis
   for explicit item runs. A usable result needs a current verified offer, and
   each automatic field needs its own corroborating screenshot text and
   structured source evidence. Start with single explicit mass, volume or
   count expressions and distinguish package size from an advertised rate.
   If the stored price is missing, apply a single supported price only when
   the verified popup amount and visible current price agree. A conflict with
   a populated price, a competing amount or quantity, or a credible purchase
   restriction goes to review. Preserve the capture identity checks and offer
   manual correction for disagreements. Names and categories need direct
   corroboration, and model probability alone cannot authorize a change.
   Manual corrections take precedence field by field. Weekly runs continue
   producing proposals. Keep the original OCR/model evidence and record the
   reason and provenance for every applied value.
3. Expose **Overview**, **AI analysis** and **Change history** on the item page.
   Preserve the item URL and postal/province selections, and map existing
   analysis/edit links to the appropriate controls. The AI tab owns start,
   resume, cancel, progress and a compact after-run summary of applied fields
   and fields needing review. History presents timestamp, actor and old → new
   values per field, including legacy shared price/category changes where
   that information exists. Protect individual deletion and clear-all.
   Confirm destructive user actions in the UI and keep current corrections,
   saved evidence, and events arriving after the confirmed snapshot available.
4. Make **How this price compares** a compact overview with the selected
   reference, comparable amounts and one clear result or next action.
   Put history, unit display controls and methodology behind explicit
   disclosures. Keep reference changes in a single, predictable editor
   with local loading feedback and consistent focus. Preserve the personal
   selection/removal rules, automatic suggestions and older saved keys.
   Keep comparison units, basis, reference month, geography, confidence and
   attribution visible where needed, including the sales-and-promotions
   caveat. For corrected offers, reuse canonical unit conversion only when
   the evidence supports it. Use a verified current match for the displayed
   product, or leave the comparison empty when identity or units conflict.
   Retain the existing StatCan/Custom selection rules and original matcher
   data ownership. Never use an LLM-supplied name as a reference ID.

### Verification

- Baseline measured offline: 28 Python extraction/reconciliation/item tests
  and 17 Node item-action, provenance, reference and preview tests passed.
- Implementation gates: replay saved and synthetic captures with missing
  source price and clear quantity, plus wrong IDs, changed source, conflicting
  amounts, ranges, decimal commas, ambiguous multipacks, membership terms,
  multilingual text and incompatible units. Exercise manual precedence,
  stale writes, retries, history deletion and clear with concurrent writes.
- Run the full offline suites and check mobile/desktop item tabs, direct links
  and Browse back-navigation, single-offer analysis and its diff, price and
  quantity edits, reference change/removal/restoration, and chart disclosures.
  Record measured eligibility and outcomes from the replay independently of
  any future accuracy evaluation. This checkpoint changes documentation only.

### Authorized implementation

- The item page has Overview, AI analysis and Change history tabs. Tab
  changes preserve the Browse back destination and the selected region.
  The pencil opens the existing editor with a shared name, brand,
  description and explicit quantity form. It reuses shared price and
  category editing and keeps personal comparison inputs available.
- The product correction worker validates the exact source revision and
  commits overlay fields and their before/after event atomically. Reads
  apply these values to detail, Browse, planner and cart results. Active
  corrections and edit history use `PIPELINE_STATE_DIR/product-details.json`.
  The history includes legacy price/category changes. Deletion removes the
  selected event from the product timeline. Clearing uses the displayed
  timestamp cutoff, preserving later events, current values and diagnostic
  evidence. The protected API uses the existing local/token authorization.
- Explicit item analysis applies supported missing prices and quantities.
  The current price needs an unambiguous amount corroborated by verified
  popup metadata and OCR. A corroborated savings line is recognized when
  the original amount, reduction and percentage agree with the current
  price. Quantity requires one supported package size or rate corroborated
  by the popup and OCR. Conflicts with populated prices or quantities,
  uncertain quantities and detected restrictions remain for review. Weekly
  analysis continues producing proposals. The AI tab shows the applied
  changes, evidence and compatible reference suggestion while preserving
  manual corrections and explicit comparison selections.
- The comparison shows the selected product, basis, two prices and
  calculated difference first. Chart, display units and methodology open
  on demand. Editing the reference stays in one panel, and a refresh of the
  same quote retains the visible result while loading. Existing reference
  settings carry forward across product overlays and stale cached quotes
  are recalculated. Edited identity or incompatible units suppress the old
  shared comparison.

### Measured results

- Read-only replay of 1,522 saved offer/source-revision results yielded
  seven corroborated quantity candidates and zero missing-price candidates.
  These checks precede current-source and manual-override gates. The Garlic
  offer (95833) yielded one 115 g package candidate with no review warnings.
  Its $4.99 price already agrees with the source. A synthetic capture with
  a missing price exercised actual atomic publication of both price and size.
  This replay measures eligibility, not model accuracy. No live analysis job
  was started and the saved production evidence was read only.
- A warm weekly Browse query on 7,403 retained results returned 48 items.
  Fifteen direct DAL calls after one warmup measured 431 ms median and
  469 ms p95 at the prior commit, 863/1,070 ms before optimization, and
  479/542 ms after restricting correction lookup to known source item IDs.
  These are local query timings, not HTTP timings or production targets.
- Full offline Python and Node suites passed with 251 and 105 tests.
  TypeScript, ESLint, Ruff, Prettier and whitespace checks passed. The
  production webpack build passed. The full browser suite passed 132 of
  133 checks on its last run. The existing weekly button-color check also
  passed on an isolated rerun. The browser verification used an isolated
  fixture and exercised phone and desktop views, including editing,
  deletion, back-navigation, keyboard focus and reference selection.

## 47. Potato reference selection, detailed evidence and the flyer editor — November 18, 2026

### Phases 1–2 checkpoint

- Item 133019 is Giant Tiger’s **10 lb bagged russet potatoes**, a fresh
  Produce offer at $3.94. Both the Ontario and default matcher rows recognized
  the potato family and recorded a tie. The viable StatCan series are
  **Potatoes, 4.54 kilograms** (30) and **Potatoes, per kilogram** (46).
  They have the same display name and canonical mass unit but distinct
  observations. September 2026 Ontario values in the local dataset are $3.56
  for series 30 and $5.38 per kg for series 46. The existing matcher does not
  rank the nominal package sizes for this family. The flyer’s 10 lb package is
  approximately 4.536 kg, so series 30 is the better-supported comparison.
- The saved popup verifies the title `10 lb bagged russet potatoes` and $3.94.
  The OCR text reads `10 Ib bagged russet potatoes` with a capital I in the
  first unit, shows a separate `10` / `LB` on the bag, and includes the SKU
  `1286624`. The model selected that SKU as the product title and returned
  `10` as the quantity. Existing title reconciliation requires the full
  verified title in OCR and leaves the disagreement visible. All eight
  original condition entries were copies of the flyer validity date, so the
  reconciled list is empty. The capture marks purchase-condition coverage
  incomplete. The current pane shows the warning and generic cleanup note
  without these evidence values.
- The item data layer returns the name, price and `package size '10 lb'` as the
  stored calculation basis. The listing description and structured quantity
  correction are null. The verified popup description separately contains
  country of origin, grade and product codes. The editor preloads text
  fields from the item payload and fetches price through the existing price
  endpoint. Its quantity input reads only the correction overlay, and the
  shared fields and legacy price autosave render as separate form sections.

### Proposed implementation

1. Resolve ties between verified series for the same product family using
   hard compatibility checks and the nominal offer basis. An explicit
   unambiguous package size can favor a unique matching published package
   series within conversion rounding. An explicit advertised rate can favor
   the corresponding per-unit series. Ambiguous sizes and distinct product
   identities still require review. Apply this to the shared matcher with a
   version bump and regression cases for russet potatoes, sweet potatoes,
   frozen fries, mismatched or ambiguous packages, and fixture series
   without a valid current observation.
2. Reuse the pinned small local text model in the explicit item analysis
   workflow. Give it the verified offer name and a bounded catalog shortlist
   after category, qualifier, preparation and unit checks. Require an
   allowlisted candidate or an abstention. Validate the proposed identity
   against the source title and check package/rate compatibility
   deterministically. Record the proposed reference, the evidence and the
   decision. Do not use SKU-like OCR fields as product identity, infer a
   package from a bare number, or let the model choose between observation
   series with materially different price bases. Keep historical and shared
   comparison statistics grounded in the matcher. Preserve manually chosen
   references and the existing explicit removal/restoration behavior.
3. Render **Suggested details** as a short field-level comparison of model
   output, verified flyer facts and relevant OCR excerpts. For conditions,
   identify exact retained terms and excluded validity dates with deduplicated
   counts, and state when the capture could not establish all purchase
   conditions. Persist a bounded, sanitized evidence summary for new runs.
   Recover older evidence when the existing saved capture and result can be
   verified for the current offer revision. Label stored API facts separately
   when verified capture evidence is unavailable.
4. Put price alongside name, brand, description and quantity in one
   **Flyer details** section. Prefill the effective values from the item API
   and use the existing explicit, unambiguous source basis for the quantity
   input when a correction has not been saved. Preserve the distinction
   between a package and an advertised rate. Keep missing source descriptions
   empty and show any verified popup text as an explicitly sourced suggestion.
   Preserve shared edit protection and history, source resets, existing price
   API compatibility and personal comparison controls.

Verify the item’s attached StatCan series with point-in-time Ontario prices in
an isolated matcher build. Replay the saved OCR and audit, exercise model
abstention and invalid selections, and verify source-prefilled forms, edit
history and personal comparison precedence on phone and desktop. During this
checkpoint the source records, reference databases and saved analysis were
read only. The related offline baseline passed 21 Python and 13 Node
checks. Implementation follows authorization.

### Implementation and verification

- Version 1.2.0 of the matcher resolves same-family ties with a unique
  nominal package or per-unit basis after the existing identity and unit
  checks. The normal local matcher rebuild published a new derived snapshot.
  The item detail data layer now returns series 30 for item 133019 in
  Ontario, with September 2026 as the reference month. The 60-case golden
  set retained 100% precision across its 25 matches. This is fixture
  precision, independent of model accuracy.
- The explicit item worker asks the pinned local text model for a product
  family using the verified title and up to eight eligible catalog families.
  The model's result is recorded with analysis evidence. The existing
  matcher remains responsible for assigning the published series and its
  basis. The installed model classified this saved offer name as
  **Potatoes**, and the series check confirmed **Potatoes, 4.54 kilograms**.
- Suggested details displays the verified title, original model title,
  captured price, recorded quantity basis, OCR excerpt and condition
  decisions. New analysis stores bounded evidence in the source-scoped
  audit. The item page also recovered this offer's older evidence from the
  saved capture and verified the eight duplicate date entries.
- Flyer details groups the price and shared product fields in one editor.
  It preloads the recorded 10 lb package size using the source basis.
  Verified popup description text is available separately when the listing
  has no description.
- Verification passed 253 Python tests, 105 Node tests, six focused
  mobile/desktop Chromium checks, TypeScript, ESLint, Ruff and the
  production webpack build. Source
  flyer and StatCan data and the saved analysis record were read only.

### Follow-up — Readable checks for the saved potato analysis

The analysis tab now separates the price reference from changes saved to the
offer. Suggested details puts the flyer facts beside the model readings when
they differ, with the image text and original offer link close by. It lists
purchase conditions and explains why date entries were excluded. Older
validation activity is displayed in plain language.

For a verified offer beginning with a pound quantity, the checks accept an
`Ib` OCR title reading only when the remainder of the title agrees and a
separate OCR line confirms the same weight with `LB`. The corrected reading
can supply the unit for a bare model quantity. The raw OCR and model fields
remain visible. Product codes are excluded from the quantity-ambiguity check.

Resumed item 133019 using one intact cached analysis. The refreshed result
has zero validation issues and confirms the original title, 10 lb package and
$3.94 price. No offer values needed editing. The comparison still uses
Potatoes, 4.54 kilograms. Existing activity remains available and the
recheck adds a successful validation event.

## 48. Apply verified item analysis to the offer and its reference — November 18, 2026

### Phases 1–2 checkpoint

- Explicit item analysis currently writes missing prices and quantities. It
  skips populated prices and quantities even when it can verify them. It has
  no automatic write path for name, description or brand. The item worker
  also records a confirmed reference family and series as analysis evidence.
  The comparison reads the shared matcher snapshot and personal reference
  data, with the existing Custom fallback. It does not consume the confirmed
  reference as an active automatic selection.
- For item 133019, the saved run has zero issues. The displayed title, $3.94
  price, 10 lb package basis and existing series 30 already agree with the
  result. The listing description is null. The current verified popup
  description contains “Product of Canada”, “Canada No. 1 Grade” and
  “#1286624/18085801”. The saved OCR contains the same text with line-break
  differences. The description is a concrete eligible update. The published
  reference already points to the confirmed 4.54 kg potato series.

### Proposed implementation

1. Apply verified changes on explicit item runs through the current
   revision-scoped correction worker. Evaluate supported fields individually.
   Save a missing or changed value when the current verified offer and image
   support it and there is no manual correction. Start with the corroborated
   description, explicit package quantity or advertised rate, clearly
   evidenced product text and unambiguous price. For a conflicting advertised
   amount, require a current exact-offer capture and positive evidence for
   its price and terms. A stale capture, unidentified conditions or ambiguous
   alternatives leave that field for review. Keep brand and other model-only
   guesses for review until they have a corroborating source. Leave the
   original ingest values available and leave weekly runs in proposal mode.
2. Resolve the automatic reference from the effective, verified offer
   after changes. Persist the catalog identifier, compatibility evidence
   and source revision with the analysis decision. Apply it in automatic
   mode through the existing item/Browse comparison path after catalog,
   units and reference generation checks. Preserve explicit manual reference
   choices and the existing removal/restoration flow. Reuse matcher rules
   for identity and nominal package selection and keep matcher ownership of
   its shared benchmark snapshot. A current equivalent reference remains
   selected and a conflicting or unverified reference stays for review.
3. Return a dated outcome for each evaluated field and the reference:
   updated, already correct, kept manual, or needs review. Record before
   and after for actual changes in the product history and refresh the
   Overview, editor and Browse when the application finishes. A repeated
   run with identical evidence keeps the same effective values and creates
   no duplicate changes.

Verify the actual potato capture against an isolated copy before replaying
it on the current item. The expected measurable change for item 133019 is
adding the verified description. Its current price, size and matched series
should be recognized as already correct. Add cases where a different
supported quantity or reference really changes the active display, and
check manual precedence, stale capture, changed catalog, conflicts and
idempotency. No production values were changed during this checkpoint.

### Implementation and verification

- Explicit item analysis now saves a corroborated description and corrects
  recorded quantities when the verified offer supports a different basis.
  It checks purchase terms before saving monetary changes and requires a
  recent, terms-complete capture for a conflicting existing price. The
  current capture adapter marks term coverage incomplete. Such price
  conflicts remain in review. Manual corrections keep priority.
- Applied details and a compatible, model-confirmed catalog reference are
  published together under the source revision lock. The item and Browse
  use the applied reference in automatic mode after verifying the StatCan
  generation, unit, geography and observation. Shared matcher snapshots,
  filters and sorting retain their existing ownership. The comparison
  editor keeps personal reference choices. History records genuine field
  or reference changes. The outcome lists already-correct fields separately.
- Replayed the real saved capture against an isolated SQLite copy. The first
  replay wrote one description change and selected the existing series 30.
  The repeat produced no additional history entries. Then resumed the real
  item from its cached analysis. Both item detail and Browse now return
  “Product of Canada / Canada No. 1 Grade / #1286624/18085801” and use the
  confirmed **Potatoes, 4.54 kilograms** reference. The product title, $3.94
  price and 10 lb package were confirmed as already correct. Source databases
  were read only.
- Regression cases cover changed stored quantity, a different compatible
  reference, stale catalog generation, manual precedence, recent price
  evidence, ambiguous offer terms and repeated application.
- Verification passed 256 Python tests, 106 Node tests, six browser
  cases, TypeScript, ESLint, Ruff and the production webpack build.
  Browser coverage verified that a completed analysis repopulates an
  already-open editor and updates the visible comparison.

## 49. Let Analyze again replace a saved reference after verification — November 18, 2026

### Phases 1–2 checkpoint

- Item 133019's latest explicit run at 17:27 UTC verified the title, 10 lb
  package, $3.94 price and description. It confirmed StatCan series 30,
  **Potatoes, 4.54 kilograms**. The item API returns a current September 2026
  Ontario observation from that series. The benchmark carries the existing
  approximate confidence label for the generic potato comparison.
- The shared analysis and personal selection are separate. The current
  Analyze again handler restores automatic mode for a removed reference
  only. An existing manual Custom or StatCan selection stays active
  regardless of what the completed worker verifies. This follows the
  previous precedence rule and explains the reported behavior. Weekly
  analysis does not change anyone's selection.

### Proposed implementation

1. Treat **Analyze again** on a single item as an instruction to replace
   that item's existing reference if the job verifies a compatible
   replacement. Bind the request to the initiating profile, offer revision,
   selected area and job ID. Keep the current selection during the run.
   Apply on successful completion, including after reload, and preserve a
   selection edited after the run started. Use the existing reanalysis
   behavior for a removed reference. A failed, cancelled or inconclusive
   run keeps the previous reference.
2. Require a current verified offer, a corroborated model family,
   a unique compatible series selected by deterministic identity and
   quantity rules, and a usable current observation for the selected
   area. Treat the confirmed nominal package fit as series-selection
   evidence, with the published product relationship and approximate
   comparison confidence still shown. Update the item’s personal selection
   through the existing profile store. Keep the Custom library record
   available for other products and keep changes private to the requesting
   profile. Leave shared benchmark filters and weekly behavior in their
   current ownership.
3. Keep applying verified listing corrections through the existing atomic
   product overlay. Show the before and after for the reference alongside
   the product results, with the source and reason when the current choice
   was kept. Report equal product fields as already verified. Continue
   checking manual product corrections, conflicting prices and purchase
   terms through the existing field-level gates.

Verify Custom → confirmed StatCan for the potato fixture and the real
offer evidence. Cover weak evidence, cancelled and failed runs, reload,
concurrent edits, a later removal, updated catalog data, a changed area, and
two profiles using the same item. Verify that Overview and Browse use the
saved replacement and that product changes still appear in history.
This checkpoint used read-only item and evidence checks.

### Implementation

- Explicit item restarts record the requesting profile's saved reference
  version, area version, source offer identity, and job ID. The verified
  result is applied through the personal-data API when the profile next
  loads or refreshes. The analysis tab refreshes the profile when the worker
  finishes and shows the named reference change or the reason it was kept.
- Applying a replacement requires the completed run's audit snapshot, a
  verified compatible catalog series, and a usable observation from the
  current catalog. The saved comparison uses the verified flyer quantity.
  Existing comparison confidence and attribution remain visible.
- The read-only replay for item 133019 reported no outstanding validation
  issues and confirmed that its 10 lb bag qualifies for series 30
  (Potatoes, 4.54 kilograms). This check used the saved flyer evidence and
  current local catalog.

### Verification

- All 115 Node tests passed with concurrency limited to two after a
  higher-concurrency run hit the activity-clearing subprocess timeout.
  The new tests cover the restart route, reload, Browse, profile
  isolation, Custom library preservation, weak and stale evidence,
  failure and cancellation, and newer reference or area edits.
- The worker tests verified that the result and item audit share the
  restart snapshot and that the nominal potato package selects series 30.
- The relevant Python tests passed (82 together and the matcher worker
  test on a separate retry after its first attempt exceeded the polling
  deadline). The full Python run was stopped at the slow compaction suite.
- Type checking, ESLint, Ruff, formatting for the touched TypeScript files,
  and the diff whitespace check passed.
- In the six-case Playwright run, the AI evidence presentation case
  passed. Four reference scenarios exceeded their browser time limits
  during Browse or item navigation, and the product editor save was
  still in progress when its assertion timed out.
  The isolated garlic retry reached analysis polling and exceeded its
  one-minute limit while fetching the completed status.

## 50. Show saved changes in Change history and evidence in AI analysis

- The item analysis tab presents source capture, OCR, model output, reference
  classification, and final validation in run order. It keeps the original
  model values, reconciliation notes, purchase conditions, and dated run
  activity available. Manual changes are shown in Change history.
- Shared flyer edits use the existing product change store. Personal reference
  changes are recorded in the same transaction as the saved selection and
  appear only for that profile. The change log supports deleting individual
  entries and clearing entries through the displayed cutoff. An earlier saved
  reference outcome can be recovered when its timestamp is available.
- Verification passed for 117 Node tests, 256 Python tests, and all 12
  targeted Playwright scenarios. TypeScript, ESLint, Ruff, formatting, and
  the diff whitespace check passed.

## 51. Record manual edits from the item page in Change history

- Shared flyer edits and verified analysis changes use the existing offer
  history. Applying or removing an override also produces an entry when
  the displayed value stays the same.
- The item editor records manual reference selections, removals, resets,
  match types, comparison quantities and units, pricing bases, assumptions,
  and reference areas in the requesting profile's history. These entries
  commit with their preference write. Legacy imports and automatic cache
  updates do not create edit entries.
- The log refreshes after pending comparison edits save. Individual and
  bulk deletion use the existing history controls and preserve saved values.
- Verification passed for 118 Node tests, 257 Python tests, and seven
  targeted Playwright scenarios. TypeScript, ESLint, Ruff, formatting, and
  the diff whitespace check passed.

## 52. Load the saved item values whenever the editor opens

- A browser test found that a successful product edit could return stale
  values even though the correction file contained the new text. The
  process-wide SQLite connection kept SQL callbacks from one route module
  while another module refreshed its own correction index. Product details
  now share that index, as price and category corrections already do.
- Reopening the editor reads the latest name, brand, description,
  quantity, pricing basis, flyer price and category. Product details keep
  their saved revision while a draft is unsaved so that concurrent edits
  are rejected safely. Description line breaks are preserved.
- Tests cover the write response and a fresh read, including clearing and
  restoring fields, reusing the SQLite connection across route modules,
  reopening after an independent update, and handling an overlapping
  description edit with an unsaved draft.
- Verification passed for all 120 Node tests and five targeted editor
  browser scenarios across two runs. The initial broader browser run
  was interrupted after a cold category request timed out. TypeScript,
  ESLint, formatting, and the diff whitespace check passed.

## 53. Keep the item editor in sync with its link and the item tabs

- On the live item page, opening an editor link could leave the form
  below the viewport. Changing item tabs cleared the editor fragment
  while leaving the form open. The comparison link could also reopen on
  Price & size after reload.
- The Price & size and Comparison links now open and focus their
  respective panels. Editor links take precedence over a conflicting
  item-tab query. Switching item tabs closes the editor while retaining
  its unsaved draft.
- Verified on the live item at 390 px and 1280 px without saving
  edits. All 28 targeted browser regressions passed, covering item
  editing, product details, analysis, price, category, and reference
  selection. All 120 Node tests, TypeScript, ESLint, formatting, and
  the diff whitespace check passed.

## 54. Evidence-based analysis and shared item editing — November 20, 2026

### Phases 1–2 checkpoint

- Read the existing README, benchmark guidelines, ownership decisions and recent
  correction/analysis work before changing code. Preserve the existing dirty
  checkout and its additive product overlay; source databases remain read-only
  in the web app. The user explicitly requested investigation and implementation.
- Read-only inspection of the real records confirms item 133013 is `227 g whole
  white mushrooms`, $1.44, with an explicit 227 g package. StatCan series 38 is
  `Mushrooms, 227 grams`. The generic restricted-modifier check rejects `whole`
  and `white`. Allow these qualifiers only for plain mushrooms, retaining
  restrictive checks for other products and prepared/organic/frozen mushrooms.
- Item 135113 is `AIRTAG APPLE 2E GÉNÉRATION, PQT DE 4`, $99, at Provigo.
  Ingest has no AirTag rule, labels it high-confidence Produce on `APPLE`, and
  the matcher accepts the apple token even without a compatible quantity.
  Add electronics identity rules and block contradictory identities independently
  of stale stored categories. Correct the effective listing without rewriting
  source facts. Rebuild only the matcher-owned derived snapshot after verification.
- Weekly and individual analysis share `run_weekly`, but final model reference
  classification and application are conditional on an individual item ID.
  Remove that difference; use the same capture/OCR/small-model/reference/evidence
  gates in both scopes. Support all product categories so incorrect source
  categories do not prevent explicit reanalysis. Weekly processing must preserve
  manual edits; explicit replacement must use a start-of-run revision check.
- Existing product/category/price corrections are shared and durable. Comparison
  selections still use profile records; make listing reference changes shared
  without moving private shopping lists or account preferences. Keep legacy data
  and source ownership intact and retain concurrency checks.
- Reuse InfoTip for secondary copy, show the source retailer as Store, shorten
  labels, add compact reference removal, reduce excess control spacing/focus
  offset, and animate section navigation with reduced-motion support.

### Verification plan

Run offline classification/matcher/analysis/editing regressions and TypeScript
checks. Exercise both real item URLs read-only in local preview plus representative
produce, electronics, uncertain, quantity, reference-removal and persistent-edit
fixtures. Record actual results and limitations below; do not claim live model
accuracy from mocked evidence tests.

### Implemented changes

- The mushroom qualifier exception permits only `whole`/`white` for the generic
  mushroom family. Organic, frozen, stuffed, sauce and other restrictive variants
  remain excluded. Electronics identity patterns are shared by ingestion, the
  matcher and the read-only web facade. They override grocery keyword overlap
  even when an older source row still says Produce. Identity seed changes now
  invalidate matcher builds and analysis snapshots.
- A second mushroom blocker was its existing AI-added `Product of Canada`/SKU
  description. The product overlay discarded every text-edited reference.
  Corroborated origin, grade and SKU metadata can now preserve the original
  matcher identity. Other text edits still invalidate it. Updated database
  callbacks and the overlay index also refresh across development route modules;
  an already-running server no longer keeps the old callback implementation.
- Weekly and individual runs use the same original-offer capture, OCR, model
  extraction, catalog-family verification and field application stages for all
  eligible categories. An unavailable reference classifier is retried on Resume.
  Ambiguous quantities and unsupported changes stay in review. No external
  ingestion invocation or schedule was changed.
- `ENRICHMENT_TEXT_MODEL=auto` prefers an installed, checksummed Qwen 2B text
  model and falls back to the installed 500M model. Explicit choices are supported;
  analysis does not download models. On the two stored source titles/prices, the
  500M smoke test still called AirTag Produce and hallucinated conditions. The 2B
  test returned Produce/227 g for mushrooms and General merchandise for AirTag.
  Its bare `4` quantity for AirTag remains unsupported. These tests took 3.60 s
  and 10.12 s respectively, including startup. They used stored metadata, not new
  screenshots or OCR, and do not establish a general model accuracy rate.
- Weekly work preserves manual edits. Explicit analysis captures the product
  revision and individual category/price seed entries at the start, keeps that
  boundary on Resume, and replaces only corroborated fields. Newer edits are
  retained. Superseded seed entries remain intact for history; later explicit
  edits can become active again, including selecting the same prior value.
  Removed references remain removed until a completed run verifies a replacement.
  Verified non-food identity can clear an inappropriate grocery reference.
- Canonical listing reference choices use a shared namespace in the existing app
  database, with the existing transactional revision checks. Existing private
  records remain as a fallback; new shared records supersede them without moving
  shopping lists, filter/area preferences or complete Custom libraries. Only the
  selected Custom point is shared. Editing/deleting that private library point
  updates a linked shared snapshot only while it still agrees with the prior
  point, preserving intervening listing changes.
- Shared reference snapshots/removals are read in one indexed batch and used by
  item responses, Browse comparisons, filters and sorting. Private preference
  writes do not change the shared comparison generation. Source connections stay
  read-only; product corrections still publish through the worker-owned atomic
  overlay. Source databases are unchanged by editing.
- Store replaces the brand input and comes from the original retailer. The
  editor no longer presents Personal/Shared headings. Compact reference removal,
  smaller focus offsets, inset select carets, hover/click/Escape information
  controls and reduced-motion-aware section transitions simplify interaction.
  Browse retains history-based list restoration. Next's smooth-scroll marker
  preserves its normal route/back scroll handling.

### Measured verification and limits

- Rebuilt the actual matcher-owned snapshot: **2,134 / 19,982** retained offers
  matched, **255** comparable. The 60-item golden set retained **25 / 25 correct
  predictions**, or 100% precision on those predictions and 41.7% fixture coverage.
  A repeat rebuild reported up to date. These are matcher measurements, not LLM
  accuracy claims.
- Both supplied URLs were read in Chromium at **390 px** and **1280 px**. Mushroom
  now displays **Mushrooms, 227 grams**, Ontario, September 2026, with the existing
  low-confidence/approximate relationship. AirTag displays **General merchandise**
  and no grocery reference. Store shows Giant Tiger/Provigo respectively. Neither
  page overflowed horizontally. No product edits were saved during this review.
- Browser suites passed **29/29**, **38/38**, and a final **12/12** analysis/editor
  regression run. The generated browser fixtures now clear only shared listing
  state between scenarios; separate browser contexts within a scenario continue
  to verify shared persistence. Early runs exposed obsolete profile-isolation and
  old-copy assertions. Several starts were interrupted by the installed Next
  launcher reminder; fresh isolated retries completed successfully.
- Offline Python suite: **274 passed**; Node suite: **124 passed**. TypeScript,
  ESLint, Ruff and the production webpack build passed. The final formatting
  check corrected one long assertion in the quota regression test and passed.
  The diff whitespace check passed.
- Current native DAL timings on the real retained dataset (three calls, including
  the first cold call): default Browse **407.9 / 383.2 / 377.6 ms**; mushroom search
  **361.3 / 346.1 / 348.6 ms**; benchmark filter **594.2 / 579.7 / 587.3 ms**.
  No comparable pre-change timing was captured for this task.
- A full weekly capture/model run was not launched. Source-page availability and
  OCR quality remain external constraints. Both small models can make mistakes;
  deterministic identity, source evidence, quantity, catalog and concurrency
  gates remain necessary. Earlier private choices are retained until a shared
  change supersedes them; no conflicting legacy choices were globally promoted.

## 55. Apply the strongest verified field and reference decision — November 20, 2026

### Phases 1–2 checkpoint

- Inspected the current implementation and actual saved runs for 133013 and
  135113. The mushroom run has no issues, confirms series 38, and confirms its
  227 g quantity. Replacement still reports kept because nominal package evidence
  is only recorded when resolving multiple candidate series; the single matching
  mushroom series retains low generic relationship confidence and fails the
  replacement eligibility gate.
- AirTag's saved Qwen result says Personal care and emits an unsupported quantity.
  Its exact captured title contains `GÉNÉRATION`, while OCR reads `GENERATION`.
  Accent-sensitive comparison prevents restoring the verified source title.
  The model-category conflict then blocks every application field, even though
  the verified title independently identifies an electronic device.
- Apply a narrow fix: recognize an explicit nominal package fit for a single
  eligible series without upgrading the published relationship confidence;
  normalize diacritics in evidence comparisons while retaining word boundaries;
  reconcile specific curated identities only when the captured title and OCR
  corroborate them, preserving raw model output and recording the reason. Keep
  price, conditions, quantity, source revision and concurrent-edit gates intact.
- Verify replacement and explicit clearing through the complete saved-result
  application/reconciliation path, including a manually selected Apple reference
  for AirTag. Reuse saved real evidence in isolated tests before applying the fix
  to the actual items. The user explicitly requests implementation and updates
  from completed analysis; no source schema or ingestion schedule changes.

### Implementation and measured results

- Nominal package evidence is now recorded for a single eligible series as well
  as for competing series. The source needs a published label, explicit quantity,
  matching basis and compatible units; ambiguous/multiple sizes remain excluded.
  The generic product relationship keeps its existing approximate confidence.
- Evidence comparisons fold diacritics while preserving punctuation and word
  boundaries. Reconciliation restores the full verified AirTag title and applies
  its specific curated electronics identity only when that title also appears
  in OCR and the source IDs agree. Original model fields remain in the audit,
  with a dated explanation of the category correction.
- Field application no longer discards independently corroborated text, price
  or quantity merely because category needs review. Category conflicts still
  prevent reference replacement; original price/terms and quantity checks remain
  unchanged. Supported non-food identity can clear a reference even while an
  unrelated quantity needs review.
- Added a small fixture containing the reported captures' OCR/model failure
  shapes and a full offline worker replay. Node integration tests run that worker
  and then the actual saved-reference reconciliation API: removed mushroom
  reference becomes series 38, and manually selected Apple for AirTag becomes
  empty. Other tests cover French accents, missing/wrong source evidence,
  substring boundaries, mismatched package sizes and independently applied fields.
- Ran fresh original-page capture/OCR/2B-model analysis on both real items.
  Mushroom completed without issues and changed its saved reference from empty
  to **Mushrooms, 227 grams**. AirTag's raw model still said Personal care, but
  verified source/OCR identity corrected it to General merchandise, saved
  `APPLE AIR TAG` as the corroborated description, and completed with reference
  status **excluded** and an empty saved reference. Its unsupported quantity and
  purchase conditions remain flagged; no unsupported monetary/quantity changes
  were applied. The real AirTag reference was already empty when this run started;
  the manual Apple → empty transition is verified by the offline full-worker test.
- The matcher-owned 1.3.1 snapshot rebuilt successfully with unchanged measured
  coverage: 2,134/19,982 matched, 255 comparable, 25/25 golden predictions correct
  across 60 fixtures. Source flyer/StatCan schemas and external schedules were
  unchanged.
- Offline suites passed **278 Python tests** and **127 Node tests**, including
  clearing an incompatible Custom snapshot without leaving invalid saved data.
  TypeScript, ESLint, Ruff,
  formatting and the diff whitespace checks passed. All **11 focused browser
  cases** and the production webpack build passed. One browser start was
  interrupted by the installed framework's launcher reminder; the retry passed.

## 56. Restrict AI analysis to active Produce offers

### Phases 1–2 checkpoint

- Weekly selection currently uses shopping-week overlap, which admits ended and
  upcoming offers. Individual selection bypasses dates entirely. Category scope
  expanded to all categories in the earlier shared-pipeline work, and neither
  the item API nor its controls enforce the newly requested restriction.
- Restrict the shared worker to canonical Produce products whose offer and
  parent flyer are active at the current instant. Missing or invalid validity
  bounds cannot establish eligibility. Respect saved category corrections and
  specific electronic identities; an item-level date cannot revive an expired
  parent flyer. Recheck before expensive processing and before saving results.
- Reject ineligible individual requests before queueing or reference changes,
  disable their analysis controls, and update weekly help. Keep Browse's weekly
  grouping and retained item/history access unchanged. Version the analysis
  scope so older all-category snapshots cannot resume under the new policy.
- This scope supersedes the earlier ability to analyze retained/non-Produce
  offers, including AirTag. Preserve existing saved corrections and history.
  The user explicitly requests the fix; proceed with implementation and offline
  regression coverage without changing source schemas or external jobs.

### Implementation

- Weekly inventory now checks exact current timestamps for both offer and parent
  flyer dates. Individual runs use the same eligibility gate, including queued,
  restart and resume actions. Unknown/invalid bounds and upcoming/expired flyers
  are excluded. Browse's shopping-week selection remains unchanged.
- Selection uses the canonical category precedence: current manual category
  seed, current shared product corrections, specific identity rules, then source
  category. Corrections from a different source revision are ignored. Only
  Produce enters capture/OCR/model processing; the new analysis-scope version
  prevents resuming older all-category snapshots.
- Recheck the source/category/dates before capture, OCR/model calls and saving.
  The capture browser also checks the analysis-specific validity bounds before
  navigating each offer, covering expiry while a batch waits. This optional
  contract leaves standalone screenshot-pilot selection unchanged. Offers that
  become ineligible are recorded as skipped without applying extracted fields.
- Item responses add parent flyer dates and an analysis ineligibility reason.
  The POST route rejects ineligible offers with 409 before queueing or preparing
  reference replacement. Analyze/Resume controls show the concise reason and
  remain disabled; cancellation and retained activity remain available.
- Read-only verification of the current source snapshot found 695 eligible active
  Produce offers, 12,891 inactive records, 6,761 active non-Produce records and nine
  unpriced annotations. Item 133013 remains eligible; the canonical AirTag item
  135113 is excluded as non-Produce. No live AI job or source refresh was started.

### Verification before the requested category expansion

- The full offline suite passed 293 Python tests and 130 Node tests. Final focused
  runs passed 65 worker tests, 16 scope tests and seven Node eligibility/capture
  tests. TypeScript, ESLint, Ruff, formatting and the production webpack build
  passed. Actual web-query checks agree with Python: Mushroom is eligible and
  AirTag is General merchandise and excluded.
- Browser verification remains in progress: the initial development run hit slow
  profile startup and an outdated copy expectation (corrected); another server
  exited during the framework launcher interruption. These are not reported as
  passing browser runs. Use the completed production bundle for the next run.

## 57. Expand active-flyer analysis to the requested grocery categories

### Phases 1–2 checkpoint

- The user now explicitly adds Meat and poultry (`meat`), Seafood (`seafood`),
  Dairy and eggs (`dairy_eggs`) and Canned and jarred (`canned_jarred`) alongside
  Produce. Keep all current offer/parent flyer validity and evidence checks.
- Move the allowlist and analysis scope version into the existing shared curated
  extraction policy so Python, API/UI eligibility and the browser capture guard
  agree. Reuse the same worker, local model and reference verification for all
  five categories. Bakery, pantry staples and non-food categories remain outside
  this scope. Update help, regression coverage and snapshot settings; preserve
  existing result fields additively. This request authorizes implementation.

### Implementation and measured verification

- The existing curated extraction policy now owns the five-category allowlist and
  `active-grocery-2` scope version. Worker selection, API/UI eligibility and the
  capture browser read that same policy. All categories use the existing original
  offer capture, OCR, small-model extraction/classification, catalog shortlist,
  evidence validation and field application pipeline.
- Effective saved categories still determine eligibility. All five categories
  require active offer and parent flyer dates, including on queued restarts and
  resumes. The browser receives the actual effective category; no Produce label
  is substituted for the newly supported offers. Outside categories remain
  blocked and uncertain references remain unmatched.
- Snapshot settings include the complete sorted allowlist. Reports add
  `excluded_category_count` and retain the legacy exclusion counter additively.
  Weekly help lists the supported categories; unrelated browsing and edits are
  unchanged.
- Read-only current-source verification found 2,110 eligible offers: Produce 695,
  Meat and poultry 570, Dairy and eggs 429, Canned and jarred 226, Seafood 190.
  This verifies selection only; no live weekly analysis job was started.
- The final offline suites passed **314 Python tests** and **132 Node tests**.
  Coverage includes representative chicken, salmon, cheddar and canned beans in
  both weekly and individual workflows, plus expired start/restart/resume for
  every supported category. TypeScript, ESLint, Ruff, formatting and the updated
  production webpack build passed. An initial standalone TypeScript invocation
  overlapped build-generated type replacement; its post-build rerun passed.
- Production-browser verification passed all **15 focused cases**: 12 existing
  weekly/individual progress, cancellation, resume, history and help cases, plus
  three new category/expiry cases. The new checks were corrected to open the AI
  analysis tab before asserting controls; their clean rerun passed. Development
  startup interruptions were avoided by testing the completed production bundle
  against isolated fixtures. Unknown dates and unsupported/uncertain references
  remain deliberately ineligible; no catalog match is forced.

## 58. Navigation and data-workflow review — November 21, 2026

### Phases 1–2 checkpoint: scope and verified findings

The user requests a navigation review, sitemap, page recommendations, consolidated
flyer workflow and practical implementation plan. This section delivers that
design checkpoint. Runtime changes remain proposed; implementation follows a
subsequent authorization under the project working agreement.

Reviewed the README, existing plan and benchmark guidelines alongside the actual
route pages, shared navigation, Settings, flyer refresh, weekly analysis, dataset
management, personal preferences, reference return links and worker/API contracts.
Existing browser tests provide regression scenarios, not newly measured results.

| Finding in the current code | Consequence for the redesign |
| --- | --- |
| `SiteNavigation` links both the brand and How it works to `/welcome`. Settings is marked active on `/settings`, `/data` and `/references`. | Move help to secondary navigation, make the brand return to Browse, and give processing and personal-data pages distinct navigation context. |
| Both `Settings` and `DataManagement` mount `FlyerRefresh`, backed by the same `useDatasetRefresh` implementation and refresh API. | Keep one operational flyer-refresh form, on `/data`. Links elsewhere may point to it. |
| `FlyerRefresh` combines a postal-code preference and a download request. It saves the location when a job is accepted, before completion. | Initially relocate the existing component intact. In a separate step, allow saving a browsing location without downloading; never describe an accepted job as completed. |
| `/data` opens with deletion guidance; refresh is collapsed and analysis is a separate section. | Lead with getting and analyzing flyers. Move cleanup into a secondary Stored data area. |
| `DataPanel` already includes flyer groups, StatCan imports, comparison records, recovery backups, source downloads, refresh tools and attribution. | Reorganize this existing functionality rather than building a second management system. |
| Settings owns personal export/restore; `/references` already has a dedicated searchable CRUD interface. | Move export/restore into Your data and group the reference library there through navigation. Keep the library's own page and direct item links. |
| `/references?from=...` accepts an item return destination, including editor anchors; otherwise it returns to Settings. | Preserve item return behavior and add a safe Your data fallback when the new page exists. Do not repurpose the item `from` contract as a Browse URL. |
| `POST /api/enrichment` accepts lifecycle actions, with no postal/location filter. The worker scans stored active offers in five curated grocery categories. | State analysis scope explicitly. Updating one location does not imply the analysis is restricted to that location or to newly fetched offers. |
| Browse's shopping-week view includes ended/upcoming offers; analysis requires both the offer and parent flyer to be active now. | Explain why some visible offers cannot be analyzed. Preserve eligibility and conservative reference matching. |
| A completed weekly run disables Start; Resume retries unfinished work, while Restart creates fresh processing and retains prior results. | After fetching additional offers, use the existing Restart semantics when needed. Do not relabel Resume as analysis of all new offers. |
| Personal records live in a cookie-linked server profile; some management copy still describes watchlists as browser-stored. Selected custom reference snapshots can affect shared listings. | Correct storage and visibility wording. A private reference library and a shared selected reference are different scopes. |

These are source-inspection findings. No user study, task-time measurement, visual
browser audit or current dataset-count measurement was performed in this review.

### Proposed navigation hierarchy and sitemap

Use this desktop header: **Brand · Search products · Browse · Watchlist · Price
trends · Flyers & analysis · More**. Search remains available on every page.
More contains **Your data**, **Settings**, and **How it works**, in that order.
This removes the duplicate help destination from primary navigation and gives the
processing workflow direct access. Keep the familiar Watchlist and Price trends
names and their current routes; do not add separate cart or product-library pages.

```text
Brand → Browse (restore the current/remembered browsing context)
Search products → Browse results or an item suggestion
Browse                              /                     existing
  Current flyers / Previous flyers  existing URL state    existing
  Product details                   /item/[id]            existing
Watchlist                           /plan                 existing
Price trends                        /trends               existing
Flyers & analysis                   /data                 existing, renamed
  Update & analyze                  /data#update          proposed anchor
  Stored data                       /data#stored-data     proposed anchor
  Sources & tools                   /data#sources         proposed anchor
More
  Your data                         /personal-data        proposed page
    Overview / Export & restore     same page
    Custom references               /references           existing
  Settings                          /settings             existing, narrowed
  How it works                      /welcome              existing
```

On phones, retain a full-width search row and use one labelled Menu disclosure
for the same destinations; keep Browse and Watchlist directly available. Do not
create an additional mobile hierarchy. Use native links, visible current-page
states, keyboard focus, Escape/return-focus behavior for the disclosure, and
44 px touch targets. Verify 320, 390, 768 and 1280 px without horizontal overflow.
Keep header height tracking so sticky offsets and anchor targets remain visible.

The `/data` links are section anchors, not three new pages or a JavaScript tab
system. Keep useful summaries visible and place long activity, records and tools
behind disclosures. Retain existing anchor IDs or provide aliases for old links.
Your data and Custom references share a small Overview / Custom references
subnavigation; `/references` stays a first-class, directly addressable page.

Navigation context: `/data` belongs to Flyers & analysis; `/personal-data` and
`/references` belong to Your data; `/settings` belongs to Settings. Utility pages
must identify their current destination when More/Menu is closed. The shared
navigation must stop identifying every utility page as Settings. Product Back
continues using the existing list/history restoration behavior.

### Page responsibilities and relocation decisions

| Current element | Proposed home and behavior |
| --- | --- |
| Brand → Welcome | Brand → the same context-aware Browse destination as the Browse link; retain `/welcome` under How it works. |
| Primary How it works link | Move into More/Menu and a small help link on the welcome/setup journey. Do not delete the guide. |
| Settings → Location & flyers | First replace the operational form with a direct link to `/data#update`. Later make Settings → Location a save-only browsing preference, with explicit guidance that saving does not fetch flyers. |
| Settings → Custom references | Move the primary management entry to Your data. Retain direct item-editor entry points and a transitional link from Settings. |
| Settings → Your saved data | Move the existing save status, cookie explanation, export and guarded restore controls to Your data. Reuse the same client functions and profile records. |
| Settings → Data management | Replace with the clearly named Flyers & analysis shortcut during migration. Processing is also reachable directly from the header. |
| `/data` → Manage data | Rename the page/title to Flyers & analysis. Lead with flyer freshness, location and the update/analysis journey. |
| `/data` → Fetched data | Rename the section Stored data. Keep retained flyer groups, monthly-average imports, comparison records, counts, pagination and storage. |
| `/data` → Stored files | Keep Recovery backups and Source downloads under Stored data. Distinguish them from personal JSON exports. |
| `/data` → Tools & source information | Sources & tools: show source freshness, StatCan reference month and attribution; expose Update monthly averages and Rebuild comparisons, retaining current API dataset IDs. Force download and technical diagnostics stay advanced. |
| `/references` → Custom references | Keep its name, route, search, add/edit/delete and confirmation behavior. Add Your data context; preserve Back to product when opened from an item. |

Settings should describe existing application preferences, not become a second
data dashboard. Location is the first real preference after the save-only split.
Keep reference geography editable in its existing Browse/comparison/trends
contexts; do not introduce conflicting global geography or move frequent shopping
controls out of those pages. Do not invent theme, account or notification settings
to fill the page. Transitional shortcuts are links, not duplicated action forms.

Your data explains that personal watchlists, shopping lists, custom library and
preferences are server-saved for this browser's cookie profile. Keep global
unsaved/conflict feedback in `UserDataProvider`; moving the management page must
not hide save failures elsewhere. Export is prominent; Restore is a secondary
disclosure retaining validation, pending/conflict guards and explicit replacement
wording. No sign-in or automatic cross-device synchronization is implied.
Personal export is not a backup of flyer sources, shared corrections, AI evidence
or the whole server. State the existing distinction between the private library
and selected references/corrections that affect shared listings.

### Consolidated flyer workflow

```text
Confirm area → Update flyers → Browse offers
                           ↘ Analyze eligible offers (optional) → Review results
```

1. **Confirm area.** Show the saved postal code or the existing server-configured
   default-location behavior. During the initial move, keep the current postal
   field and Save location & refresh semantics. After the preference split, show
   a read-only area summary on `/data` with Change location linking to Settings
   and returning to this workflow. With neither a saved area nor configured
   locations, provide Set location as the first step. Explain that choosing an
   area does not remove other stored locations or records.
2. **Update flyers.** One Refresh flyers action uses the existing protected
   background job. Show last successful update separately from current status,
   offer/flyer counts and partial errors. Keep detailed activity collapsed unless
   opened. A queued job is not a successful refresh. If matching fails after
   ingestion succeeds, say flyers were saved and comparisons need rebuilding.
3. **Choose the next action.** Keep Browse offers available during and after
   processing. Offer Analyze eligible offers after a usable refresh, or directly
   against already stored data. Refresh is a recommended first step, not a hard
   prerequisite. Do not automatically run AI analysis or combine both operations
   into a hidden chain. An unsuccessful refresh need not prevent analysis of
   previously retained eligible offers.
4. **Analyze.** Identify the supported categories from the shared policy:
   Produce, Meat and poultry, Seafood, Dairy and eggs, Canned and jarred. State
   that both flyer and offer must be active and that analysis covers eligible
   stored offers across locations. Preserve Start, Resume, Restart and Cancel,
   their current lifecycle rules and temporary credentials. Display progress,
   failures and cancellation acknowledgement; keep browsing available. Explain
   any blocking job and link to it. Use existing worker locks and job state as
   authority, and discourage starting refresh while analysis runs without
   promising new global locking or automatic queueing.
5. **Review results.** Retain processed/verified/flagged/failed summaries, item
   links, Results & downloads, full evidence download and individual AI analysis
   and Change history tabs. Uncertain fields require review, and some verified
   details apply to shared listings; analysis is not guaranteed accurate. Keep
   existing manual-edit protection, evidence checks and reference safeguards.
   A dedicated flagged-offer queue would require additional result/index work;
   it is a later enhancement, not an existing capability or a phase-one promise.

Present refresh and AI analysis as two related stages with separate statuses.
`useDatasetRefresh` supplies dataset status; `WeeklyAnalysis` owns analysis
polling/lifecycle. Compose their presentation without duplicating pollers or
making token storage durable. Reopening `/data` must reconnect to existing jobs.
After another fetch in the same week, explain when Restart is needed to build a
fresh analysis snapshot; Resume retains the previous snapshot's completed work.

The save-only location step uses the current validated postal format and
`loadPrefs`/`savePrefs`, preserving all unrelated filter/query values. A saved
preference does not prove flyer availability, grant refresh permission or start
a job. Refresh passes the selected postal through the existing API; an empty
selection retains the existing configured-location fallback. Preserve explicit
URL precedence and hydrate personal data before editing remembered preferences.

### Practical implementation sequence and acceptance gates

| Step | Small, reviewable change | Acceptance before proceeding |
| --- | --- | --- |
| 1 | Navigation and workflow placement: update `SiteNavigation`, rename `/data`, move the existing refresh form there, add anchors and update welcome/empty-state links. | Exactly one operational flyer-refresh form; `/settings`, `/data`, `/references`, `/welcome`, `/plan`, `/trends` and item links remain reachable. Search and Browse context, item Back, watchlist badge and running-job reconnect work at phone/desktop widths. |
| 2 | Add `/personal-data`; extract the current export/restore UI into a reusable component and mount it only there; group `/references` with it. Keep Settings relocation links temporarily. | Existing custom references and selected snapshots survive; direct product → library → product returns preserve query, editor anchor and tab. Personal export/restore, pending saves, conflict recovery and cookie explanations retain behavior. |
| 3 | Split browsing location preference from refresh; narrow Settings and show the saved area on the workflow page. | Saving location makes no refresh request, validates and persists through the existing profile, respects explicit URLs and preserves other filters. Refresh uses the saved area or existing default behavior; absent/disabled capabilities remain understandable. |
| 4 | Group `/data` sections around Update & analyze, Stored data, Sources & tools. Improve next-action, scope and progress copy. | No new analysis scope is implied; all lifecycle/download controls remain. Cleanup previews, dependency counts, stale-preview protection, backups, compaction, pagination and permanent-file warnings remain accessible. StatCan attribution remains visible. |
| 5 | Update README, release/onboarding instructions, related links and tests; record measured results here. | Offline affected tests, typecheck, lint, formatting and production build pass. Verify keyboard/focus, search suggestions, no overflow and no duplicate action forms. Record remaining issues rather than claiming acceptance targets have passed. |

Use existing component and route contracts wherever possible. No redirects are
needed for existing page paths. Preserve `/settings?from=<Browse URL>`,
`/data?from=<Browse URL>`, item-origin `/references?from=...`, and established item
hashes. If adding a return parameter for save-only Settings, validate local
destinations against an explicit allowlist; do not introduce arbitrary redirects
or collide with the existing Browse `from` meaning. Carry Browse context through
new utility links without losing it when an anchor is present.

Read the installed Next.js routing/linking documentation before implementation,
as required by AGENTS.md. Leave ingest invocation, source schemas, SQLite owners,
API fields/parameters, saved record keys, external jobs and schedules intact.
`flyers.db`, `statscan.db` and `benchmark.db` retain their separate worker writers;
the personal-data API continues owning `user.db`. Keep server-side protection,
single-flight behavior, idempotency, cache invalidation and failure handling.
No database migration, data deletion or export-format change is required by this
navigation plan. Rollback can restore the old page composition/header without a
data rollback; retain previously supported route paths throughout rollout.

### Verification for this checkpoint and future checks

Measured now: the working tree was clean before review; route/component/API and
worker inspection confirmed the findings above. `rg` is unavailable in this
environment, so file discovery used `find` and text searches used `grep`.
Only this documentation section is changed; no refresh, AI job, source write,
cleanup, external schedule change or runtime implementation was performed.
`git diff --check` passed. A read-only static audit confirmed eight existing page
routes, two `FlyerRefresh` mounts, two direct `/welcome` navigation links, the
analysis action-only request contract, and the absence of the proposed
`/personal-data` page. Runtime suites are not rerun for this documentation-only
checkpoint and no browser improvement is claimed measured.

For implementation, adapt the existing `refresh-ux`, `navigation-refresh`,
`flyer-search`, `welcome`, `weekly-analysis`, `analysis-ux`, `custom-references`,
`user-data`, `data-management`, `data-overview` and `data-pagination` browser
scenarios. Assert underlying results and preserved state, not just new labels.
Use intercepted requests or isolated fixture databases, never live ingestion or
cleanup. Preserve existing offline worker/eligibility coverage; add backend tests
only if backend behavior changes. Run relevant Node tests, typecheck, lint,
formatting and the production build after implementation.

Future acceptance targets: a direct header link to flyer processing, one refresh
form, no refresh side effect when saving location, personal export reachable from
More → Your data, and unchanged filters/loaded count/scroll on the existing item
Back journey. These are proposed verification targets, not usability-study or
performance measurements. This completes the requested review and plan; the next
implementation step remains subject to the project's checkpoint agreement.

### Authorized implementation — November 21, 2026

The user authorized implementation after the checkpoint. Delivered the proposed
page composition and navigation locally, with the existing route paths retained:

- The brand returns to the context-aware Browse URL. Desktop navigation keeps
  Browse, Watchlist, Price trends and Flyers & analysis visible; More contains
  Your data, Settings and How it works. Phone navigation keeps Browse and
  Watchlist visible and puts secondary destinations in the same Menu disclosure.
  The closed disclosure identifies the current utility destination. Native
  links, Escape/focus return, outside-click dismissal, route-change dismissal and
  header-height tracking remain available.
- `/data` is now Flyers & analysis. Update & analyze, Stored data and Sources &
  tools have direct section anchors while existing heading IDs remain. Exactly
  one `FlyerRefresh` form is mounted, on this page. Existing dataset controls,
  group selection/pagination, cleanup previews, confirmations, backups, downloads,
  source information and attribution are retained. Reference update buttons use
  Update monthly averages and Rebuild comparisons without changing dataset IDs.
- `/settings` saves the validated postal-code browsing preference without making
  a refresh request or polling dataset status. It preserves other filters, query
  and reference province, updates the Browse context immediately, and retains
  explicit URL precedence. The workflow shows the selected area and links to
  Settings; an allowlisted `returnTo=/data#update` returns there with Browse
  context intact. Empty postal preferences preserve all-location browsing and
  existing server-default refresh behavior. Settings retains relocation links.
- `/personal-data` groups personal save status and export/restore with the
  existing `/references` library through shared subnavigation. The extracted
  personal-data component calls the existing export/restore functions with the
  same format, validation, pending/conflict guards and global failure reporting.
  Reference-library item return URLs, query, editor anchors and tabs are retained;
  ordinary library visits return to Your data. Copy distinguishes private library
  records, shared selected references and separately managed source/evidence data.
- Analysis is an optional stage against already stored offers. Copy states the
  five supported categories, active offer/parent-flyer requirement, all-location
  scope and Resume-versus-Restart snapshot behavior. Existing lifecycle controls,
  result/evidence downloads and per-item history remain. Starting/resuming analysis
  is discouraged by disabling those controls during a dataset update; cancel and
  downloads remain available. Existing server locks/authorization are unchanged.
- Flyer freshness derives its last successful time from retained successful runs,
  rather than labelling a newer failed fetch as successful. Updated Welcome,
  Browse, Watchlist help, trend source links, README and release instructions to
  point to the new workflow. A measured 12 px Browse overflow at 320 px with a
  populated product filter was fixed by constraining its grid track; an isolated
  browser check measured 332 px before and 320 px after the CSS correction.

Read the installed Next.js Server and Client Components, Linking and Navigating,
and Link documentation before coding. No API implementation, database schema,
source writer, curated mapping, ingest invocation, external job or schedule was
changed. Backend record formats and personal-data storage remain unchanged.

### Implementation verification and limits

- The full Node suite passes **132/132**. Final TypeScript, ESLint and repository
  formatting checks pass. The production webpack build passes, including the new
  `/personal-data` route. `git diff --check` passes.
- Browser coverage uses the existing isolated `/tmp/flyer-web-e2e` databases and
  mocked refresh/analysis requests. An initial sandbox run could not bind its
  fixture server; local execution permission resolved that restriction. Development
  startup then exited during a framework dependency-upgrade notice, producing
  connection-refused failures rather than application assertions. Subsequent
  verification uses the completed production build with a temporary Playwright
  config derived from the repository configuration; no test-runner or dependency
  changes are required in the application.
- The first functioning targeted run passed 18 of 21 cases. Remaining findings
  were the measured filter-grid overflow, a location-reload assertion that needed
  to wait for the new URL, and an incomplete history fixture. Location state now
  also updates its return links immediately after saving. The fixture preserves
  all existing update fields and checks the app's actual date format.
- Reviewed fixture screenshots of Flyers & analysis and Your data at 320 and
  1280 px. The production-browser regression set passed **95/96** initially; the
  remaining mobile Price trends test still expected a direct header link rather
  than opening Menu. Updated that navigation assertion, retaining its active-page,
  province, filter-return and disclosure checks. The final Price trends rerun
  passes **8/8**, including that case. All **96 distinct affected scenarios have
  passed across the final runs**, covering shopping, reference return, persistence,
  workflow, data management and analysis. Phone/tablet/desktop checks cover 320,
  390, 768 and 1280 px; the five new navigation/workflow scenarios all pass.
- No live flyer download, AI inference, source cleanup, deployment, commit or
  external scheduling change was performed. All browser writes and worker actions
  are limited to isolated fixtures. No user-study or task-time improvement is
  claimed; this verifies behavior and layout against the agreed targets.

The implementation checkpoint is complete. Python pipeline suites were not rerun
because pipeline code and contracts did not change; existing Node/API tests and
fixture browser checks cover the preserved integrations. Dependency upgrades are
outside this navigation change. No new flagged-offer queue, location-scoped AI
request, automatic processing chain or data migration was introduced.

## 59. Browse information icons, readable help and Next.js security — November 23, 2026

The user explicitly requested removing Browse product information hovers,
left-aligned readable help, and running `next upgrade --agent=security` followed
by its instructions. This authorizes the following focused implementation.

- Browse tiles suppress the freshness information icon through an optional Tags
  presentation prop. Item-detail help, freshness labels and provenance remain.
- Shared help renders in a body portal with fixed positioning, left-aligned text
  and a preferred left edge matching its trigger. Position is constrained to a
  16 px viewport margin, updates on scrolling/resizing, and moves above the
  trigger when needed. Long content scrolls within the viewport. Portalling
  prevents ancestor overflow containers from clipping help; hover, pin, outside
  dismissal and Escape are preserved.
- Ran the exact requested upgrade command through the local Next executable.
  Its first attempt could not reach npm inside the sandbox; the authorized
  network retry produced the upgrade guidance. Read shared and same-major
  instructions and checked existing branches, commits, worktrees and pending
  dependency/config changes. No equivalent upgrade existed. There is no Git
  remote, so remote branch and provider PR checks were not applicable.
- The tool selected **Next.js 16.4.4 → 16.4.6**, required an exact version and
  `experimental.agentUpgrade: "security"`, and defaulted to a separate worktree.
  Installed and verified those changes in `/tmp/flyer-next-security`, branch
  `security/next-16.4.6`, commit `e30dcd0`. TypeScript, lint and production build
  passed there. Copied only the verified package, lockfile and config changes to
  the current working app and installed them, preserving pending navigation/UI
  work. The current checkout remains uncommitted; the isolated upgrade commit is
  retained separately. No merge or history rewrite was needed.
- Current app verification confirms Next.js **16.4.6**, **132/132 Node tests**,
  lint, repository formatting and production webpack build with TypeScript.
  Browser checks use isolated fixture data; final results are recorded below.
- npm audit reports **nine moderate** findings in the ESLint/TypeScript-ESLint/
  minimatch dependency tree, **zero high or critical**, and **no Next.js finding**.
  These separate tooling advisories are not claimed fixed by this Next.js patch.
  No live flyer/AI processing, database migration, external job, deployment or
  remote publication was performed.

Final browser verification: **20 distinct scenarios passed across runs**. The
first run passed 19/20; the remaining case assumed help was a DOM descendant of
its trigger's panel. Updated help assertions to target the portalled note. A
focused rerun also exposed a button-color transition timing assertion; it now
waits for distinct colors and retains the later comparison value. The final
weekly-analysis rerun passes **6/6**, and final TypeScript passes. Coverage
includes Browse icon absence, retained item help, left text alignment and
viewport bounds at 320/390 px, pin/Escape behavior, Watchlist, navigation and
weekly analysis. Diff whitespace checks pass. The requested success-only upgrade completion
report exited successfully after verification.

## 61. Clear StatCan comparisons and prominent reference products — November 23, 2026

Focused review/checkpoint: the user requests revising existing comparison
presentation. Browse badges omit the product name and add redundant parenthetical
estimate/reference labels. The item page uses BenchmarkLookup, with a plain
reference heading and an internal trend link below attribution. Preserve all
comparison calculations, mappings, personal choices, source attribution, actual
flyer price assumptions and conditional/stale/approximate warnings. Show signed
percentage direction and reference name on Browse; highlight the selected source
product on item pages and add an external StatCan product/geography table link.
Use the existing below/above/near colors with text. Remove the generic StatCan
estimate suffix; keep Custom estimates distinguished from published averages.
This is an explicitly requested presentation revision, not a new pipeline phase.
The official table 18-10-0245-01 and stored dimension metadata identify geography
as dimension 1 and product as dimension 2. Preserve existing work in progress.


Delivered: Browse now shows percentage direction and the reference product name,
with its comparable price basis, geography, month and confidence. StatCan badges
omit the generic parenthetical estimate/reference suffix. Custom references remain
identified as Custom estimates. Near-band colors remain blue, below-average teal
and above-average amber; percentage wording follows the actual sign even inside
the near band. Nonzero differences below 1% retain decimal precision rather than
being displayed as a misleading 0% difference. Conditional, stale, approximate
mapping and flyer-price assumption warnings remain explicit.

The selected product on item pages has a prominent Compared with card, source,
region/month and an external Statistics Canada product/geography link. Existing
internal price-trend links and attribution remain available. Link construction
uses validated numeric source member IDs and the table's product/geography
dimensions; custom references do not show a StatCan product link. The official
table page was accessible during research, but its filtered rendering was not
available through the web reader. Offline checks verify the generated source
member parameters; they do not claim a live interactive source-site UI audit.

Verification: **133/133 Node tests**, **28/28 production browser tests**, ESLint,
repository formatting, production webpack build including TypeScript, and
`git diff --check` pass. Browser coverage verifies removal of the StatCan estimate
suffix while preserving flyer-price assumptions, reference product text and the
external product ID, comparison agreement between Browse and detail, both
390/1280 px layouts, custom selection/removal, unit conversions and back-navigation.
All writes/worker activity use isolated fixtures. No price calculations, mappings,
source APIs, databases, curated data or external jobs were changed in this revision;
pre-existing uncommitted work is preserved.

## 62. Visual benchmark breakdown — November 23, 2026

The user requests a chart/color-led comparison and removal of “verify flyer” and
repeated “price per kg” wording. Replace the two text-heavy price columns with
proportional, zero-based horizontal bars using the same converted prices and
scale, numeric values, and a single shared unit caption. Keep percentage direction,
source product/link, provenance and meaningful assumptions. Use the same compact
bars on Browse. This explicitly requested presentation change leaves calculations,
source data and saved choices unchanged. Missing values must not appear as zero.

Delivered a shared PriceComparisonBars component for Browse and item detail:
paired horizontal bars, neutral reference, teal lower flyer price, amber higher
price, blue near average, numeric amounts, and a single comparison-unit caption.
Both bars use the same zero baseline and scale within each chart. Missing or
incompatible values have no bar; a retained original offer total is explicitly
labelled not comparable. Existing percentage direction, product/source link,
geography/month/confidence and flyer pricing assumptions remain. Removed “verify
flyer” and repeated per-unit text from breakdown amounts and their difference.
The full original StatCan product label and optional historical unit controls are
preserved. No new chart dependency, pricing/API change or source write is needed.

Verification: TypeScript, ESLint, repository formatting, production webpack build
and diff whitespace checks pass. All **28 distinct affected browser cases pass
across final runs**: initial 27/28, with the remaining test updated from a combined
price/unit phrase to the separate chart amount and shared caption; focused rerun
passes 1/1. Tests retain original pricing/unit-conversion assertions, custom and
incompatible reference behavior, editing/persistence and navigation, and now check
bar presence, common maximum, above-average bar proportions, unit caption and
removed wording at 390/1280 px. Reviewed the mobile chart screenshot. Verification
uses isolated fixtures; no live ingest, model run, source migration or deployment.

## 63. Any/below/above reference filter — November 23, 2026

The user requests a simple filter spanning StatCan and Custom references. Add an
additive `average=below|above` URL/API parameter (absence means Any), using actual
percentage sign rather than the near-average tolerance. Resolve the same saved
reference, preview and optional private automatic Custom fallback as Browse,
then constrain the server query before pagination, counts and facets. Preserve
legacy comparison controls. Exclude unavailable/equal comparisons from directional
views. Any keeps all offers. Persist via existing preferences and cache URL keys.

Delivered the visible Price vs average selector with Any/Below average/Above
average, an active-filter chip and existing reset behavior. The additive average
parameter is validated, remembered and included in ordinary URL cache keys.
Directional requests resolve effective comparisons through the existing Browse
resolver before pagination/counts/facets, including shared Custom snapshots,
valid StatCan previews and private automatic Custom fallbacks. Private libraries
are read through a separate read-only user DB connection using the authenticated
profile cookie; responses are private/no-store and vary by Cookie. No library
records or profile IDs are returned. Reference changes invalidate filtered
results. Legacy filters and Any retain their original data-query path.

Each directional request makes one read-only candidate pass and retains matching
IDs and percentage differences for SQL filtering and benchmark sorting; no
unbounded item array is sent to the browser. This adds server work when the new
filter is active; full-production-dataset latency has not been measured. Overall
current/period metadata still describes the original inventory. Source ownership,
API fields, other parameters, saved item choices and ingestion remain unchanged.

Verification: full Node suite **134/134**, followed by **8/8 focused** shared/
preview regressions after the sorting refinement; final TypeScript, ESLint,
formatting, production webpack build and whitespace checks pass. Custom selection
can reverse a StatCan comparison; directional counts precede pagination, exact
zero/removed references are excluded, near-band negative percentages remain
Below, and benchmark sorting includes custom values. Browser tests **5/5** cover
390/1280 px selector interaction, remembered URLs, Any reset, existing preview
agreement and navigation/cache behavior on isolated fixtures. No live refresh,
source write, schema migration, external schedule change or deployment occurred.

## 64. Price-vs-average latency and repeated requests — November 23, 2026

Investigation/checkpoint: each directional request repeats the complete comparison
resolution pass and embeds a large percentage JSON object into per-row SQL
json_extract calls. Sorting, paging and changing direction repeat this work.
Additionally, personal-data notify emits benchmark-choice for every save/status
notification, so filters and watchlists unnecessarily invalidate average results;
the average view also polls every minute and refetches on focus. Fix explicitly
authorized by the user: cache comparison projections by source/edit/reference/
private-library revisions and scope, reuse O(1) SQLite callbacks, and narrow
client invalidation to actual persisted comparison input changes. Preserve normal
Browse polling and expiry/source-change invalidation, privacy and read-only DBs.

Delivered: effective comparison projections are cached in a three-entry process
LRU keyed by the dataset generation, edits/shared-reference revision, area,
current/past weekly scope, private-catalog digest and (when applicable) analysis
history-directory revision. Direction, search, sort and pagination reuse the same
projection. Cache entries expire at the next offer start/end boundary or UTC day
boundary, and generation/input changes rebuild them. SQLite callbacks retrieve
comparison fields and numeric differences with constant-time Map lookups;
large per-row JSON lookup objects and repeated benchmark joins are eliminated
on warm directional requests. Paginated rows reuse resolved benchmark/preview
values. The initial pass avoids per-item provenance-history file reads when no
private automatic Custom matching requires them. Source connections stay read-only.

Client investigation confirmed that personal-data notify broadcasts the same
benchmark-choice event for filter, Watchlist and save-status updates. Average
views now compare only persisted comparison-choice and custom-library values,
wait for pending saves, and invalidate once when those inputs actually change.
They no longer poll the full items endpoint or refetch merely on window focus.
Explicit dataset-change events, reference changes, user filter/paging requests,
retry and reload still fetch current results. Ordinary Browse and search retain
their existing refresh policies. External source changes while an average view
is idle are observed on the next explicit dataset event/request or reload;
there is deliberately no new background polling endpoint.

Measured with read-only runQuery calls on the configured local dataset (no HTTP
or browser overhead): before, Below 3,953 ms, Above 3,498 ms, Below sorted by price
3,193 ms. After, cold Below 2,408 ms, warm Above 160 ms, warm sorted Below 155 ms.
Result totals remain 117 Below and 189 Above, and the resolver build counter stays
at one across direction/sort changes. This is about 20–22x faster for these warm
queries, not a universal latency guarantee. An empty/invalidated process cache
still incurs the initial build; cache state is not shared across Node processes.

Verification: **134/134 Node tests**, TypeScript, ESLint, repository formatting,
production webpack build and git whitespace checks pass. Shared-reference tests
assert one comparison build across direction/sort queries and rebuilding after
reference changes. **13/13 production browser tests** cover filters, persistence,
previews, paging/navigation and search. A new request-count test advances two
minutes, sends ten unrelated reference notifications/focus events and observes
zero extra items requests; a persisted private-catalog update causes exactly one
items request. Tests use isolated fixtures. No live ingest, AI processing, schema
migration, deployment or external job/schedule change was performed.

## 65. Quiet flyer-period preference saves (2026-11-24)

The Current/Previous flyer switch persists Browse filters through the same
personal-data queue as explicit edits. Its successful background save previously
triggered the global “Saved.” message. Filter-only writes now suppress normal
saving/success feedback; all preferences still persist. Non-filter writes emit
success feedback explicitly, and failed saves/conflicts retain their existing
visible recovery controls. Item-edit confirmation events remain supported.

Added a browser regression that observes transient messages during both period
switches, checks the stored period, and confirms that adding a watchlist item
still shows “Saved.”. Verification: 134/134 Node tests, TypeScript, ESLint,
changed-file formatting, production webpack build and whitespace checks pass.
All 18 focused production browser tests pass on isolated fixtures, covering the
new regression, persistence, retries/conflicts and watchlists. An earlier run
lost its final page load when a build replaced the running server's output;
rerunning the full focused suite after the build completed passed.

## 66. Save icons and a clearer welcome page (2026-11-24)

The user requested replacing the global “Saved.” text with an icon because its
banner changes the page height, and revising the welcome page with complete,
readable feature descriptions and no em dashes. The review found that both the
pending-save banner and success message were inserted before navigation. The
welcome page omitted custom references, personal backups and several shopping
and analysis features; its explanation of shared listing references was stale.

Replaced normal save banners with a shared status icon beside the Flyers logo.
The slot always occupies 28 × 28 px, including while idle. Pending personal saves
show a rotating refresh icon; completed saves show a check for 3.5 seconds.
Repeated confirmations renew the timer. Status has accessible text and a tooltip,
and reduced-motion preferences disable rotation. Failures/conflicts retain their
existing error and recovery controls, and never display a successful-save icon.
Filter-only writes now confirm through this icon too, superseding section 65's
suppression of success feedback. Product-detail saves use the same confirmation
event as price/category saves instead of inserting another success paragraph.
Storage formats, API fields, URL state and ingestion behavior are unchanged.

The welcome page now lists ten features: current offers, weekly history,
cross-store comparisons, monthly price trends, Watchlist and list sharing, item
corrections, custom reference prices, flyer downloads, optional AI analysis and
personal backups. Getting-started steps and help use plain language. Supporting
text uses 16 px type with relaxed line spacing and bounded paragraph widths.
Help explains automatic saving, cookie access, export/restore, shared listing
edits and private lists, and preserves the caveat that StatCan averages include
sales and promotions. README descriptions and affected browser save assertions
have been updated.

Verification: 134/134 Node tests, TypeScript, ESLint, changed-file
formatting, production webpack build and git whitespace checks pass. The first
production browser run passed 42/44 scenarios, including all new icon, pending,
failure/retry, timer-renewal and layout checks, plus welcome navigation at 320,
390 and 1280 px. The layout checks measure unchanged document height, content
position, navigation height and indicator width before/during/after success.
Reviewed phone and desktop welcome screenshots. A second run passed 19/20 Browse
and analysis scenarios; one initial-grid count check timed out. The final focused
run passed 9/9 scenarios, including all new icon/welcome checks and reruns of that
desktop grid check and an initially rejected product-edit price write.

One existing price-comparison scenario remains failing: after a manual price
change it expects "$0.75 per kg" but the item has no selected comparison. It
fails at the same assertion on an untouched HEAD snapshot built separately in
/tmp. That baseline also passed the isolated desktop/product-edit reruns and its
complete 5-test product-details suite. No comparison behavior was changed to
hide the baseline failure. These results include reruns, not a claim that every
broad test run was clean. Removed the temporary production Playwright config.
All browser runs used isolated fixtures; no live flyer downloads, AI processing,
source-schema changes, deployment or external schedule changes were performed.

## 67. Documentation and GitHub preparation (2026-11-24)

The user requested a documentation review and a project ready for GitHub.
The user explicitly chose to keep the application unlicensed. This work prepares
local source and checks; no destination repository or hosting target was provided.
Existing save-icon/welcome changes remain
in the working tree.

Review found a 1,300-line README mixing current behavior, setup and historical
changes; stale release instructions said the logo opened Welcome, and several
guides still described browser-only references that did not affect shared
filtering. The environment ignore rule covered only `.env.local`. `ingest.log`
and `flyers.db.lock` remained tracked despite existing ignore entries. No GitHub
workflow, contribution guide or security-reporting policy existed. Ruff's existing
format gate reported 17 files requiring formatting.

Replaced the README with a concise overview, verified commands and documentation
map. Split current instructions into Setup, User guide, Configuration, API,
Operations and Analysis guides, preserving capture/evaluation and operating
details from the previous README. Rewrote Release around GitHub publication,
persistent Node hosting, access controls, staging, backups and rollback. Added a
documentation index and historical notices on the supplied guideline and plans;
corrected architecture, matching and pipeline explanations of shared selections,
private libraries, navigation, source ownership and supported analysis eligibility.
Application reuse remains unlicensed; third-party notices and StatCan attribution
remain explicit. No new application reuse rights were assigned.

Added CONTRIBUTING.md, SECURITY.md, a read-only-permission GitHub Actions workflow,
a production Playwright configuration and `test:e2e:smoke`. CI installs tools,
runs repository/format/lint/type/unit checks, builds with webpack and runs the
7-scenario save/welcome smoke selection against isolated fixtures. It does not
deploy or run live ingestion/model inference. Official Actions repositories were
checked for the workflow's v7 action usage. The known broader price-comparison
failure from section 66 is documented separately; passing smoke is not a claim
that the full browser suite passes.

Fresh-checkout review also found that `next-env.d.ts` is correctly ignored but
the old typecheck script expected it to exist already. Updated `typecheck` to
run the installed Next.js `typegen` command before TypeScript, following its
bundled CLI guide. This generates route/environment declarations without a build.

`check:repo` checks tracked runtime/private files, source size, common credential
patterns and local Markdown file destinations; it also reviews visible untracked
source files. Expanded ignores cover environment variants, runtime logs, Next
build directories and named personal exports while retaining example configs.
Removed only the log/DB-lock entries from Git's index, preserving both local
files. Previous history remains intact. A separate local scan inspected 975
historical blobs across 21 commits and found no matches for the selected private
key/GitHub/AWS/OpenAI credential patterns or historical environment/database paths.
This is a bounded pattern check, not a security audit or proof of no private data.

Applied Ruff formatting to its 17 reported Python pipeline/test files. Compared
every parsed Python AST before/after and found no semantic changes. The original
flyer invocation, source schemas, existing schedules and data were preserved.

Measured verification:

- 134/134 Node tests, 314/314 Python tests and 22/22 ingest self-checks pass.
- TypeScript, ESLint, expanded Prettier checks, Ruff lint/format, the production
  webpack build and git whitespace checks pass.
- The actual `npm run test:e2e:smoke` command passes 7/7 production browser
  scenarios using the new configuration and isolated fixtures.
- The updated typecheck command passes in a separate clean source copy without
  generated declarations, build output, private environment files or databases.
  This check reused the installed dependencies; it was not a fresh npm install.
- Repository checks pass across all 19 Markdown files. Synthetic negative cases
  reject tracked DB/env files, a missing local link and a fake token pattern;
  the repaired fixture passes. Ignore checks retain example configs while
  excluding real env variants, generated state and personal exports.
- The native SQLite module loads locally and reports SQLite 3.53.4. Local
  validation used Node 24.3.0 and Python 3.13.9; GitHub's Ubuntu/Node 24/Python 3.12
  workflow awaits its first hosted run after publication. Target-host installation,
  live dependency advisories, upstream services and production backups are not
  verified by these local results.

There is no configured Git remote. No commit, push, deployment, live ingest,
database deletion, source migration, external schedule change or history rewrite
was performed. The application is prepared for review/commit and publication;
running it still requires the persistent host and operator configuration in
RELEASE.md.

## 68. Remove hosted CI to avoid possible charges (2026-11-24)

The user requested removing or commenting out GitHub CI if it can cost money.
GitHub's billing documentation confirms standard public-repository runners are
free, while private-repository compute beyond included usage can be billed.
Removed `.github/workflows/ci.yml`, superseding section 67's hosted CI setup.
No Actions workflows remain enabled. Retained all local test/build commands and
the production smoke configuration. Updated README, contribution, release and
security guidance to describe local validation, and removed the empty `.github`
directory from the Prettier input list. No hosted workflow was run or remote
account setting changed. Verified repository links/hygiene, formatting and Git
whitespace after removal; application behavior is unchanged.

## 69. Align Browse search with Search products (2026-12-06)

The Browse product filter used a plain search input, while the header's
**Search products** used `FlyerItemSearch` with live offer suggestions. Reused
that component in Browse, adding an optional visible label and named search
landmarks. Browse now shares the same debounce, previews, loading/error/retry
states, arrow-key navigation, Escape dismissal and offer selection. Enter or
**Search** applies the typed query to the grid; selecting an offer opens its item
page with postal/reference context and the existing Back behavior. Kept Clear,
URL filters, saved preferences and archived-period context. Updated the user
guide. No data pipeline or source schema changes were needed.

Measured verification:

- `npm test`: 173 passed.
- `npm run typecheck`: passed.
- ESLint and Prettier checks for all changed TypeScript/CSS/user-guide files:
  passed.
- `npx playwright test tests/e2e/flyer-search.spec.ts tests/e2e/flyer-history.spec.ts`:
  11 passed. Covers matching header/Browse previews, pointer and keyboard
  selection, explicit submission, Clear, filter and Back preservation, archived
  suggestions, recovery and refresh behavior. Reviewed Browse dropdown captures
  at 320px and 1280px; no horizontal page overflow at either width.
- `npm run check:repo` and `git diff --check`: passed.

The sandbox initially blocked the fixture server's local port; browser tests
ran successfully with elevated local-server permission. The first parity test
flow tried to click Browse through the open header dropdown and timed out; it
now dismisses that dropdown with Escape before switching search controls.
The full browser suite was not run; its previously documented limitation still
applies.

## 70. Header watchlist preview (2026-12-12)

Added a cart-style preview to the existing Watchlist navigation link, using the
current rounded white panels, blueberry headings, teal action and shared product
thumbnails. Hover or keyboard focus shows up to five entries across groups,
including typed groceries, quantities, purchased state and explicitly labeled
saved offer prices. Additional entries are counted, with a full-watchlist link
and an empty/unavailable state. The preview reads the existing reactive planner
store without requesting current prices or changing saved records.

Short hover delays and a pointer bridge keep the panel usable while moving into
it. Escape also works for a hover-open panel without moving external keyboard
focus; focus leaving, outside clicks and navigation dismiss it. The item area
scrolls on short viewports while the footer stays visible. Clicking or tapping
the header link still opens `/plan` directly. Updated the user guide.

Measured verification:

- `npm run typecheck`: passed.
- ESLint and Prettier checks for changed application/test files: passed.
- 24 distinct scoped Playwright scenarios passed across final runs of
  `watchlist-preview`, `navigation-workflow`, `watchlist` and `batchwise-branding`.
  Preview coverage includes live saves/removals, empty state, keyboard focus and
  Escape, pointer/outside dismissal, groups, purchased items, five-item limit,
  short-viewport scrolling and touch navigation. Existing coverage checks saved
  list behavior and Browse context. Header layouts passed from 320px to 1280px.
- Reviewed populated preview captures at 320px and 1280px; preview bounds and
  horizontal page overflow checks passed at 320px, 390px and 1280px.
- `npm run check:repo` and `git diff --check`: passed.

Corrected pre-existing ambiguous browser-test selectors for grocery inputs and
the header Search button; the skip-link test now begins at a known focus target
before using Shift+Tab. The navigation test accounts for the preview container.
The sandbox initially blocked the fixture server's local port; scoped browser
checks ran with elevated local-server permission. The full browser suite and
production build were not run for this UI change.

## 71. Watchlist page consistency and shopping views (2026-12-12)

Reviewed the page against Browse, the shared utility-page header and the new
header preview. The previous layout put group settings before adding groceries,
used flat rows with inconsistent price emphasis, and hid thumbnails on phones.
Reused `PageHeader`, existing buttons, disclosure controls and thumbnails. Group
navigation, setup and grocery cards now use the app's white surfaces, quiet
borders, blueberry headings and teal flyer prices. The add-grocery field has a
visible label and precedes collapsed settings. Controls retain touch targets,
with quantities/units/groups arranged for the available width. Saved offers and
calculated estimates retain their separate labels. Unlinked grocery needs use a
neutral status, rather than warning colors.

Added per-group shopping progress and All / To get / Purchased views. These are
presentation filters: saved ordering, quantities, groups, offer snapshots and
sharing options remain intact. Adding a grocery and switching/deleting groups
reset the view to All. Switching groups clears the unsaved grocery draft. When a
checkbox removes its row from the current view, focus moves to the next grocery
or the selected filter. Empty filtered views explain where the saved items are
and offer Show all items. Browse links reuse saved browsing context. Empty groups
do not offer an enabled price-check action or claim prices were checked.

Measured verification:

- `npm run typecheck`: passed.
- ESLint and Prettier checks for changed application, test and user-guide files,
  `npm run check:repo` and `git diff --check`: passed.
- 30 distinct scoped browser scenarios passed across verification runs: the
  27-scenario watchlist/layout/sharing/header-preview/branding run, plus three
  existing Watchlist/tab/disclosure state scenarios. Follow-up runs after the
  phone spacing pass passed all 15 watchlist/layout/sharing scenarios, then eight
  layout/disclosure scenarios and the final five layout scenarios.
- New layout coverage checks view counts, purchased state, progress, keyboard
  focus, filtered empty states, adding from a filtered view, draft reset,
  persistence, touch-target heights, single-row view controls and horizontal
  overflow at 320px, 390px, 768px and 1280px. Existing checks cover price edits,
  original snapshots, group deletion/Undo, references and PDF/email/text exports.
- Reviewed final populated captures at 320px and 1280px. The print layout remains
  separate from screen cards; PDF output passed at phone and desktop widths.

The first new test used Playwright's `check()` on a checkbox whose filtered row
disappears immediately; it now clicks and verifies the resulting view and focus.
Updated two pre-existing sharing-test input selectors to target the combobox
instead of also matching its search form. Browser checks used elevated permission
for the local fixture server. The full browser suite and production build were
not run for this UI revision.

## 72. Confirm group deletion and condense the watchlist (2026-12-12)

Added a native confirmation before deleting a group. It names the selected
group, the item count and the destination group, and states that items are kept.
Empty groups receive an empty-group explanation. Cancel exits before updating
the planner; the last group remains protected. Existing capacity checks and
item/checkmark preservation still apply.

Moved Group settings alongside group navigation. Group names/counts use tighter
controls, and New group/Group settings share available space on phones. Reduced
page, setup and card spacing; the setup heading and add-grocery field share a
row on wider screens. Availability sits with each product heading, offer price
labels share a line, and quantity/unit/group controls and estimates use compact
rows. The redundant Group selector is omitted when there is only one group.
The offer unit is labeled Offers. Item disclosures retain their arrows and
expanded states while dropping redundant Show/Hide text. Inputs and disclosure
targets retain their 44px minimum height. Updated the user guide.

Measured verification:

- `npm run typecheck`, scoped ESLint/Prettier, `npm run check:repo` and
  `git diff --check`: passed.
- 17 watchlist/layout/sharing browser scenarios passed, including confirmation
  cancel/accept at 320px and 1280px, persistence after cancellation, movement of
  checked items after confirmation, last-group protection, quantity corrections,
  saved offer handling and PDF/text/email export behavior.
- Final compact group-control checks passed all 10 layout/confirmation/disclosure
  scenarios, including three existing toggle/disclosure-state checks.
- Reviewed desktop/phone captures. In the two-item fixture, offer/typed card
  heights measured 403/248px at 320px and 261/192px at 1280px. These are fixture
  measurements, not size guarantees for arbitrary product text or open details.
- Layout checks passed at 320px, 390px, 768px and 1280px, including control target
  heights, view-control alignment and no horizontal page overflow.

Browser checks used the local fixture server with elevated port permission.
The full browser suite and production build were not run for this follow-up.

## 73. Compare-other-offers investigation and proposed solutions (2026-12-12)

Status: investigation/design checkpoint only. The user explicitly requested no
duplicate-offer fix yet. No comparison queries, offer grouping, flyer ingestion,
source records, refresh jobs or schedules were changed in this investigation.

Read-only findings from the configured `FLYER_DB` (the Desktop source configured
in `.env.local`, rather than the older repository-root database):

- 8,779 item rows, 37 flyers and nine fetch runs. With the browser's Toronto
  calendar-day interpretation on December 12, 2,487 offers are active and 6,292
  are expired. All active rows were seen in run 9, a successful fetch completed
  December 12 at 13:30:53 UTC (08:30:53 Eastern). Their flyers' successful
  `items_fetched_at` values span 13:30:43–13:30:53 UTC.
- Zero duplicate `(flyer_id, source_item_id)` identities. The schema enforces
  this unique pair; ingest upserts it, de-duplicates repeated response IDs and
  removes disappeared IDs after a successful nonempty flyer synchronization.
  Re-fetching stable source IDs updates rows rather than appending copies.
  New source IDs remain separate source evidence. Empty/error responses can
  retain earlier data, and expired flyers are retained by default.
- Among active price-bearing entries with names, 217 clusters (458 rows) have
  identical stored merchant/name/brand/description/prices/terms/dates/quantity
  and storage facts. Comparing raw payloads too, excluding only delivery IDs,
  artwork URLs and page coordinates, leaves 214 clusters (451 rows; 237 extra
  appearances). Every such cluster is within one flyer, not accumulated copies
  across repeated runs. These are audit candidates; applied product/price
  corrections were not included in this source-only equivalence check.
- Examples: Food Basics' MAXWELL HOUSE GROUND COFFEE at $15.99 has four matching
  appearances in source flyer 8260163; Metro's GAIN LAUNDRY DETERGENT, SOFTENER
  OR BEADS at $8.99 has eight in source flyer 8260765. Each appearance has its
  own source item ID and was fetched on December 12.

Code-path findings:

- `plannerOffers()` reads retained local data. Its search window includes offers
  ending within the previous day and starting within eight days, with a bounded
  result list. Separately requested saved IDs can be expired, so original saved
  offers remain available for display and recovery.
- `ShoppingPlanner` applies `activeOffer()` before passing alternatives to the
  row: complete start/end dates must include today. Consequently, saved expired
  offers stay in the main watchlist but are not offered as current alternatives.
  Validity is calendar-day based; exact timestamp/boundary behavior is not the
  same as a successful internet price verification.
- Neither search nor the client requires a recent successful fetch. An older
  stored offer with still-valid dates can be an alternative. In the inspected
  snapshot all active offers were fetched today, so staleness does not explain
  these particular repeats. Check prices reads local data; it does not fetch.
- The shared `VISIBLE_OFFERS_CTES` suppresses strictly matching republished flyer
  editions. It deliberately retains differing placement/terms, and takes a fast
  path for a single edition. It does not suppress repeated product placements
  inside one flyer. Existing duplicate tests explicitly protect placements.
- The row includes the selected offer once, followed by candidates whose item ID
  differs. Different source IDs for the same stated offer remain visible, and
  only the first eight appearances are displayed. Product queries are token
  searches, not guarantees of equivalent brand/package/conditions.

Proposed plan after authorization:

1. Define a watchlist-specific exact-offer equivalence key using flyer/location,
   all price/package/brand/variant/conditional terms, unknown raw conditions and
   applied corrections. Ignore only delivery identity, artwork and placement.
   Missing or conflicting evidence stays separate. Preserve the shared Browse
   duplicate policy, raw rows and exact saved item IDs.
2. Return additive grouping/fetch metadata and group comparison appearances
   before the eight-row display limit. Retain the selected saved ID as the
   representative when present and keep links to underlying source occurrences.
   Account for aliases before changing any API candidate limit; duplicate rows
   must not crowd unique alternatives out of a bounded query. Show the current
   selection distinctly from actual alternatives.
3. Show per-flyer successful fetch time, using `items_fetched_at`, not just
   `last_seen_at`, `updated_at` or the latest global run. Selective refreshes and
   failed/empty responses make those other timestamps unsafe freshness proxies.
   Keep explicit expiry/upcoming/unverified distinctions.
4. Verify exact repeats collapse while different prices, package sizes, brands,
   membership terms, locations and dates remain distinct. Cover saved aliases,
   manual corrections, missing payloads, candidate limits, selective/failed
   refreshes, time-zone boundaries and original item/back-navigation behavior.

Solution choices:

- Recommended: exact-repeat presentation grouping plus fetch-age labels. Keep
  currently valid older data available with an age warning; offer a recent-only
  filter if wanted. This fits offline use and selective refreshes.
- Strict alternative: the same grouping, with a configured recent-fetch cutoff
  (for example, 48 hours) for alternatives. Older saved offers remain in the
  watchlist, but valid offers from stores not recently refreshed can disappear
  from comparison. The threshold is a proposed policy, not existing behavior.
- A broader product-family comparison could later organize different stores,
  sizes and prices into expandable groups. This requires additional identity
  rules and is a larger change than removing exact repeated placements.

No database cleanup is proposed: the evidence supports repeated source
placements, and source IDs/history/edits must remain usable. Baseline duplicate
tests passed unchanged (six tests). This is not approval to implement the plan.

## 74. Concise, store-grouped email summaries (2026-12-12)

Implemented the separately authorized email update. Email drafts group selected
groceries by store across watchlist groups, preserve individual quantities and
checkmarks, and put unassigned groceries under Choose a store. The summary uses
store/checklist/price/expiry/comparison emoji, combines price and expiry, omits
empty-reference boilerplate and shortens repeated comparison arithmetic. It
retains basis, reference attribution, geography, month, confidence and caveats.
Full plain-text downloads and print/PDF keep their existing detailed group view.

The existing email link uses `mailto`, whose body is specified as plain text in
[RFC 6068](https://www.rfc-editor.org/rfc/rfc6068#section-2). Added Copy formatted
email using both HTML and plain-text clipboard representations, supported by
the [Clipboard write API](https://developer.mozilla.org/en-US/docs/Web/API/Clipboard/write).
Store headings, product names and prices use real bold HTML. Unsupported rich
copy falls back to plain text with an honest message. Preview email shows the
escaped formatted content and also provides a manual-copy fallback. No email is
sent by the app or by the agent. Updated the user guide.

Measured verification:

- Five checklist/email unit tests and six unchanged duplicate baseline tests:
  11 passed. Email coverage includes cross-group store grouping, separate
  quantities/checkmarks, unknown stores, UTF-8, long lists, HTML escaping,
  control-character handling, provenance and price/availability caveats.
- Six sharing browser scenarios passed. They cover phone/desktop store grouping,
  HTML plus plain-text clipboard payloads, bold markup, unsupported-format
  fallback, existing references/custom edits/removal, PDF and text downloads.
  Reviewed email-preview captures at 390px and 1280px; no page overflow.
- TypeScript, scoped ESLint/Prettier and Git whitespace checks: passed.

Browser checks used elevated permission for the local fixture server. The full
browser suite and production build were not run for this email-only change.

## 75. Exact watchlist comparison grouping and fetch-age labels (2026-12-12)

The user authorized the recommended presentation grouping and fetch-age labels.
Implemented a watchlist-specific payload/key that ignores only delivery IDs,
artwork and placement while retaining all unknown terms, source/effective facts
and applied corrections. Groups are scoped to one flyer and its location set;
incomplete payloads/prices/dates stay separate. The existing shared Browse and
republished-edition duplicate policy is unchanged.

Planner search groups before its 500-result limit, prefers requested saved IDs
as representatives and retains every grouped source item-page ID in additive
metadata. Saved rows are still retrieved individually. The client recognizes
saved aliases, keeps the selected item ID, groups before the eight-offer display
limit and marks Current selection explicitly. An expandable appearance count
links to each original item page. Derived group/fetch metadata is omitted from
new saved snapshots; original item IDs, quantities and source links remain.
No source records, database schemas, ingest invocation or schedules changed.

Added per-flyer successful `items_fetched_at` metadata and live relative fetch
labels. Labels identify downloads at least 48 hours old as older data, expose
the exact Eastern-time timestamp on the time element and handle missing/invalid
or implausibly future timestamps as unavailable. Age never filters otherwise
valid offers. Alternative expiry dates are visible; existing client date-validity
filtering and retained expired saved rows remain intact. Updated API/user docs.

Measured verification:

- `npm test`: 202 passed, including seven new comparison/group/fetch-age tests
  and the unchanged Browse duplicate tests. Coverage includes distinct prices,
  quantities, brands, unknown conditions, dates, storage, flyers/locations,
  incomplete payloads, conflicting manual prices, exact source-link retrieval,
  saved aliases, snapshot metadata and fetch timestamps independent of listing
  or item-update times. A 550-repeat fixture retains its distinct alternatives;
  a 502-distinct-group fixture remains bounded and includes the requested saved
  ID with an honest truncation flag.
- 22 scoped browser scenarios passed across comparison, watchlist, layout and
  header-preview suites. New 320px/1280px scenarios use isolated fixture source
  rows and exercise real API grouping, old/unknown fetch labels, expired-offer
  exclusion, source appearance links, Back navigation, switching deals,
  quantities, persistence and horizontal overflow.
- A read-only backup of the configured real source was queried in an isolated
  temporary directory without applying personal correction files. Food Basics'
  four Maxwell House coffee placements become one comparison with all four IDs;
  Metro's separate coffee price remains another offer. Metro's eight Gain
  placements become one comparison with all eight IDs. Successful fetch times
  match the earlier audit. The configured source database was opened read-only
  and was not modified.
- TypeScript, scoped ESLint/Prettier, repository checks and Git whitespace checks:
  passed. Reviewed phone/desktop comparison captures. Browser checks used the
  local fixture server with elevated port permission.

The first new separate-flyer test accidentally created identical republished
editions, which the existing policy correctly suppressed. It now uses distinct
edition evidence to test the new grouping boundary without relaxing that policy.
The full browser suite and production build were not run for this change.

## 76. Plain, readable phone email (2026-12-12)

Simplified the email at the user's request. Store-grouped summaries now put the
product name, quantity, displayed price and expiry on separate lines, with blank
lines between items and store headings. Removed reference, confidence,
comparison, arithmetic and benchmark-footnote text from email only. Kept brief
expired/upcoming labels. A dedicated display-price field avoids carrying the
calculation basis into email while preserving the source price's stated terms.
Print/PDF and full text downloads retain their detailed content.

Formatted copying now uses 22px bold store headings, 18px item paragraphs,
explicit HTML line breaks, 1.6 line spacing and 24px paragraph separation.
Plain email bodies use CRLF breaks, including blank lines, as required by
[RFC 6068 section 5](https://www.rfc-editor.org/rfc/rfc6068#section-5).
The sharing help and user guide explicitly distinguish plain-text email links
from Copy formatted email for larger, bold text.

Measured verification: five checklist/email unit tests and six sharing browser
scenarios passed. Checks cover encoded CRLF blank lines, removal of reference and
comparison content, preservation of item/quantity/store grouping and price
terms, escaped HTML, actual preview font sizes, rich/plain clipboard fallback,
phone/desktop overflow and existing full-text/PDF behavior. Reviewed the 390px
email preview; TypeScript, scoped ESLint/Prettier, repository and whitespace
checks passed. Browser tests used the isolated local fixture server with
elevated port permission. Native iPhone Mail, the full browser suite and a
production build were not run.

## 77. One grocery view and clear all lists (2026-12-12)

Removed the All / To get / Purchased view controls and their filtered empty
states. Each group now shows all its groceries together; checkboxes and shopping
progress remain. Removed the associated filter state, focus-switching code and
unused styles, with a compact gap between the add form and item cards.

Added **Clear all lists** beside the page actions. Confirmation states the total
item count, includes checked-off groceries across every group, and explains that
group names remain and clearing cannot be undone. One saved-plan update empties
all group entries while preserving group metadata, active selection and price
watch rules. The action works from an empty selected group if other groups have
items, and is disabled when every group is empty or saved data is unavailable.
Only a successful clear dismisses the existing item-removal Undo and input draft.
The agent did not clear real user lists or change source databases.

Measured verification: 28 browser scenarios passed across watchlist layout,
group/checklist persistence, navigation preview and shopping sharing. New phone
and desktop scenarios verify cancel leaves saved data unchanged, confirm clears
checked and unchecked groceries in other groups, old Undo is dismissed, group
metadata and price watches survive, and empty lists persist after reload.
Responsive layout checks passed at 320, 390, 768 and 1280px; reviewed the 320px
screenshot. TypeScript, scoped ESLint/Prettier, repository and whitespace checks
passed. Browser tests used isolated fixture databases and elevated local port
permission. The full browser suite and production build were not run.
