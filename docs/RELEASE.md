# Release preparation

## Changes in this candidate

- `/welcome` provides a short guide to setting location, finding offers, saving groceries and checking prices. The shared Flyers logo links to it. `/` remains Browse so saved links, filters and item back-navigation continue to work.
- Navigation and the landing page share the app logo, fonts, colors, buttons and panel styles. A matching SVG browser icon is included.
- Removed promotional headings and the watchlist's inline item editor. Product names still open product pages; quantity, group, checkmarks, removal and replacement remain on the watchlist.
- Shared flyer price corrections and the consolidated product editor from the preceding work are included in this working-tree candidate. No schema migration or live ingest is needed for these UI changes.

## Deployment requirements

Use a persistent Node 22+ host with a compatible `better-sqlite3` native binary, Python environment and persistent storage. This application runs local workers and reads SQLite files; a static export or ephemeral serverless filesystem is not a suitable deployment.

Keep the database paths (`FLYER_DB`, `STATSCAN_DB`, `BENCHMARK_DB`), curated category/price seeds and worker state on persistent storage. Back up databases using SQLite's backup mechanism or a snapshot taken while writers are stopped; copying a live SQLite file alone can miss WAL data. Back up the curated JSON seeds as well. Browser watchlists are separate localStorage data and are not included in server backups.

Review `.env.local.example` against the intended host. For remote editing/refresh, use `DATASET_REFRESH_ENABLED=token` with a strong server-only `DATASET_REFRESH_TOKEN`. Leave refresh disabled when it is not needed. Do not set `PIPELINE_LOCAL_BOUND` manually or expose the local-mode launcher through a public proxy. Serve remote traffic over HTTPS and verify same-origin requests through the actual proxy. Enable flyer refresh only with configured locations and explicit opt-in. Existing ingestion jobs and schedules are unchanged.

Install from the lockfiles in the target environment. Verify that the native SQLite module loads there. Keep the Python interpreter available at `PIPELINE_PYTHON` or the checkout's `.venv/bin/python`; see README setup and pipeline documentation for dependencies.

## Validation

Run against isolated fixtures before release:

```sh
npm test
.venv/bin/python -m pytest -q
npm run lint
npm run format:check
.venv/bin/python -m ruff check grocery_pipeline tests
.venv/bin/python -m ruff format --check grocery_pipeline tests
npm run build -- --webpack
npm run test:e2e
```

`npm test` discovers `tests/*.test.ts` through Node's test runner and tsx import hook. Browser tests cover the landing page at 320, 390 and 1280 px, product editing, price corrections, filters, saved groups, quantity estimates and navigation. Existing legacy cart tests remain relevant because persisted data and additive API contracts are retained.

For an isolated build directory, set `NEXT_DIST_DIR=.next-build` for both the build and start commands. A normal build/start uses `.next`.

## Host acceptance and rollback

1. Back up persistent data and retain the previous application release and lockfiles.
2. Build and start the candidate on the target host. Check `/welcome`, Browse, an item, Watchlist and Settings; verify that reload retains filters and a saved watchlist on the same browser.
3. Check a shared price/category correction and restore on staging. Confirm unauthorized and cross-origin writes are rejected. Check worker permissions and refresh progress on staging before enabling production refresh.
4. Check server logs, the configured proxy/HTTPS behavior, and database/seed file access. Run dependency advisory checks against the current registries and review findings before public exposure.
5. To roll back the application, stop it, restore the previous release and its dependencies, and restart against the preserved data. Do not delete browser storage, overwrite curated corrections or restore older databases unless a separate data rollback is intended.

Local validation does not verify the deployment host, live upstream services, dependency advisory status or backups. No deployment, live ingest, external schedule change or production data migration was performed for this release preparation.

## Local results — November 10, 2026

38 Node tests, 67 Python tests and 54 browser tests passed. Production webpack
build and TypeScript passed; ESLint, Prettier, Ruff lint/format and diff whitespace
checks passed. Desktop and mobile landing-page screenshots were reviewed. These
results apply to the local working-tree candidate and isolated fixture data.
