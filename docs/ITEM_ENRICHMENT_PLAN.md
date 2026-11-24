# Local flyer image analysis and automatic reference selection

> Historical investigation and implementation checkpoints. Earlier category scopes, pilot limits and proposed interfaces can be superseded by later entries. Use [ANALYSIS.md](ANALYSIS.md) for current setup and eligibility.

Phases 1–2 checkpoint, November 16, 2026 (America/Toronto).
**Implementation authorized. Capture and CPU extraction pilots are implemented.**
Sections 13–14 record their measured results. Production matching/storage/UI
phases remain gated on correctness; the tested models do not pass automatic
population requirements.

The user specified a Mac chip, ideally **CPU only, approximately 4–8 GB RAM**.
Treat this conservatively as total machine RAM until a pilot establishes actual
chip, available memory and operating-system headroom.

**User clarification:** grocery cutouts contain no flyer text. The acquisition
design below now requires a text-bearing capture of the original flyer offer.
This superseded the cutout-first proposal. Actual source popup captures and their
limits are documented below; a product photo alone cannot establish offer terms.

## 1. Recommendation and feasibility

Build a resumable worker that examines every selected flyer record, resolves its
source evidence, extracts structured product information, and passes that through
deterministic reference and quantity checks. Keep category, product identity,
reference selection and numeric comparability separate. A classified item can
correctly have no reference or no comparable price.

```mermaid
flowchart LR
  F[Original flyer links] --> C[Browser capture of the correct offer]
  C --> W[Local extraction worker]
  T[Stored flyer facts] --> W
  W --> E[(enrichment.db)]
  E --> M[Deterministic matcher and numeric gates]
  S[(statscan.db)] --> M
  M --> B[(benchmark.db)]
  B --> R[Profile-local display resolver]
  E --> R
  U[Personal Custom references and explicit choices] --> R
  R --> UI[Tiles, item detail, watchlist and exports]
```

The requested flow is enumerate offers → inspect each offer's source page/image →
analyze → store evidence and decisions. Opening a browser and running vision for
every offer has a materially different runtime from processing every record with
caching and selective vision. Make the policies explicit:

| Policy | Behavior | Use |
| --- | --- | --- |
| Fast incremental, recommended | Examine all in-scope records; reuse verified captures/results; open source links for uncached offers; capture/analyze selected evidence within a budget | Routine local runs |
| Full image audit | Capture and analyze every uncached source offer, including already matched and non-food offers; record unavailable evidence explicitly | First audit or deliberate re-evaluation |
| Capture by flyer page, future optimization | Reuse a verified page asset/capture for several offers, only after mapping and readability are proven | Reduce repeated navigation without losing offer text |

Report records examined, images actually analyzed, pages visited and deferred work
separately. Budget-deferred work stays pending. Full audits resume across sessions.
Fast mode is a recommendation for review, not an assumption that the user has
accepted reduced image coverage.

**CPU-only full-catalog vision cannot currently be promised to finish in minutes.**
The DB has 7,356 active offers. At an illustrative two seconds per image, vision
alone takes 4.09 hours; at ten seconds it takes 20.43 hours. A 30-minute full pass
requires about 0.245 seconds per offer before page/network overhead. These are
arithmetic scenarios, not measured model speeds. By comparison, 100 new analyses
take 3.33–16.67 minutes at those hypothetical rates. If full vision and short
runtime are both mandatory, the pilot may find this hardware insufficient.

### 1.1. Simplified screenshot-first pilot

The necessary change is a **capture step before extraction**, not a redesign of
the matcher or source ingestion. Start with a standalone, manual pilot before
building the broader storage/UI designs later in this document:

1. Read 10–20 selected current offer links across 2–3 flyers from the existing DB.
2. Use a fixed Playwright script to open the external source link in one browser,
   one tab at a time. Verify the expected flyer/item rather than capturing a home
   page, stale edition or generic product panel.
3. Locate/zoom the actual offer so its product name, price, size and nearby terms
   are readable. Capture that region with sufficient surrounding context. An item
   overlay showing only the same packshot is not acceptable evidence; locate the
   offer in the flyer instead, or mark capture unavailable.
4. Save the screenshot and a small JSON manifest: source identity/URL, dates,
   capture time, image checksum, viewport/zoom, capture outcome and timings. No new
   production database, refresh hook, app controls or private-reference automation
   is needed to establish capture feasibility.
5. Review all 10–20 captures manually for correct association and legible text.
   Only then extend to the original 50–100-offer OCR/model pilot. Capture failures
   stay explicit; no model attempts to fill missing text from the packshot.

