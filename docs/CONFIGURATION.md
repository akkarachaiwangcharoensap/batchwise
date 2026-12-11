# Configuration

For containers, copy [`.env.docker.example`](../.env.docker.example) to
`.env.docker` and follow [deployment](DEPLOYMENT.md). Compose passes its listed
access settings; the image defaults to absolute persistent paths under `/data`.
Host `.env.local` is neither copied nor mounted. Container startup accepts only
disabled or explicit token access; `local` and `PIPELINE_LOCAL_BOUND` are rejected.

Next.js loads `.env.local`. Copy [`.env.local.example`](../.env.local.example)
and configure paths only if you need custom storage. Direct Python commands and external schedules use
exported environment variables; they do not load `.env.local` or
[`.env.python.example`](../.env.python.example). The npm enrichment launcher loads
Next.js environment files before launching Python.

Use absolute paths in production. Relative paths resolve from the checkout's
working directory. Keep Node and Python pointed at the same source files.

## Paths and worker settings

| Variable                   | Default                                          | Purpose                                                                                                                               |
| -------------------------- | ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------- |
| `FLYER_DB`                 | `flyers.db` in the repository root               | Source flyer database. Node retains `../flyers.db` when only that legacy file exists; set an explicit path to reuse external storage. |
| `STATSCAN_DB`              | Beside `FLYER_DB`                                | Published monthly observations.                                                                                                       |
| `BENCHMARK_DB`             | Beside `FLYER_DB`                                | Rebuildable matches and comparisons.                                                                                                  |
| `USER_DB`                  | `data/user.db`                                   | Writable private profiles and shared reference records; must be separate from source DBs, backups and aliases.                        |
| `PIPELINE_PYTHON`          | `.venv/bin/python` or `.venv/Scripts/python.exe` | Worker interpreter.                                                                                                                   |
| `PIPELINE_STATE_DIR`       | `data/state`                                     | Jobs, logs, backups, shared product corrections and analysis state.                                                                   |
| `PIPELINE_RAW_DIR`         | `data/raw`                                       | Downloaded source archives.                                                                                                           |
| `FLYER_PRICE_OVERRIDES`    | `data/curated/item-prices.json`                  | Shared price corrections and audit history.                                                                                           |
| `FLYER_CATEGORY_OVERRIDES` | `data/curated/item-categories.json`              | Shared category corrections and audit history.                                                                                        |
| `BENCHMARK_SEEDS`          | `data/curated/overrides.json`                    | Matcher aliases/overrides maintained in version control.                                                                              |
| `NEXT_DIST_DIR`            | `.next`                                          | Dedicated build output; use the same value for build and start. Never point it at data storage.                                       |
| `NEXT_OUTPUT`              | Unset                                            | Set `standalone` for container builds; use the generated `server.js`. Leave unset for native `next start`.                            |

Source database connections in Node are read-only. The personal-data API writes
`USER_DB`; Python workers publish source/derived data and shared correction files.
The app needs persistent write permissions for personal data even if refresh is
disabled. On production hosts, place mutable correction overlays outside the
checkout and initialize them from the curated seeds on first setup only.

## Access controls

| Setting                         | Behavior                                                                                                                            |
| ------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `DATASET_REFRESH_ENABLED=0`     | Disables protected refresh, analysis and shared editing operations. Personal-data saves remain available.                           |
| `DATASET_REFRESH_ENABLED=local` | Requires a launcher that binds Next to loopback, plus direct local requests.                                                        |
| `DATASET_REFRESH_ENABLED=token` | Requires a nonempty server-only `DATASET_REFRESH_TOKEN` and `Authorization: Bearer …` for protected operations.                     |
| `FLYER_REFRESH_ENABLED=1`       | Required opt-in for remote token mode. Protected local mode enables downloads by default; `0` explicitly disables them.             |
| `FLYER_LOCATIONS`               | Comma-separated `postal:region-slug` defaults for flyer downloads. A valid supplied postal code can select a worker-local location. |

`npm run dev`, `dev:local` and `start:local` use the loopback launcher.
`npm start` runs Next directly and does not assert local authorization. The
launcher sets `PIPELINE_LOCAL_BOUND` internally; do not set it yourself or expose
local mode through a proxy/tunnel. Remote hosts should use token mode or disable
protected operations. Token mode also requires HTTPS and same-origin requests.

These controls protect shared writes and operations; they are not account sign-in
or a general private-site login. Add host-level access control if browsing should
be private. Tokens never belong in `NEXT_PUBLIC_*` variables or committed files.

## Matcher and source validation

| Variable                     | Default                                               | Purpose                                                              |
| ---------------------------- | ----------------------------------------------------- | -------------------------------------------------------------------- |
| `STATSCAN_SOURCE_URL`        | Official `18100245-eng.zip` URL in the Python example | Operator-owned source download, never supplied by a browser request. |
| `NEAR_BENCHMARK_PCT`         | `3`                                                   | Inclusive near-average band.                                         |
| `BENCHMARK_MAX_AGE_DAYS`     | `120`                                                 | Reference-age caution threshold.                                     |
| `BENCHMARK_RETENTION_DAYS`   | `90`                                                  | Bounded match/archive retention.                                     |
| `STATSCAN_MAX_ROW_DROP`      | `0.2`                                                 | Maximum accepted fractional source row drop.                         |
| `STATSCAN_MAX_MALFORMED`     | `0.005`                                               | Maximum accepted malformed-row fraction.                             |
| `STATSCAN_MAX_ARCHIVE_BYTES` | `20000000`                                            | Source download bound.                                               |
| `STATSCAN_MAX_CSV_BYTES`     | `100000000`                                           | Uncompressed CSV bound.                                              |
| `BENCHMARK_AFTER_INGEST`     | Enabled                                               | Set `0` to disable the original ingest's optional matcher hook.      |

Changing matcher settings normally requires rebuilding comparisons. Validation
should not be weakened merely to increase coverage.

## Optional analysis

| Variable                       | Default                                       | Purpose                                                                                             |
| ------------------------------ | --------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| `ENRICHMENT_TEXT_MODEL`        | `auto`                                        | Uses `smol500m`; choose `qwen2b` explicitly. Analysis does not download models.                     |
| `ENRICHMENT_RUNTIME_DIR`       | Under `PIPELINE_STATE_DIR/enrichment-runtime` | Verified runtime/model files.                                                                       |
| `ENRICHMENT_CAPTURE_DIR`       | `data/raw/enrichment/captures`                | Capture-pilot output root.                                                                          |
| `ENRICHMENT_TESSERACT`         | PATH lookup                                   | OCR executable.                                                                                     |
| `ENRICHMENT_LLAMA_SERVER`      | Verified installed runtime                    | Optional local CPU executable override.                                                             |
| `ENRICHMENT_INFERENCE_SECONDS` | `180`                                         | Per-offer limit, 30–600 seconds.                                                                    |
| `ENRICHMENT_STARTUP_SECONDS`   | `180`                                         | Model startup limit, 15–600 seconds.                                                                |
| `ENRICHMENT_MEMORY_MB`         | `2048`                                        | Model-server RSS budget in MiB, allowed 2048–4096; sampled every 100 ms, stops at 95% for headroom. |
| `ENRICHMENT_THREADS`           | `2`                                           | CPU threads, 1–4.                                                                                   |

`ENRICHMENT_SESSION_SECONDS` is ignored. Weekly analysis runs until completion,
cancellation or a critical failure. The separate evaluation pilot has its own
budget. See [analysis](ANALYSIS.md) for platform setup and limitations.
