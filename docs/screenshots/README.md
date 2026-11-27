# App screenshots

These are browser captures of the app, taken November 26, 2026. They use existing
local flyer and Statistics Canada data. The watchlist contains sample selections
saved through the UI in a separate personal-data database. Source databases were
opened read-only; the capture did not download flyers or run analysis.

- [Browse](browse-desktop.png): product photos, category/store filters, calculated
  comparable prices and visible caution labels.
- [Price comparison](price-comparison.png): shared quantity, source, geography,
  month, confidence and comparable prices for an example offer.
- [Watchlist](watchlist-desktop.png): saved offers alongside a typed grocery need.
- [Fetch flyers](fetch-flyers.png): the postal-code step of the guided download.
- [Mobile watchlist](watchlist-mobile.png): the same sample list at 390px.

Images show a historical snapshot, not current shopping prices. Retailer images
remain the property of their respective owners. Capture metadata is in
[capture.json](capture.json).

## Reproduce

Install the project's development dependencies and Playwright Chromium. Load
flyers and optional monthly averages through the app first; the script requires
at least one matched produce offer. It uses a new browser profile and saves a
sample watchlist, so run the preview with a dedicated `USER_DB`.

Build from the repository root:

```sh
NEXT_DIST_DIR=.next-build npm run build -- --webpack
mkdir -p /tmp/batchwise-readme/state
```

Start a local production preview with separate personal data and worker state.
Point `FLYER_DB` at the existing source file you intend to show:

```sh
FLYER_DB="$PWD/flyers.db" \
USER_DB=/tmp/batchwise-readme/user.db \
PIPELINE_STATE_DIR=/tmp/batchwise-readme/state \
PIPELINE_RAW_DIR=/tmp/batchwise-readme/raw \
NEXT_DIST_DIR=.next-build npm run start:local -- --port 3109
```

In another terminal:

```sh
node scripts/capture-readme.mjs http://127.0.0.1:3109
```

The script replaces the five PNGs and metadata in this folder. An optional second
argument selects a different output directory. Data availability determines the
example product and prices; the script does not fabricate offers or comparisons.
Stop the preview with Ctrl+C when finished.
