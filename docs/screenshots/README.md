# App screenshots

These browser captures were taken December 6, 2026 from a local production build.
They use existing flyer and Statistics Canada data, with sample Watchlist and
shopping-reference selections saved through the UI in an isolated personal
database. Source databases were opened read-only; capture did not download source
data, run analysis, edit products or send email. Retailer artwork may load from
its original image servers.

Browse shows the retained **November 19–25, 2026** shopping week. The comparison
uses a **September 2026 Ontario** observation for a saved orange offer whose sale
ended November 25. Price trends and shopping references also show imported
September observations. Capture date, flyer validity and source reference month
describe different things; these are historical examples, not current offers.

- [Browse](browse-desktop.png): product photos, category/store filters, calculated
  comparable prices, visible caution labels and the selected retained week.
- [Flyer search](browse-search.png): suggestions for stored offers within Browse's
  selected week and filters.
- [Price comparison](price-comparison.png): shared quantity, source, geography,
  month, confidence and comparable prices for an example offer.
- [Watchlist](watchlist-desktop.png): a saved, expired offer alongside a typed
  grocery need; the expired label is retained.
- [Fetch flyers](fetch-flyers.png): the postal-code step of the guided download.
- [Mobile watchlist](watchlist-mobile.png): the same sample list at 390px.
- [Price trends](trends-desktop.png): the source product catalogue and monthly
  apple price history for Ontario, including unavailable months as gaps.
- [Statistics Canada search](trends-search.png): suggestions from the imported
  source catalogue, separate from flyer search.
- [Shopping references](shopping-references.png): three selected products,
  published units/months, list preview and print, download, copy and email actions.

Retailer images remain the property of their respective owners. Exact routes,
viewport sizes, search drafts, example identities and source provenance are in
[capture.json](capture.json). Full-page Watchlist images can be taller than their
recorded browser viewport.

## Reproduce

Install the project's development dependencies and Playwright Chromium as in
[Contributing](../../CONTRIBUTING.md#development-setup). This gallery needs loaded
flyers and monthly averages, including at least one high-confidence numeric
produce comparison. The script first checks the current shopping week, then
chooses the newest retained week with a usable comparison. It never changes dates
or invents prices. Without suitable stored data it stops with an error.

Use a dedicated preview with isolated `USER_DB`, worker state and correction
paths. Each capture creates a new browser profile and saves sample records there.
Do not use your normal app instance as the capture target.

Build from the repository root:

```sh
NEXT_DIST_DIR=.next-build npm run build -- --webpack
mkdir -p /tmp/batchwise-docs-preview/state
```

Do not rebuild an output directory used by a running server. Start a local
production preview with these paths, adapting all three source database paths
to the existing files you intend to show:

```sh
FLYER_DB="$PWD/flyers.db" \
STATSCAN_DB="$PWD/statscan.db" \
BENCHMARK_DB="$PWD/benchmark.db" \
USER_DB=/tmp/batchwise-docs-preview/user.db \
PIPELINE_STATE_DIR=/tmp/batchwise-docs-preview/state \
PIPELINE_RAW_DIR=/tmp/batchwise-docs-preview/raw \
FLYER_PRICE_OVERRIDES=/tmp/batchwise-docs-preview/item-prices.json \
FLYER_CATEGORY_OVERRIDES=/tmp/batchwise-docs-preview/item-categories.json \
NEXT_DIST_DIR=.next-build npm run start:local -- --port 3109
```

In another terminal:

```sh
node scripts/capture-readme.mjs http://127.0.0.1:3109
```

The script replaces the nine PNGs and metadata in this folder. For a review
without overwriting the gallery, pass an optional output directory:

```sh
node scripts/capture-readme.mjs http://127.0.0.1:3109 /tmp/batchwise-docs-preview/screenshots
```

It accepts only a loopback hostname. Browser assertions check loaded offers,
suggestion dropdowns, saved lists, comparison readiness, the history chart,
sharing controls and horizontal overflow. Review the pictures as well; a passing
capture is not a full browser regression run. The script reports page errors and
writes metadata only after all nine captures succeed. When promoting new images,
also update the dates and example descriptions here and in the root README.
Stop the preview with Ctrl+C when finished.
