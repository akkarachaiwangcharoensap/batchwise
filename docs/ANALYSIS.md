# Optional flyer image analysis

This guide covers the optional capture pilot, extraction evaluation and app analysis.
For the main app, start with [setup](SETUP.md). Runtime downloads happen only during
explicit setup; normal analysis uses installed assets.

## Capture pilot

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
[implementation plan](ITEM_ENRICHMENT_PLAN.md).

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
See the [measured checkpoint](ITEM_ENRICHMENT_PLAN.md#14-authorized-phase-3b-extraction-evaluation).

## Run analysis in the app

Open **Flyers & analysis → Offer Analysis**, review the active week, eligible
offers, stores and flyers, then choose the stores, individual flyers and categories
for **Start Analysis**. Flyers saved by the latest fetch with downloaded data start
checked; other active stored flyers are available too. Uncheck unwanted flyers or
use the store checkbox to include/exclude its flyers. Date ranges and counts show
which offers the selected categories will cover. Changes apply to a fresh start;
**Resume Analysis** uses the original selection saved with the unfinished run.
Weekly and individual item analysis use the same worker:
open the original offer, capture its title/text and screenshots, run English/French
OCR, extract details with a small local model, verify the reference family against
the current catalog, and apply only corroborated fields. Weekly analysis defaults
to eligible offers in Produce, Meat and poultry, Seafood, Dairy and eggs, and
Canned and jarred whose own dates and parent flyer dates are active now.
Expired, upcoming and undated offers are excluded from weekly and individual
analysis, even when they appear in Browse’s shopping-week grouping. Saved
category corrections determine eligibility. The five categories above are checked
by default. **Other categories (experimental)** allows explicit opt-in to the
remaining product categories. Statistics Canada covers a limited product catalog,
so suggestions in additional categories may be inaccurate or have no suitable
reference. The worker still checks active dates, source identity, evidence and
compatible quantities; expanding scope never guarantees a match. Item-by-item
analysis keeps its existing default category limits. Promotion text, page labels,
unsupported links and unpriced annotations are skipped. Missing prices remain eligible for extraction.

Analysis uses CPU text inference and closes Chromium before loading the model.
`ENRICHMENT_TEXT_MODEL=auto` uses Smol 500M to keep memory use small. Set `qwen2b` or `smol500m` explicitly to select one. Checksums are
verified before use; analysis never downloads a model. To install the 2B option,
run `npm run enrichment:setup -- --model qwen2b`. Both models can make mistakes;
identity, category, quantity, price and source evidence checks remain mandatory.
The app stays available while analysis runs.

Analysis is optional and covers eligible offers across all stored locations, not
only the postal code most recently refreshed. You can analyze already stored
offers without downloading again. After fetching more offers in the same week,
use Start Analysis for a fresh snapshot; Resume Analysis retains the existing snapshot.

The page polls progress every two seconds and shows processed/passed/flagged/failed
counts, estimated remaining time and the latest 30 meaningful events. Progress names
the product and store being processed, with a link that opens the item in another
tab. **Cancel analysis** stops the job's owned browser/OCR/model operations; completed
results remain saved. The page shows **Cancelling…** until the worker confirms it,
then **Resume Analysis**. Cancellation errors never imply the job has stopped.

Resume keeps completed products and their counts, then continues each unfinished
product from its saved step. Capture, OCR, extraction, reference and validation
outputs are reused when intact and current. An interrupted operation restarts
that operation. Extraction is saved before reference classification, so a later
reference failure does not repeat extraction. Reference and save failures remain
retryable, with the stopped step and reason; a valid no-match decision does not
require repeated attempts. Older reports reuse only verifiable saved outputs.

Failed and flagged products offer **Clarify this product** from results and item
analysis. Write up to 2,000 characters in **Product description**, such as
“These are navel oranges at $0.84 per pound” or just “Boneless chicken thighs”.
Choose **Update product** to save the description and update that product in its
original weekly or individual run. Missing price/size guidance is advisory: partial
corrections are allowed and omitted values are not invented. **Examples & tips**
keeps optional field-label syntax out of the main workflow. The same primary
button becomes **Retry update** for a saved description awaiting processing, or
**Retry analysis** for an unfinished step without a description. Recovery
keeps unrelated manual corrections. After the product update, it tries an existing
Statistics Canada reference first, then a unique compatible entry from the
submitting profile’s saved custom-reference library. You can override the target
with “Compare with pork shoulder cuts” or `Reference: Mini cucumbers`; that text
does not change the product name, price or package size. Only the selected custom
snapshot is shared. If neither catalogue has a match, **Reference needs review**
explains the missing reference and links to the item editor. Ambiguous references,
incompatible units and unavailable source data receive their own feedback.
A newer reference, area, library or manual product edit is kept. An explicit name,
price or quantity correction replaces the manual value present when it was
submitted. Later manual edits are retained and shown for review. Other products and the saved
flyer/category selection are retained. A targeted retry checks the selected offer’s source and eligibility and uses the current
analysis settings. Other flyers changing or expiring cannot block that retry.

Clarification is shared for the offer, source-bound, and separately labelled user
input. Original OCR and model output remain available; the model receives the
clarification as data. A long original OCR result that cannot fit alongside the
clarification is retained for checks but omitted from that model request, with an
explicit omission marker. User input does not independently verify a price,
quantity or reference. Explicit, single product names, quantities and prices
in corrected offer text take precedence over conflicting source/OCR values
and can update the shared product overlay. Correction reasons retain the user
clarification basis. Ambiguous values and unresolved price bases remain for
review. Membership wording and maximum purchase limits are retained as offer
information. Analysis calculates the advertised price without checking
membership eligibility. Reference assignment checks the corrected product,
quantity and catalog compatibility. Text changes do
not repair model setup, browser or storage failures. When queuing fails after a
successful save, the panel retains the saved clarification/revision for retry.

**Download Results & Activity** is a compact summary of extracted fields, checks and
activity. It omits repeated counters/settings/hashes and raw OCR from log events.
**Results & downloads → Download Detailed Evidence** retains the original diagnostic
payload, including raw OCR and source fingerprints. Verified details are saved to
the shared offer overlay; ambiguous quantities, unsupported changes and conflicting
prices remain for review. Weekly processing preserves manual product edits and
reference selections. **Analyze again** on an individual item explicitly replaces
supported fields from original flyer evidence. It keeps any edits made after the
run started and retains unsupported fields. If an eligible grocery offer is
verified as non-food, explicit reanalysis removes its grocery reference. Offers
classified outside the five default categories cannot start or resume individual
analysis; weekly runs may explicitly include experimental categories. Evidence checks are not an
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
prompt change. Use **Start Analysis** for older produce-only runs; previous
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
analysis continues; **Resume Analysis** retries failed offers using saved capture
and OCR evidence. Ordinary OCR, extraction, validation and transport failures
are recorded per offer and never stop the run just because several occur in a
row. The log explicitly says processing is continuing. A completed run with
failed offers remains resumable. Critical worker failures, such as a CPU model
that cannot start safely, a broken capture worker, exhausted memory/process
resources, or unavailable storage, stop with a specific, sanitized explanation.
Failure messages no longer assume missing dependencies.
The analysis dependencies include `psutil` for process-tree cleanup and portable
memory measurements. Inference is disabled if memory cannot be measured.
`ENRICHMENT_MEMORY_MB` sets the model-server RSS budget: 2048 MiB by default,
with only 2048–4096 MiB accepted. The server stops at 95% of that budget with a
specific memory-limit message; saved results remain resumable. Sampling runs every
100 ms during startup and inference, so short allocation spikes can overshoot
between samples. This is a monitored model-process budget, not an OS-enforced
whole-app memory limit. Chromium closes before the model starts, one request runs
at a time, and inference batches are bounded to 128 tokens (64 per microbatch).
The older 5 GB vision experiment above predates these limits; the same experiment
now stops at its budget. Explicit Qwen selection remains subject to the limit.

Cancellation retains owned descendant identities even if the parent exits first,
then escalates to stop remaining helpers and waits for process cleanup. This
includes Chromium helpers in separate process groups. macOS manages system XPC
services such as VTDecoderXPCService separately; the app closes its browser client
and never kills shared system services by name. Dataset-history scans run on a
bounded read-only worker thread so they cannot block the web cancellation handler.

### Item origin and history

Cards show **AI extracted** (purple) only after completed extraction, and
**Manual price** (amber) next to an overridden price. Manual categories keep their
amber category tag. Imported values, keyword-rule classifications and failed or
unfinished AI attempts have no origin badge. Rules are existing keyword heuristics,
independent of OCR/LLM. AI extracted means suggested details were read; it does not
claim independent verification or approval.

On an item page, the **AI analysis** tab leads with the offer, its outcome and
separate cards for flyer evidence, the AI category and the price reference.
**What needs attention** groups recorded warnings into short labels, preserving
ambiguous extracted text. Saved-change and already-matched-field counts come from
the recorded application result. The five-stage diagram shows recorded processing
states, including missing evidence; it does not show an accuracy percentage.
A confirmed reference family remains a candidate until final compatibility or
saved-reference checks confirm its use. An interrupted newer run cannot inherit
completed stages from an older saved result.

**Suggested details** keeps the extracted values separate from the current saved
offer. Open **Flyer evidence & OCR**, **Original AI output**,
**Reference decision** or **All review notes** for supporting details. Purchase
conditions are not checked and do not block clarification; raw flyer text stays
available in the evidence. Activity starts
collapsed, shows five events per page and keeps longer messages under **Event
details**. **Clear activity** clears this offer’s history across all activity
pages after confirmation; it
keeps current corrections, suggestions, caches and raw run evidence. New events
can appear afterward, including during analysis. Clearing works without model
assets. Hidden manual events remain recorded in the item's audit sidecar;
correction seed files stay unchanged. Explicit item
analysis also asks the pinned local model to classify the verified product name
against a short compatible StatCan catalog list. The matcher selects the series
using the offer's explicit basis, including package-size ties such as the 10 lb
potato bag and the 4.54 kg StatCan series.

**Use source price** appears beside the item actions when its price was manually
changed. It reuses the protected price-reset endpoint and preserves applicable
comparison settings. **Analyze item** / **Analyze again** runs capture, OCR,
the CPU model and validation for that one eligible offer, while both the offer and its parent flyer are active and its category is
supported. Expired, upcoming, undated and unsupported-category offers are excluded. The section shows current progress and offers Cancel and Resume. Item
snapshots live in `PIPELINE_STATE_DIR/enrichment/item-runs/<item-id>/`; they do not
replace weekly snapshots or downloads. Item and weekly runs share one worker/CPU
slot. A blocking run has a link to its controls. Item actions use the existing
local/token authorization and do not save tokens in browser storage. Explicit
item analysis saves corroborated product details and can correct a recorded
quantity or add the verified description. A conflicting price requires a recent
capture and a corroborated single price. Explicit reanalysis replaces only supported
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

### Start and resume

The **Fetch Flyers** and **Offer Analysis** tabs are independent. Fetch flyers,
then optionally analyze stored offers. Downloading flyers never starts analysis
automatically.
**Start Analysis** (teal) always creates a fresh current-week snapshot, captures
eligible item pages and repeats OCR/model extraction. It preserves previous runs,
item history and manual edits. **Resume Analysis** (blueberry) appears for
unfinished current-week work, including paused, cancelled, failed or partial
runs. Resume reuses saved screenshots/OCR/extraction and retries unfinished or
failed offers. A completed run shows Start Analysis alone. Previous-week work
starts with a fresh run rather than resuming an obsolete weekly snapshot.

While running, Start Analysis is disabled and **Cancel analysis** (red) is
available. Wait for cancellation to be confirmed before resuming or starting a
fresh run. Active analysis also blocks flyer updates; active data updates block
both analysis actions. Resume rejects changed weekly source/policy settings;
select Start Analysis to use the current offers and settings. The API still
accepts legacy start/resume/restart actions, and an empty POST keeps its existing
behavior. The weekly UI sends explicit start or resume actions.

**Results & downloads** below progress shows saved offers with store, category
and status filters, five results per page by default, and a 5/10/20 page-size
control. Store choices have search and pagination; long flyer, activity and result
lists are bounded. Choices fold after starting/resuming; open them again to
review or prepare another run. The longer explanation is under **How analysis
works**, and empty results omit unused filters. **Download Results & Activity** contains summary results and
the full activity history; **Download Detailed Evidence** adds full technical data,
OCR and diagnostics. Both are JSON files. The timeline uses plain-language steps,
store logos (or initials), product names and timestamps; raw messages remain under
**Detailed technical logs**. Older events without product/store metadata keep their
timestamp and step without guessing which offer they refer to. The main controls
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

## Reference choices and privacy

Weekly analysis preserves manual listing corrections and selected references.
Explicit item reanalysis can replace supported fields and references only after
checking source evidence, while retaining edits made after the run started.
Failed or uncertain analysis preserves the current choices.

Product details and selected listing reference snapshots are shared across the
app. Lists, filters, reference geography and custom reference libraries belong
to the browser profile. Automatic custom suggestions use that profile's library;
choosing a custom reference for a listing shares only that selected snapshot.
See the [user guide](USER_GUIDE.md#price-comparisons) and
[matching rules](MATCHING.md) for the distinction.