The repository already uses `@playwright/test` and Chromium in E2E tests. That
provides relevant tooling, not a completed source-site adapter or a guaranteed
production browser installation. Pin the browser/runtime and install it explicitly
where the worker runs. [Playwright screenshots](https://playwright.dev/docs/screenshots)
support element and region capture;
[browser setup](https://playwright.dev/docs/browsers) is a separate runtime concern.

This adapter needs source-specific readiness, navigation and capture rules. Wait
for the expected offer, fonts and rendered images/canvas, not merely a page-load
event or an arbitrary sleep. Handle a known consent dialog deterministically;
reject captures obscured by dialogs/spinners/errors. Use a fresh, bounded browser
context, allowlisted navigation and no personal browser profile. Verify source
identity again after redirects and page interactions.

Capturing once per flyer **page** and cropping multiple offers may reduce work.
It is an optimization to verify, not a starting assumption: a flyer viewer can
pan/zoom a canvas or load tiles, so `fullPage` may capture only the visible viewer,
not all flyer pages or readable offer text. Large full-flyer screenshots also
increase memory and shrink text when passed to a model. Start with known item
regions; optimize only after page/coordinate mapping has been demonstrated.

On 4–8 GB, run a small capture batch, close the browser, then run local inference
over those files. Repeating bounded batches avoids keeping Chromium and a model
resident together. Log capture progress separately from extraction progress.
Screenshot capture adds navigation time and source-UI maintenance; the pilot
measures both before making a whole-catalog runtime commitment.

## 2. Verified repository findings

Reviewed the README, benchmark plan/guideline and relevant architecture, ingest,
matcher, jobs, DAL, source corrections, duplicates, reference selection and personal
storage implementations. Source inspection used SQLite `mode=ro` and `query_only`.

| Finding | Design implication |
| --- | --- |
| `flyer_ingest.py` already fetches Flipp's flyer list and item APIs and retains `raw_json` | Use existing structured facts before scraping rendered pages |
| This app's item pages render the stored facts and source images | Opening `/item/:id` does not reveal additional source evidence |
| 14,417 retained offers across 74 flyers; 7,356 active by effective timestamps | Default to active records, with explicit history backfill; these counts precede Browse duplicate suppression |
| `image_url` is null in all rows; 14,412 rows have `cutout_image_url`, all on `f.wishabi.net` | User confirms cutouts contain no text; obtain original flyer offer captures for price/size/conditions |
| 14,412 distinct retained cutout URLs; 7,354 distinct active cutout URLs | URL deduplication currently saves essentially no vision calls; byte-identical reuse is unmeasured |
| Every retained row has `item_url`; sampled links are constructed | A stored URL does not prove a page works or supplies useful evidence |
| 3,980 retained rows have stored unit calculations; 5,464 active rows lack them; 2,462 active rows are uncategorized | Identity and missing quantity are separate, substantial gaps |
| Sample raw payloads have left/right/top/bottom; sampled vertical coordinates are negative; flyer payloads have width/height/thumbnail metadata | Verify coordinates, scale, orientation and full-resolution assets before attempting crops |
| StatCan has 110 products | Extraction cannot create absent published reference products |
| Latest matcher build: 14,417 decisions, 1,478 linked identities, 180 comparable items; matcher 1.1.0 | Its 10.25% identity coverage is not a model-quality result or numeric-comparison rate |
| Matcher already has category/qualifier/unit gates, input-hash reuse and atomic publication | Extend its boundaries instead of bypassing them with model output |
| Existing detached jobs provide locks, protected actions, polling and activity logs | Reuse the job system; no second scheduler or queue service |
| Shared category/price corrections live in curated seeds; Node source connections are read-only | Keep AI proposals separate from source facts and reviewed corrections |
| Custom references are cookie-profile records in `user.db`, with at most 100 entries | Never put custom names/prices/IDs into shared matches or public logs |
| Personal choices include explicit none and unavailable/deleted custom selections | Automatic choices must respect these states |

Relevant code: `flyer_ingest.py:build_item`, `grocery_pipeline/matcher/`,
`grocery_pipeline/jobs.py`, `lib/{db,query,benchmark-lookup,benchmark-display}.ts`,
`lib/{custom-references,custom-comparison,category-overrides,price-overrides}.ts`,
`lib/user-data/`, `lib/datasets/`, `components/BenchmarkLookup.tsx`, and the item
page. Read the relevant installed `node_modules/next/dist/docs/` guides before
modifying Next.js code.

Existing legacy quantity parsing has known decimal-comma/range defects.
`safe_quantity()` and `storedQuantityProblem()` intentionally exclude ambiguity.
Keep their behavior; do not populate legacy quantity columns with model guesses.

## 3. Local inference candidates

Use one small vision model loaded once per run. Reference ranking and arithmetic
should generally be deterministic, without another model call per item.

| Candidate | Proposed role | Limitation |
| --- | --- | --- |
| Quantized SmolVLM-500M-Instruct via pinned llama.cpp CPU backend | First low-memory candidate for 4 GB scenarios | Small size does not establish reliable bilingual OCR or qualifier extraction |
| Qwen3-VL-2B-Instruct Q4_K_M via pinned local runtime | Comparison candidate where 8 GB leaves sufficient free memory | Ollama lists a 1.9 GB artifact; real runtime/projector/context memory is larger |
| CPU OCR plus deterministic parsing, e.g. Tesseract English/French | Baseline and possible fast path | Flyer typography, decimal errors and missing text need evaluation |

These are candidates, not an assertion about the best current model or speed.
Do not start with 4B/8B models, cloud APIs, a vector DB, an autonomous browser agent
or multiple resident models. Model setup/download time is separate from run time.

Primary sources verified during planning:

- [SmolVLM model card](https://huggingface.co/HuggingFaceTB/SmolVLM-500M-Instruct)
  documents the small image/text model, not accuracy on this flyer domain.
- [llama.cpp multimodal docs](https://github.com/ggml-org/llama.cpp/blob/master/docs/multimodal.md)
  list SmolVLM GGUF variants and a multimodal server.
- [Qwen 2B Instruct artifact](https://ollama.com/library/qwen3-vl:2b-instruct-q4_K_M)
  lists quantization, vision input, artifact size and runtime requirements.
- [Ollama structured output docs](https://docs.ollama.com/capabilities/structured-outputs)
  support images plus JSON schemas and client validation. Valid JSON is not proof
  of correct extracted facts.
- [Ollama runner source](https://raw.githubusercontent.com/ollama/ollama/main/api/types.go)
  exposes GPU-layer/context/thread options. Verify CPU-only language and vision
  execution in the chosen version; use a CPU-only build if needed.
- [Tesseract docs](https://tesseract-ocr.github.io/tessdoc/) describe OCR CLI/API
  and language data; its accuracy here remains to be measured.

Start with one inference request, one resident model, bounded context (initially
2–4K only if supported by the actual image/token budget) and short structured
responses (initially 256–512 output tokens). Pin model digest, quantization,
runtime, prompt, schema and preprocessing. Set deterministic decoding where
supported; this reduces variance without guaranteeing identical platform output.
Reject truncation; do not accept partial JSON or silently clip evidence. Benchmark
a small thread-count sweep while keeping the app responsive.

Preflight shows actual backend, model availability and memory headroom. A 4 GB
machine may not fit the model, Next.js, browser and OS comfortably. Report that
as infeasible rather than silently enabling GPU/cloud, swapping heavily, changing
models or weakening thresholds. “CPU only” includes the vision projector.

## 4. Evidence collection and extraction

1. **Inventory a bounded snapshot.** Active records by default, using item-over-
   flyer validity. Explicit shopping-week/history scopes preserve Browse defaults.
   Record the selected denominator, asset availability and pending work.
2. **Identify and check caches.** Use source flyer ID + source item ID + validity
   window and a semantic source fingerprint. Numeric DB IDs alone are not stable.
3. **Acquire evidence.** Open the original source link and capture the correct
   text-bearing offer, reusing only verified exact-input captures. Store source
   association and capture provenance. A verified original page asset may later
   replace repeated navigation/capture, but only after validating page association,
   coordinate units, scale and orientation. A packshot/thumbnail is insufficient.
4. **Bound browser capture.** Use a serial, deterministic source adapter as described
   in section 1.1. Capture first, close the browser, then infer in bounded batches
   on low-memory machines. No autonomous clicking or access-control bypass.
   Broken/constructed links and absent/unreadable text are explicit outcomes.
5. **Cache and inspect images.** SHA-256 bytes, dimensions, MIME, validators and
   fetch time; bounded byte/pixel limits and decompression protection. Preserve
   the original locally; evaluate bounded resized input and one text-crop retry.
   Cutouts may supplement identity but cannot supply missing offer text.
6. **Extract without reference anchoring.** Supply source text and the item image,
   not benchmark prices. Require compact fields, unknown/null and field evidence.
   OCR is supplemental. Never infer invisible price, weight or membership terms.
7. **Validate independently.** Enforce schema, enums, bounds, evidence, numeric
   consistency and contradiction rules. Preserve source, model and accepted fields
   separately. Unreadable/conflicting/ambiguous evidence gets an explicit outcome.
8. **Match and publish.** Apply the reference/quantity rules below, persist reasons
   and provenance, then publish a coherent generation.

Extraction fields: existing 17-category vocabulary; food/non-food/unknown;
original/normalized product identity, brand and language; species/cut/preparation;
freshness and stated/inferred/unknown basis; decisive qualifiers (fat %, organic,
lactose-free, flavoured/processed); package amount/unit/count/multipack; price basis
(package/rate/multibuy/unknown); visible conditions, alternatives and conflicts.
Critical fields have short evidence quotations and source asset/text locators,
optionally tested bounding boxes. Unknown differs from explicitly absent/negated.

Image price reads check consistency; they do not overwrite ingested or manually
corrected prices. Conflicts go to review. Preserve raw quantity tokens and parse
locale explicitly: normalizing `1,5 kg` does not establish which endpoint of
`400–800 g` applies. Multi-product/alternative-size offers usually remain blocked.

Source text/images/HTML are untrusted data, not instructions. The model has no
tools, SQL or filesystem access. Bound inputs and ignore instructions embedded in
ads. Only a configured local model endpoint receives analysis payloads. Asset
fetches permit verified HTTPS source/CDN hosts, validate redirects and reject
private/loopback/link-local targets. The separately configured trusted loopback
model endpoint is not an asset URL. Browser requests cannot supply paths, URLs or
model-server addresses. Network, HTML and image failures are per-item outcomes.

## 5. Classification and StatCan correctness

Extract identity independently of the benchmark catalog: blueberries are still
blueberries when no published blueberry series exists. Generate a bounded candidate
set from the actual catalog, then use reviewed bilingual identities/reference
definitions with required/forbidden qualifiers in version-controlled seeds.
Do not add an LLM reranking call initially. Keep existing curated mapping
precedence and final identity authority; curated matches never bypass numeric safety.
Shared manual category/price edits outrank automatic proposals for those fields.

Hard gates, versioned and independently tested:

- Identity must agree, not merely ingredient/category words: strawberry yogurt,
  jam and cake are not strawberries; coated almonds are not plain almonds; an
  apple printed on juice does not establish fresh apples.
- Fresh/frozen/canned, raw/prepared, species/cut, milk fat/lactose and decisive
  qualifiers must agree where required. Unknown critical fields cannot be filled
  from the reference label. Broader aggregate series need reviewed compatibility
  definitions, never silent relaxation of conflicting specifics.
- Unit dimensions must agree. No inferred density, count-to-mass conversion or
  guessed weight of bags/fruit/chickens. Preserve exact milk package-series rules.
- Reference identity does not establish a comparable price. Numeric comparisons
  require a validated denominator, price basis and conditions; unresolved ranges,
  alternatives and conflicts stay blocked.
- Candidate ties/weak evidence abstain. Never select by desirable price difference
  or substitute a similar product for an absent catalog series.
- Existing geography, same-month national fallback, as-of flyer date, quality,
  staleness and conditional-offer checks apply. Keep basis/confidence/month/area/
  attribution, including that StatCan averages include sales and promotions.

Decision tiers: accepted automatic suggestion, tentative/review, no reference,
and failed/unavailable evidence. Separate extraction/category/reference confidence
from numeric eligibility. Self-reported model confidence and existing 0.85/0.90
token scores are not probabilities. Acceptance uses observable evidence, hard
checks and held-out evaluation.

First delivery keeps image-derived quantities **review-required**. A later numeric
gate can allow supported cases through a separately labelled validated path;
never weaken `safe_quantity()` globally or write into legacy `calc_unit*`. Source
ambiguity requires review even if the model proposes one size. Arithmetic uses
deterministic decimal rules for units, multipacks and multibuy. Preserve established
conversion behavior and explicitly test precision on the new path.

## 6. Personal Custom references and precedence

Shared analysis produces public identity, not personal custom mappings. Resolve
Custom candidates inside the current hydrated profile using its own library.
With at most 100 entries, no embedding service is necessary. The shared Python
worker must not scan `user.db` or copy profile data to `enrichment.db`; the existing
personal-data API remains its only writer.

Custom entries currently have free-text names, amount/quantity/unit, date, area
and notes, without structured identity. “Fruit” is not enough for safe automatic
selection. Add optional user-confirmed identity/category/qualifier metadata and
reusable “use for this product” rules, extending validation/export/restore
additively. Legacy entries stay usable; ambiguous names require confirmation.
Do not create persistent personal records for every analyzed flyer and exhaust the
1,000-record profile limit. Derived suggestions can be computed in bounded views.

Proposed precedence:

1. Explicit removal/rejection or unavailable/deleted Custom selection stays selected.
2. Existing explicit personal reference/quantity choice wins for the same evidence.
   Shared manual price/category edits win for their respective fields. Quantity
   overrides never transfer to another listing.
3. A deliberate personal reusable rule selects its compatible Custom reference.
4. Otherwise use an accepted shared StatCan identity/reference.
5. Otherwise suggest a unique compatible Custom reference when its reviewed
   identity supports it; broad names or ties require confirmation.
6. With no valid candidate, show no reference and the reason.

Show source and automatic/confirmed status. Recompute from current Custom entry
and flyer evidence using the dimension-aware resolver. Edits/deletions, personal
rule revisions, changed item/analysis evidence and explicit resets invalidate
suggestions. StatCan refreshes do not invalidate unrelated Custom estimates.
Personal suggestions affect personal display; shared comparison filters/sorting
must not silently become profile dependent. Never invent Custom prices or history.

## 7. Storage, cache keys and modules

Add optional worker-owned **`enrichment.db`** for reusable extraction evidence.
`flyers.db` remains flyer-ingest-owned, `statscan.db` StatCan-owned, `benchmark.db`
matcher-owned, and `user.db` personal-API-owned. Node source/enrichment connections
are read-only. This extra file isolates slow inference/checkpoints and prevents
costly extraction being lost on monthly source refresh or matcher rebuild.

| Proposed table | Important fields/constraints |
| --- | --- |
| `analysis_runs` | UUID, scope/policies/status, input signature, model/runtime/prompt/schema/preprocessing/config versions, timestamps, counts/timings/memory, generation |
| `item_inputs` | Source key, content/evidence fingerprints, dates, asset-bundle hash; numeric item ID only a lookup hint; unique key/fingerprint |
| `assets` | SHA-256, source association/URL/validator/time, MIME/dimensions, private cache locator, verification status |
| `extractions` | Extraction-key PK, asset/text/version hashes, bounded raw/parsed JSON, validation errors, timings and outcome |
| `item_analysis` | Source key/fingerprint, extraction link, proposed category/identity, validated evidence, conflicts, confidence tier, eligibility/reason, generation |
| `work_items` | Run/input key, queued/running/done/deferred/failed state, lease/heartbeat, attempts/retry/error; unique work identity |

SQL/migrations are future work, after the screenshot/JSON-manifest pilot proves
capture and model feasibility. Add foreign keys and indexes for cache reuse,
item evidence joins and run/status queries. Store image bytes under ignored
`data/raw/enrichment/`, not Git or DB blobs by default. Version-controlled image
fixtures must be self-authored/licensed; real-source evaluation uses an appropriately
managed local manifest/cache with documented provenance.

Proposed package: `grocery_pipeline/enrichment/{inventory,evidence,assets,schema,
extract,validate,identity,persist,evaluate}.py`, migrations and one runtime adapter.
Reuse config/HTTP/DB/lock utilities and extend existing matcher modules rather
than duplicating comparison math. Web additions belong in typed read-only DAL,
existing jobs/dataset modules, a shared personal resolver and evidence/review UI.

Separate caches:

- Assets: exact bytes and source validators, with periodic conditional revalidation
  and explicit refetch because an unchanged URL can serve changed content.
- Captures: source offer/edition/input fingerprint plus capture-adapter version,
  viewport/zoom/crop, time and screenshot checksum. Failed capture attempts are
  retryable failures, not valid cache hits; validate link association before reuse.
- Extraction: bytes + relevant source text + model/runtime/prompt/schema/preprocess.
  Exclude incidental `last_seen_at` from semantic fingerprints.
- Matching: validated identity/evidence + catalog definitions + seed/rule version.
- Comparison: accepted identity/quantity + current source/manual price, geography,
  flyer date, source generation and comparison settings.
- Personal suggestions: profile library/rule revisions, explicit choice and current
  item/analysis evidence; never public cache content.

Monthly price changes should not rerun vision. An identical product image can
reuse visual facts, but never automatically reuse another offer's price, quantity
or conditions. Perceptual hashes can shortlist similar assets, not prove equality
or authorize numeric reuse. Exact-byte deduplication savings remain to be measured.

## 8. Jobs, publication and failure behavior

Extend the registry with optional enrichment work and existing local/token/origin
protection. Identical active requests attach; incompatible scope/model/policies
must not silently attach. Use process locks and durable per-item checkpoints.
Do not hold source transactions, source-writer locks or matcher publication locks
during network/inference. Snapshot inputs promptly and recheck before publication.

Keep private staging/work state for resume; atomically publish coherent validated
read-only generations. Per-item failures can yield an explicitly partial generation
with pending counts; do not call it complete. Last-good results can survive a retry
failure only for identical inputs. Changed inputs cannot reuse old results.
Matcher builds pin the analysis generation and recheck source/analysis/seed
generations before publishing. No multi-file atomicity is claimed: stale derived
generations are suppressed.

Bound retries separately for HTTP/transient model errors and schema/crop repair
(initially one repair attempt). Repeated OOM/timeouts/disconnects trip a circuit
breaker, checkpoint and report deferred work. Cancellation stops new work and
terminates only job-owned children if needed, never an independently managed
Ollama server. Checkpoint/lease recovery must work after crashes and Node restarts.

Start with one inference request and at most two asset fetches; compare serial
fetching on 4 GB. Initial per-image timeout is 60 seconds, with configurable run
duration/item/asset/cache limits; finalize defaults after measurements. Preserve
headroom for the OS/web app. Measure process tree/runtime-server memory, swap and
app latency, not merely Python RSS or model-file size; shared mappings need care.

Proposed CLI names, **not existing commands**: `enrich-items`, `enrich-status`,
`enrich-evaluate`, `enrich-resume`, `enrich-cancel`, with explicit scope and vision/
page policies. Start manually, separately from ingest. A later opt-in enqueue
must not delay/fail flyer ingestion or modify external jobs/schedules. Ordinary
matching works when enrichment is disabled/missing.

Configuration includes opt-in flag, `ENRICHMENT_DB`, trusted local runtime/model
digest, CPU/thread/context policy, directories, run limits/timeouts/retries and
cache retention. Inference dependencies stay optional; no model downloads during
ordinary setup or web requests. Capability status explains missing model/runtime/
memory/disk. Extend user-DB/source path separation to enrichment and its sidecars.

## 9. Progress and review experience

Reuse Settings → Manage data with **Analyze flyer items**, job reconnection,
cancel/resume/retry-failed and a per-item review list. Show scope/policy/model/
backend and whether results are shadow suggestions or active. Poll every two
seconds like current refresh; a browser reload does not restart work.

Stages: inventory → acquiring evidence → extracting → validating → matching →
publishing → complete/partial/failed/cancelled. Show current item/source link,
elapsed time, measured throughput and ETA range after sufficient observations.
Distinguish examined/cached/analyzed/accepted/review/no-reference/no-quantity/
unavailable/failed/deferred plus pages/images fetched. Freeze the run denominator
after inventory. Queued work is not completed analysis; analysis is not a match.

Private JSONL logs include run/item key, stage/attempt, durations, versions and
reason codes. Existing status retains a bounded activity list; provide bounded,
paginated per-item outcomes and private full logs. Public status excludes prompts,
raw tracebacks, paths, cookies and Custom entries. Log concise evidence/reasons,
not chain-of-thought. Initially retain logs seven days consistently with jobs;
pending resumable work/extraction cache must outlive disposable logs as needed.

Item detail shows **AI-extracted suggestion**, confidence basis, evidence source,
conflicts and why a reference was selected/rejected. Shared confirmations use
protected reviewed seeds; personal Custom rules use profile storage. Never
auto-edit curated seeds. Keep editors, attribution, watchlists, exports, URL state,
loaded counts and Back behavior. Verify phone/desktop/keyboard operation.

Extend dataset/job unions additively. A small optional item `analysis` payload
contains generation/status/proposed category/identity/confidence basis/reason;
detailed evidence loads on demand. Accepted shared identities can populate
`benchmark` after gates pass. Keep `category`, source quantity and `calc_unit*`
semantics; proposed categories are separate initially. Existing category facets
must not silently change. Any later analyzed-category filter needs explicit SQL
filter/facet behavior before pagination and its own documented contract.

Include analysis generation in freshness/cache keys and CLI/UI publication
invalidation without losing navigation state. Resolve private Custom suggestions
after profile hydration. Tiles/detail/watchlist/exports use the same resolver;
no per-tile inference or N+1 DB reads. Shared API responses contain no private data.

## 10. Tests and independent correctness evaluation

### Offline unit and integration cases

| Area | Required cases |
| --- | --- |
| Contracts | Invalid/truncated JSON, unknown fields/enums, null/unknown distinction, oversized content, fabricated IDs/evidence, injected instructions, output token limits |
| Classification | English/French/bilingual, missing names, misleading packaging, non-food, plurals/spelling, assorted offers, ingredient-vs-product, fresh/frozen/canned, raw/prepared, species/cut/fat/lactose qualifiers |
| Quantities | Decimal comma/dot, g/kg/lb, volume/fluid oz vs mass oz, counts/dozen/multipacks, package vs rate, ranges/alternatives, members/limits/multibuy/from, unreadable decimals and source-image conflicts; legacy output unchanged |
| Matching | Catalog IDs only, required/forbidden/unknown qualifiers, ties, absent series, curated force-no-match, wrong dimensions, date/geography/quality/staleness/conditional gates and honest no-match |
| Assets/pages | Wrong/stale flyer or item, packshot-only panel, consent/loading/error overlays, unreadable zoom, canvas/tiles, clipped terms, constructed/broken page, redirects, changed assets, image limits, coordinate transforms/neighbor leakage, timeout/access restriction |
| Cache/resume | Identical rerun makes zero model calls; monthly/price-only changes avoid extraction; model/prompt/preprocessing changes invalidate; image reuse does not copy terms; source changes/deletion/reused IDs; cancel/restart/OOM/locks/duplicate jobs |
| Publication | Staging failure, last-good preservation, explicit partial state, generation mismatch suppression, optional DB absence, source DBs unchanged |
| Personal scope | Cross-profile isolation, explicit none/manual/deleted choices win, legacy entries, rule/export/restore/edit/delete, conflicting Custom refs, private logs/data, no profile-record explosion |
| UI/API | Additive contracts, same resolver everywhere, no N+1, progress/reload/cancel/resume/retry, cache invalidation, phone/keyboard, editor and Browse→item→Back regression |

Normal tests fake model transport with canned valid/invalid outputs. Use small
self-authored images/HTML for evidence handling. Real model quality is a separate,
reproducible local evaluation, not a network/GPU requirement in ordinary CI. Avoid
asserting exact generated prose or using the implementation as the answer key.

### Ground truth, splits and metrics

Keep the existing 60-case text golden suite. Start with 50–100 diverse real offers
for the feasibility pilot, then approximately 300–600 labelled cases. Include
negatives, unsupported products, bilingual text, ambiguous quantity and all outcome
tiers. Humans label category, qualifiers, price/quantity basis, valid IDs/none and
expected review/abstention from the evidence; adjudicate uncertainty rather than
forcing positives or trusting model suggestions as labels.

Split calibration and locked holdout by product/offer/asset family and flyer edition.
Republished/near-identical cutouts cannot leak across splits. Fix thresholds before
holdout evaluation; report merchant/language/category slices and fresh-week drift.
Maintain failure regressions and fresh holdouts after tuning.

Report category accuracy/macro-F1, qualifier errors, exact quantity/basis accuracy,
reference identity precision, false-positive count, end-to-end comparison precision,
abstention/review and coverage. Distinguish records from unique evidence bundles,
reference-eligible items and numeric comparisons. Include counts/confidence bounds;
zero predictions is unevaluable, not 100% precision. Test pass rate is not model
accuracy.

**Proposed targets, not achieved results:**

- Category suggestions: macro-F1 ≥0.95 with per-category sample counts. No automatic
  source-category rewrite.
- Automatic shared identity: zero forbidden/cross-dimension safety-case matches;
  target ≥99% precision and a one-sided 95% lower confidence bound ≥99% on
  independent accepted holdout predictions. With zero errors this needs about
  300 independent accepted predictions, possibly more than 600 labelled offers.
  Near-duplicate rows do not provide independent evidence. Undersized or failing
  evaluation leaves the system in suggestions/review mode.
- Image-derived numeric population has a separate ≥99% comparison-precision target
  and zero unsafe quantity/condition violations. Keep review-required until enough
  end-to-end evidence supports it; readable OCR digits alone cannot pass the gate.
- No minimum coverage. Compare old/new decisions on identical frozen inputs,
  report gains and regressions separately, and never loosen gates to meet volume.
- Runtime: provisional routine budget 10–30 minutes, resumable full audit; actual
  feasible scope depends on measured volume/memory/timings. No short full-vision
  promise without a measured pass. Unchanged runs make zero inference calls.
- Measure endpoint p50/p95 before/during analysis on the same host/data and preserve
  browsing responsiveness. Record cold/warm network/extraction/validation/DB time,
  peak process/runtime memory and swap independently.

## 11. Phases and acceptance checkpoints

| Phase | Work | Gate |
| --- | --- | --- |
| 1–2, this checkpoint | Findings, feasibility constraints, architecture and tests | Review this plan before implementation |
| 3a, capture feasibility | Read-only 10–20-offer source-link capture pilot across 2–3 flyers; screenshots and JSON manifest only | Manual verification of correct flyer/item, legible offer text and surrounding terms; actual navigation/capture memory/time; no new production DB or live auto-population |
| 3b, extraction feasibility | Expand verified captures to 50–100 offers; benchmark CPU OCR, 500M and feasible 2B candidates serially after closing the browser | Record hardware/backend/model digests, cold/warm stage p50/p95, peak memory/swap, extraction errors, web latency and projected full/incremental time; select a candidate or declare infeasible |
| 4, contracts/store | Validators, identity/quantity rules, optional DB, CLI dry run, checkpoints and fixtures | Offline safety/idempotence/publication/ownership checks; zero model calls on identical rerun; missing DB supported |
| 5, shadow matching | Generation-aware matcher integration and independent expanded golden evaluation | Review before/after decisions, precision/coverage/bounds; quantities stay review-required; no automatic selection until identity gate passes |
| 6, personal resolution | Optional custom identity/rules and shared profile-local resolver | Isolation, explicit choice precedence, units, edit/delete/export/restore and quota checks |
| 7, jobs/review UI | Existing job extensions, evidence/review/cancel/resume | Accurate logs/progress, restart resilience, authorization and phone/desktop/keyboard/back checks |
| 8, limited release | Enable approved identity tiers only; independent numeric gate | Relevant offline suites/type/lint/build/focused E2E; measured CPU/memory/latency report; docs/config and rollback |

Present **Phase 3 measurements before building the remaining phases**. Hardware
feasibility is the largest uncertainty. If no model fits the budget and accuracy
requirements, preserve useful deterministic/review-assisted processing and state
the unmet full-vision requirement plainly. Apple integrated-GPU acceleration can
be evaluated only if the user later chooses it; it is outside this CPU baseline.

Roll out disabled → dry run/shadow → suggestions → accepted identity tiers.
Rollback disables enrichment and rebuilds the matcher with prior rules; source
facts and curated/personal choices survive. No destructive cleanup is part of this
plan. Document disk bounds and retention preserving active/review evidence and
pending work; manual removal uses protected preview/confirmation rather than
silently piggybacking on source deletion. Never modify external ingestion schedules.

## 12. Verification performed and unknowns

- `.venv/bin/python -m pytest -q`: **125 passed**, 27.28 seconds, offline fixtures.
- `npm test`: **75 passed**, approximately 1.66 seconds, offline fixtures.
- Read-only database counts and code/contract inspection above.
- Ollama executable exists, but no local `/api/tags` server was reachable. No
  model was loaded, installed, downloaded or benchmarked.
- Sample source page/image requests failed DNS resolution in this sandbox; web
  fallback could not fetch them either. **Image readability, page behavior and
  crop coordinates remain unverified.** URLs/coordinates are not visual evidence.
- User subsequently confirmed cutouts contain no text. Revised the plan to require
  original-offer screenshots and a capture-only pilot first; no source screenshot
  has been independently captured or verified yet. This changes the earlier
  cutout-first recommendation; existing test results above precede this doc revision.
- Actual chip/free RAM could not be independently established; CPU-only/4–8 GB
  is the user's design constraint, not a measured host capability.

These are the original planning baseline results. Subsequent authorized capture
implementation and verification follow; the baseline is not a model-quality claim.

## 13. Authorized Phase 3a implementation and measured checkpoint

The user requested implementation after the screenshot-first clarification.
Implemented the bounded capture pilot before adding model/storage/UI phases, as
required by the feasibility-first sequence above.

Delivered a separate `grocery_pipeline.enrichment` CLI and fixed Playwright worker.
It reads the flyer DB with `mode=ro`/`query_only`, selects up to 20 items across
three flyers, and validates exact source item/flyer identity, merchant, product,
price and validity dates against the live popup's source metadata. It uses fresh
browser contexts, one offer at a time; disables optional consent toggles through
known controls, collapses the app promotion, expands known Show more terms, waits
for fonts/images and rejects obscured/clipped/low-resolution evidence. Requests
are restricted to verified source/CDN hosts, checked against private addresses;
arbitrary item URLs/navigation and unrelated trackers are blocked.

Each run saves screenshots, source popup text/description/conditions, hashes,
source fingerprints, runtime identity, atomic manifest/progress and a script-free
HTML review gallery under ignored `data/raw/enrichment/captures/`. The gallery
refreshes during work. Process-held `flock` protects each run; Ctrl+C/SIGTERM
checkpoints work and closes job-owned browser processes. Resume checks source and
image integrity, preserves valid captures and retries failures only explicitly.
Review decisions require notes and bind to exact screenshot bytes; they do not
apply classifications, quantities, prices or benchmark mappings.

**Live-source finding:** the original item popup can supply description/quantity
and conditions not present in the currently stored per-flyer payload. Some enlarged
offer images also contain text, while others are packshots. The adapter therefore
captures the entire text-bearing source popup, not this app or a bare cutout. This
is a tested acquisition path, not proof it contains all terms elsewhere in the
flyer; `conditions_complete` remains false. Full-flyer canvas fallback is not yet
implemented. A failed popup capture must remain unavailable rather than silently
using a photo.

Final measured sample: run `cbfd435a-32ad-4d1f-94b8-c08a446cac5e`, 12 active
stored offers spanning Lufa Farms, T&T and Walmart, adapter `capture-2`:

| Measurement | Observed result |
| --- | --- |
| Successful capture candidates | 9/12; all review-required, no automatically validated quantities/matches |
| Rejected | 2 expanded source-term panels were still clipped; 1 image was missing/below the resolution threshold |
| Initial worker elapsed | 30.95 seconds; command wall time 31.13 seconds |
| Successful per-item median / p95 | 2,512 / 3,778 ms; p95 nearest rank over nine captures; small sample, not a production guarantee |
| Unchanged resume | Remaining work 0, no Chromium launch/network requests; worker rounded to 0.00 seconds |
| Runtime | Node 24.3.0, Chromium 158.0.8127.18, macOS arm64 |
| Actual host | Apple M1 Max, MacBookPro18,4, 32 GiB RAM; not the requested 4–8 GB target |
| OS command memory report | 523,173,888 bytes maximum RSS, zero reported swaps; this command-reported metric is not a measured simultaneous browser-tree peak or a 4 GB feasibility proof |

The earlier preliminary sample saved 11/12 in 52.26 seconds but had not expanded
source conditions. Visual inspection identified the hidden Show more case;
the stricter final adapter rejects those captures when expansion leaves clipping.
Do not treat the earlier success count as the final acceptance result. At roughly
2.5 seconds/capture, thousands of uncached offers still imply hours before any
vision inference. Batch/caching/selected scope remain essential for routine speed.

Verification: **131 Python tests**, **78 Node tests**, and **8 offline capture
browser tests** passed across the final checks. Coverage includes read-only
inventory, multiple flyers, exact-cache/no-browser reuse, source change/deletion,
checksum repair/review invalidation, locks, cancellation/worker failure, report
escaping, URL/address restrictions, metadata conflicts, image failure, obstruction,
clipping, consent controls and expanded terms. Typecheck, targeted ESLint,
Ruff lint/format, changed-file Prettier and whitespace checks pass. No app UI/build
or inference performance pass is implied; existing application code was unchanged.

**Checkpoint:** capture is feasible for the verified popup cases, but the 3/12
failures, manual image review, full-flyer fallback and CPU/memory/model evaluation
remain unresolved. No 500M/2B model was downloaded/run. Tesseract 5.5.2 is installed
with English data but no French data; it was inspected, not benchmarked. Existing
installed larger vision models are not a substitute for the specified memory
budget. Do not advance to automatic population or claim the full enrichment
pipeline is complete. Next work is resolving capture failures and conducting the
planned extraction evaluation before enabling later matcher/personal/UI phases.

## 14. Authorized Phase 3b extraction evaluation

The user requested the next step after the capture checkpoint. Implemented and
ran a separate CPU extraction evaluator, expanded the source pilot to 50 records,
and resolved the previously rejected scroll/narrow-image cases. This remains a
shadow evaluation: no live classification, quantity or reference is applied.

### Capture changes and actual sample

Adapter `capture-3` captures bounded overlapping native scroll positions without
editing the source markup or composing a synthetic flyer. It handles Flipp's
sticky header changing the scroll container's geometry while requiring unchanged
item metadata and offer text. Every screenshot is checksummed; review and reuse
validate the entire image bundle. Extremely long/clipped content is still rejected.
Resolution checks now account for narrow/tall assets: retain actual dimensions,
require a 96-pixel short edge, 180-pixel long edge and minimum pixel area, and keep
legibility review separate. The prior 163×400 stocking image passes this documented
aspect-aware check rather than being discarded solely for width.

Run `3a7e9673-92eb-4fd5-8d09-cdb7623552cd` selected **50 active source records**
across the same three merchants, before Browse duplicate suppression. The initial
pass took 136.46 seconds and captured 40. Targeted retries after the source-layout
fixes produced **47 capture candidates**, including **six two-image scroll bundles**
(53 images total). The last nine-record retry took 38.01 seconds; this is not the
time for a fresh 50-record pass. Three promotional/non-product panels remain
rejected because their displayed title cannot be bound to the selected item.
No failed evidence was substituted with another offer. All captures remain pending
review. This deterministic small sample is not representative population coverage.

### Implemented tooling

- `enrichment:setup --ocr-only` verifies pinned English/French fast OCR data in the
  workspace. It does not download models or change system Tesseract language data.
- Optional `smol500m` and `qwen2b` setup verifies exact archive/model byte lengths
  and SHA-256 hashes before publication; safe archive extraction and a shared
  setup/runtime lock prevent concurrent changes to an executing runtime.
- `enrichment:evaluate` supports OCR and vision, bounded run/item budgets, owned
  runtime lifecycle, per-item JSONL progress, model/prompt/schema/preprocessing
  cache identities and complete image-bundle validation. Correctness warnings
  flag missing units, repeated conditions and omitted source membership/limit
  terms. Cache corruption is recomputed; validation warnings re-evaluate without
  another model call. OCR caching is independent of vision prompt/model/resize.
- Reports keep source images beside outputs, original timings and run history.
  Invalid responses, cancellation, checksum failures and deferred work remain
  distinct. `independent_accuracy` and `reference_precision` stay null without a
  separate labelled evaluation. `automatic_population_allowed` is always false.
- Vision uses a job-owned authenticated loopback llama.cpp server. GPU layers,
  projector offload and operation offload are disabled; all logged layer placement
  plus the multimodal backend must show CPU. A 0.5-second sampler measures server
  RSS. The tool closes the server on completion/cancellation; existing Ollama and
  external ingestion/schedules are untouched. Setup/download time is separate.

Pinned official artifacts: llama.cpp **b12359**; SmolVLM-500M-Instruct **Q8_0**,
revision `72e986006ef53e37cdd3f6d4241c90b0f01df376`; Qwen3-VL-2B-Instruct
**Q8_0**, revision `ea6a11058182570be6436b9a2e4ee7f7b49f908d`; Tesseract fast
English/French data revision `87416418657359cb625c412a48b6e1d6d41c29bd`.
The checked official GGUF repos supplied Q8 artifacts, so the comparison used
those rather than the proposed Q4 candidate. This does not rule out Q4 models
elsewhere, and Q8 measurements must not be presented as Q4 memory measurements.
Official [SmolVLM artifacts](https://huggingface.co/ggml-org/SmolVLM-500M-Instruct-GGUF),
[Qwen artifacts](https://huggingface.co/ggml-org/Qwen3-VL-2B-Instruct-GGUF),
[runtime release](https://github.com/ggml-org/llama.cpp/releases/tag/b12359) and
[server options](https://github.com/ggml-org/llama.cpp/blob/master/tools/server/README.md)
support the selected setup. No remote inference API was used. Optional preprocessing
uses Pillow 12.3.0 from `requirements-enrichment.txt`; the standard ingestion
requirements remain unchanged.

### Measured extraction results

Same M1 Max / 32 GiB host, CPU only, two requested inference threads. RSS numbers
are sampled **server process** resident memory, not full application/OS requirements
or proof of operation under 4–8 GB memory pressure. Cold model downloads were
excluded; local page/model caches and other host activity can affect timings.

| Experiment | Offer evaluations | Output availability | Elapsed | Median / p95 per offer | Peak sampled server RSS |
| --- | ---: | --- | ---: | ---: | ---: |
| Tesseract 5.5.2, eng+fra, original PNGs | 47 (53 images) | 47 OCR transcripts; factual extraction accuracy unmeasured | 27.161 s | 0.363 / 1.615 s | Not sampled by the vision-server monitor |
| SmolVLM 500M Q8, 1024-pixel bound, initial prompt | 47 | 39 schema-valid proposals; 8 invalid/truncated responses | 268.824 s | 4.656 / 10.776 s | 2,348,171,264 bytes (~2.19 GiB) |
| Qwen3-VL 2B Q8, 1024-pixel bound, initial prompt | 3 | 3 schema-valid proposals, with factual mistakes | 83.114 s | 18.066 / 43.055 s | 5,494,341,632 bytes (~5.12 GiB) |
| Qwen3-VL 2B Q8, 768-pixel bound, clarified category/quantity instructions | Same 3 | 3 schema-valid proposals, with remaining mistakes | 51.467 s | 11.909 / 26.431 s | 5,334,958,080 bytes (~4.97 GiB) |

The 768-pixel experiment changed both preprocessing and prompt policy after
inspecting those three cases. It is a development spot check, not a held-out
accuracy comparison. Its cached rerun used **zero inference calls**, three cache
hits and 0.006 seconds worker time; original per-offer times remain in the report.
Run history preserves the measured inference pass when a cached pass replaces
the report's current status. No high-confidence numeric result is inferred from
valid JSON, source-word overlap or a passing test suite.

The final OCR rerun made zero OCR calls with 47 cache hits in 0.117 seconds;
its original 27.161-second pass remains in report history. The local OCR gallery
was verified to show all 47 entries and 53 evidence images. A final owned-runtime
startup/shutdown check confirmed CPU placement without another model inference.

Observed errors are sufficient to reject automatic use, without pretending to
measure population accuracy: the 500M model classified frozen meat lasagna as
produce and returned bare price numbers as quantities; the 2B model returned
regular-price `5.25` as tofu quantity and classified lasagna as meat. Membership
pricing was omitted from some proposed conditions despite being visible in the
source. Clarifying category definitions improved some labels but did not resolve
these failures. Thirty-two of the 39 schema-valid 500M proposals carried unit or
repetition warnings; this warning count is not a labelled error rate. The current
evaluator additionally flags missing visible membership and explicit quantity limits.

### Verification and gate decision

**142 Python tests, 78 Node tests and 10 offline browser capture tests pass**;
typecheck, ESLint, Ruff lint/format, Prettier and whitespace checks pass. New tests
cover all-scroll-image integrity/review binding, narrow assets, schema rejection,
unsupported unit/condition warnings, cache corruption and policy independence,
review/deletion states, runtime cleanup, circuit breakers, cancellation, CPU/auth
flags, bilingual OCR thread limits and failed-download preservation. Ordinary
tests fake inference and require no model download/GPU. The real local reports
were separately generated; the OCR report was opened and verified to show 47
entries and 53 source images. No production build/UI behavior change is claimed.

**Gate outcome:** OCR-first processing with reviewed proposals is the viable next
direction. Neither tested VLM passes the required correctness gate. The tested
2B Q8 setup does not fit a 4 GB total-machine budget; even an 8 GB machine needs
OS/browser/app headroom, and was not directly tested. Full-catalog screenshot/
vision analysis still implies hours. Do not enable automatic classification,
quantity acceptance or StatCan/Custom assignment based on these experiments.

Recommended next scope is deterministic validation of source/OCR text, an
independently labelled holdout and a review workflow. Consider small text-model
classification of OCR only if measured; do not assume that removes the observed
classification errors. A different quantization/runtime or optional GPU experiment
needs its own benchmark, not an extrapolated pass. Production enrichment DB,
matcher changes, personal Custom resolution and app controls remain later gates.

## 15. Weekly app action — November 17, 2026

The user authorized adding the weekly action. **Manage data → Analyze weekly flyer
offers** now inventories every retained offer overlapping the current Eastern
Thursday–Wednesday week, and runs the capture → Tesseract eng+fra → small text-only
CPU model → conservative validation sequence in a durable background job. This
extends the extraction pilot; proposals still cannot populate numeric comparisons
or automatic StatCan/Custom reference selections. Existing high-confidence
name-category rules are a disagreement check, not an independent accuracy label.

The worker processes batches of at most 16 offers, closes Chromium before model
startup, persists checksummed OCR/extraction caches and individual records, and
publishes a small atomic progress index. The app polls counts and recent events;
a protected download assembles all saved records and full snapshot logs. Existing
local/token authorization, same-origin controls and job single-flight apply.

A session defaults to 900 seconds and explicitly pauses with a Resume action.
The development snapshot contains 8,076 offers in 45 flyers. Three saved-image
OCR→500M text-model requests took 11.926 seconds total and approximately 1.06 GiB
peak server RSS, but retained factual mistakes. An all-week first pass can take
hours, plus screenshot time. Session limits preserve usability; they do not meet
the original total-runtime aspiration. Whole-app memory on 4–8 GiB is unmeasured.
See README setup/run instructions and the latest verification entry in
[PLAN.md](PLAN.md) for counts, failure handling and remaining limits.

## 16. Cancellation, compact activity and per-item history

The authorized follow-up adds job-specific cancellation with owned-process cleanup,
compact default exports/activity, named product/store progress, source/manual/OCR
badges, timestamped per-item outcomes/proposals and explicit accuracy warnings.
Cancellation preserves successes for Resume. Default log events no longer carry
counters, run/snapshot hashes or OCR payloads; detailed evidence remains optional.
Manual changes/resets are audited atomically in their existing curated seeds.
Automatic history uses guarded source-scoped files outside the source databases;
stale source versions and stopped workers cannot imply current successful or
ongoing extraction. Legacy classification times remain unknown when unrecorded.

See section 35 of [PLAN.md](PLAN.md) for the implemented controls, cache changes,
measured fixture size reduction, cancellation checks and browser verification.
All automatic proposals remain unapproved; this work does not change the earlier
model-accuracy or full-week runtime limits.

## 17. Item-only eligibility and explicit lifecycle controls

Investigation confirmed that stored item URLs include both product offers and
publisher promotion/page-annotation entries. A shared versioned selection policy
now checks both inventory and live item metadata, with recorded skips rather than
blanket exclusion of missing prices. Verified the supplied Maxi produce URL through
exact dialog capture and actual OCR; a separate promotional entry saved no image.
Capture/policy versions are included in cache identity.

Start/Resume/Cancel/Restart now have distinct actions and colors. Resume requires a
matching saved scope; Restart creates fresh captures/extraction without deleting
prior runs. Downloads are collapsed below progress. See section 36 of
[PLAN.md](PLAN.md) for measurements, tests and the distinction between conservative
selection rules and independently verified classification accuracy.

## 18. Continuous weekly runs and visible comparison assumptions

The weekly worker no longer has a session-wide time limit. The former
`ENRICHMENT_SESSION_SECONDS` setting is ignored; the 900-second behavior recorded
in section 15 is superseded. A run continues through every eligible offer until
completion, explicit cancellation, process interruption or a reported failure.
Individual operation timeouts, cancellation cleanup and resume caches remain.
An existing paused run can be resumed without changing its settings fingerprint.
Already-running workers must finish or be cancelled/resumed to load updated code.

Browse now has a separate display preview when an existing matched reference has
no stored numeric comparison but the item view can calculate a rate estimate.
Shared arithmetic keeps the two views consistent, and the Browse badge exposes
any assumed pricing unit. Preview values do not approve OCR proposals, change
stored benchmark status, or enter benchmark filters. Ambiguous quantities and
conditional offers are withheld; current personal selections/removals take
precedence and cached previews wait for a fresh source generation check.

Origin labels use gray for imported values, blue for existing category rules,
purple for OCR/LLM records and amber for manual changes. Textual outcomes,
per-item history and extraction accuracy warnings remain visible. See section 37
of [PLAN.md](PLAN.md) for the investigation and verification results.

## 19. Produce-only weekly scope

Weekly OCR/extraction now selects only offers categorized as Produce, with saved
manual corrections taking precedence over the imported category. Other categories
and unclassified items are excluded before capture/OCR/model work. Their count is
summarized in progress/export metadata without creating new automatic histories
or large per-item skipped lists. Product/promotion/link checks still apply to
produce candidates, including genuine produce offers without a price.

The scope is part of snapshot settings; old all-category runs require Restart,
which preserves prior evidence/history. Changes to the set of produce candidates
also invalidate Resume. This supersedes earlier all-category scope descriptions
and section 18's statement that an unchanged historical run can always resume.
See section 38 of [PLAN.md](PLAN.md) for verification. No full-week runtime or
classification-accuracy improvement is claimed from this narrower scope.

## 20. Portable CPU setup and slow-offer recovery

The reported failure was three 45-second model HTTP timeouts, after verified CPU
inference had already processed offers. It was not a GPU requirement or absent
Tesseract/model installation. Weekly text inference now defaults to 180 seconds
per offer, configurable up to 600, and discards a timed-out owned model server
before processing another offer. Timeouts remain failed/retryable item outcomes
without triggering the systemic-runtime circuit breaker. Existing saved-run
identity and successful extraction caches are preserved when only timing changes.

Setup selects pinned, checksummed CPU packages for macOS/Windows/Linux on x64/ARM64,
with a version-checked configured local b12359 executable route for other compatible
systems. Binary discovery/availability follow manifest paths while retaining the
legacy Mac layout. Portable locks, read-only Windows process liveness, owned-tree
cancellation, Python launcher paths and UTF-8 handling remove Unix-only assumptions.
Model logging is reduced to informational output; CPU model-buffer placement is
still verified and GPU buffers fail verification. Optional psutil measurements are
unknown when unavailable. Public errors use allowlisted causes rather than a
blanket setup warning. See section 39 of PLAN.md for tests and native measurements;
Windows/Linux fixtures are not native execution or low-memory acceptance results.

## 21. Offer failures are recoverable regardless of their count

The remaining three-generic-extraction-errors threshold is removed. OCR failures,
malformed/invalid extraction output and dropped model responses are saved as
individual failures; later produce offers continue, and Resume retries failures
while retaining successful caches and OCR evidence. Transport failures dispose
of the owned server before another offer uses it. Per-offer logs explicitly say
continuing; partial completion reports the failed-offer count and offers Resume.

Critical failures are identified at worker boundaries, rather than inferred from
an error streak: model startup/CPU safety, capture-worker infrastructure, missing
OCR executable, unavailable storage/permissions or exhausted memory/process
resources. These stop with safe actionable codes/messages and retain saved work.
This supersedes section 20's systemic-error circuit breaker and historical
three-error behavior. See section 40 of PLAN.md for the checks.


## 22. Simplified item results, activity clearing and individual analysis

Supersedes the older source/rule/OCR outcome badge wording in sections 16–18.
The only extraction badge is **AI extracted**, for a completed extraction with or
without review notes. It is an extraction claim, not independent verification.
Failures and unfinished attempts appear inside **AI results & activity**, not as
item badges. **Manual price** sits beside an overridden price; manual categories
keep their existing amber category tag. Keyword rules are independent of AI and
need no extra origin badge.

The item view now supports clearing its listed activity, directly restoring the
source price, and starting/resuming/cancelling analysis of this specific Produce
offer. Clearing retains current corrections and extracted suggestions, caches,
raw run logs and other item histories. Automatic events are cleared atomically;
manual events already listed are hidden using source-key/timestamp fingerprints,
without editing correction seeds. New events remain visible. The action validates
the current source identity and takes correction/history locks.

Individual analysis uses the weekly engine's capture/OCR/CPU-model/validation and
failure handling with explicit item identity, preserving the Produce restriction.
It can process a retained expired offer. Snapshots and latest pointers are isolated
under enrichment/item-runs/<id>, while audit history and the global enrichment
worker/CPU lock are shared. Resume validates the same source/settings; a different
active scope cannot be silently attached. Existing local/token protection applies
to analysis, cancellation, activity clearing and price reset. UI progress polls the
item-scoped status; completion refreshes item and browse metadata. Suggestions are
not automatically applied. See docs/PLAN.md section 41 for verification results.

## 23. Capture obstruction recovery and useful failure explanations

Capture now rechecks an obscured popup for up to 1.2 seconds so a transient source
transition can settle. The overall per-offer time limit and existing exact-item,
source-terms, clipping and visibility checks remain in effect; persistent unknown
overlays are never removed or accepted. Capture failures retain their actual phase
and a code-specific public explanation from a shared allowlist. Item UI explains
when OCR and model inference did not run. Matching old audit failures receive a
safe displayed explanation and corrected final stage without rewriting evidence.
See PLAN section 42 for the diagnosed item, live observations and test results.


## 24. Profile-specific Custom fallback after analysis

Supersedes the older blanket statement that analysis cannot supply a comparison
default. Extraction proposals still do not write prices, quantities, categories or
manual reference choices. The comparison layer retains StatCan product matches
first; otherwise source-current completed Produce analysis can enable a default
from the active profile's Custom library. The extracted product/category must
agree with the item and have no identity/category review warnings. Exact normalized
product identity, compatible known units and a unique candidate are required;
ambiguous/no matches remain empty. Missing quantities never produce invented
numeric Custom comparisons. Existing personal selections and removals take priority.

Browse and item comparison views share the same pure matching policy, use current
Custom values and label the automatic default as an approximate personal estimate.
No default is saved as a manual selection; reset restores the default, and library
changes/removal resolve it again. Private Custom references never enter the shared
OCR job, source databases or analysis reports. Cached Browse provenance is withheld
until refreshed, including fallback eligibility. No model calls or ingestion
schedule/schema changes are needed. See PLAN section 43 for verification.


## 25. Verified-source identity and bilingual organic Garlic fallback

Supersedes section 24's dependency on the model copying the product title exactly.
Completed current-source validation has already verified the exact live offer at
capture. Custom reference identity now uses that flyer title, even if the small
model mistakenly reads a merchant name. This does not correct or hide its proposal
or review notes. Category conflicts, failed/incomplete/stale capture/extraction and
invalid outputs remain excluded; clear activity does not erase this eligibility.

A small version-controlled alias vocabulary maps ail to garlic and biologique/bio
to organic. Pipe-separated bilingual segments count as one product only if they
normalize to the same identity and qualifiers. A unique specific Custom match wins.
For an explicitly organic offer, a general version of the same Custom product is
allowed with a visible approximate organic-versus-general note. No reverse organic
inference, other qualifier substitution, alternative-product matching, unit change
or tie-breaking guess is permitted. StatCan and explicit personal choices retain
priority. Browse displays an automatically selected reference even with no numeric
comparison. Missing source quantity is not replaced with the model's guessed
quantity. See PLAN section 44 for the real-item diagnosis and validation.


## 26. Remove-then-reanalyze workflow and corroborated field reconciliation

Supersedes the earlier blanket removal priority for explicit item reanalysis:
manual product selections remain protected, while an accepted Analyze again or
Resume on that item restores automatic mode after a removal for the initiating
profile. Failed enqueue/cancel/activity actions and weekly jobs do not restore it.
An additive personal referenceMode marker preserves quantity/pricing preferences
and survives reloads. Later manual selections/removals win. Use suggested reference
can restore the same mode directly without a new model run.

Fresh and cached valid model fields now undergo bounded deterministic
reconciliation. The product can be corrected from the verified capture title only
when the source item/flyer/title agree and that full title also appears in OCR.
Repeated condition entries and OCR-confirmed date-only validity entries are
removed; price, quantity, category, genuine restrictions and unsupported conditions
are not silently repaired. Original model fields remain in run evidence. Compact
field-origin notes and a reconciliation version accompany the corrected proposal,
which is revalidated, and activity records any evidence corrections. This improves
reported fields, not independent model accuracy. Numeric comparisons still require
an existing or user-confirmed flyer quantity. See PLAN section 45 for evidence and
regression results.
