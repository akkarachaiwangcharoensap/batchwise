# GitHub publication and deployment

For complete native development and Docker deployment commands, see
[development and production deployment](DEPLOYMENT.md). The Docker configurations
keep production and development storage separate, package existing Python workers,
and require explicit token mode for protected operations. See
[project structure](PROJECT_STRUCTURE.md) for image and persistent-volume contents.

## Publish the repository

GitHub stores the source. This repository has no enabled Actions workflows;
run validation locally to avoid Actions usage charges. The app requires a persistent Node
host. GitHub Pages serves static files and cannot run this app's Node APIs,
SQLite storage or Python workers.

Before the first push:

1. Run `npm run check:repo` and review `git status --short` and the staged diff.
2. Keep environment files, databases/sidecars, logs, captures, downloaded models
   and personal exports out of the commit. Commit `.env*.example`, curated rules
   and small synthetic fixtures. Never commit deployment tokens.
3. Review tracked correction seeds for intentional shared values. Runtime price
   and category overlays on a production host should live outside the checkout.
4. Run the checks in [Contributing](../CONTRIBUTING.md). Review the known browser
   comparison failure separately; a passing smoke run does not certify the full suite.
5. Review history before making the repository public. Ignoring or untracking a
   file does not remove earlier commits. Rotate any exposed credentials before
   considering a separately authorized history rewrite.
6. Keep the application unlicensed as requested. Third-party notices remain.

Inspect the checkout before configuring a destination:

```sh
git remote -v
git branch --show-current
```

If the intended remote already exists, keep it and use the project's normal push
workflow. For a new destination, create an empty GitHub repository, review and
commit your changes, then use your actual URL and branch:

```sh
git remote add origin https://github.com/OWNER/REPOSITORY.git
git push -u origin YOUR_BRANCH
```

Replace all placeholders. No branch rename or history rewrite is required.
Run the local checks before pushing. Publishing the source does not
deploy the app, ingest production data or change external schedules.

## Host requirements

Use Node 22+, npm, a compatible `better-sqlite3` binary and persistent writable
storage. Python 3.12+ supports the documented full worker/analysis setup. Start
with one app instance and worker environment sharing local paths; multi-host
SQLite coordination is not configured. Do not use an ephemeral serverless disk
or a static export for production data.

Run dependency installation and native-module checks on the target OS/architecture.
`package-lock.json` locks npm dependencies; Python requirements currently specify
version ranges, not a reproducible resolved lock. Review dependency advisories
against the current registries before public exposure. Local offline tests do
not establish advisory status or native compatibility on another host.

## Persistent storage

Configure absolute paths before running the app or workers:

| State                                               | Requirement                                                                                            |
| --------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| `FLYER_DB`, `STATSCAN_DB`, `BENCHMARK_DB`           | Three independent source/derived files; web connections are read-only, workers write.                  |
| `USER_DB`                                           | Separate writable file for profiles and shared reference records; never alias a source file or backup. |
| `PIPELINE_STATE_DIR`                                | Preserve jobs, shared product details, history, analysis runtime/results and cleanup backups.          |
| `PIPELINE_RAW_DIR`                                  | Source downloads and replay evidence; separate from checkout/build output.                             |
| `FLYER_PRICE_OVERRIDES`, `FLYER_CATEGORY_OVERRIDES` | Writable correction JSON paths; initialize from curated seeds once, then preserve across releases.     |
| `BENCHMARK_SEEDS` and other curated rules           | Version-controlled configuration; deploy with the matching application version.                        |

Use a service user with only the needed filesystem permissions. A rollout must
not replace existing mutable overlays with their repository seed copies. Keep
build output in its own directory: Next.js owns and may remove `NEXT_DIST_DIR`.

## Build and start

From the checkout root on the target host:

```sh
npm ci
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt
npm run build -- --webpack
```

Configure server environment values through your process manager or `.env.local`;
see [configuration](CONFIGURATION.md). Export the same paths for direct Python
commands. Build and start must use the same `NEXT_DIST_DIR` if customized.

For local-only use, `npm run start:local` binds to `127.0.0.1` and asserts local
operation access. For a reverse-proxied remote service, start Next directly:

```sh
npm start -- --hostname 127.0.0.1 --port 3000
```

Set `DATASET_REFRESH_ENABLED=0` to disable protected operations, or use `token`
with a strong server-only `DATASET_REFRESH_TOKEN`. Leave `PIPELINE_LOCAL_BOUND`
unset. Token mode applies to shared editing, analysis and data operations, not
just source refresh. Enable flyer downloads separately with
`FLYER_REFRESH_ENABLED=1` and either default locations or a saved valid postal code.

Serve remote traffic through HTTPS and a configured reverse proxy. Verify actual
Host/Origin/protocol handling: protected writes and the profile cookie depend on
it. Do not cache personal API responses. Add host-level login/access controls if
the whole site should be private; the app has no account sign-in. Never expose
local authorization through a public tunnel/proxy.

Install [optional analysis](ANALYSIS.md) only if needed. Chromium, Tesseract,
language data and local model/runtime assets require additional storage and
installation. Normal app startup does not install or download them.

## Staging acceptance

Use isolated staging data, then verify:

1. Browse, `/welcome`, an item, Watchlist, Settings, Your data and Price trends load.
2. Filters and lists survive reload; navigation/back restores the previous list.
3. A pending save shows progress, success shows a check without shifting the page,
   and a failed save preserves unsaved work with retry/export controls.
4. Shared edits and source refresh work only with the intended authorization.
   Reject wrong-origin/unauthorized requests and check proxy behavior over HTTPS.
5. Workers can create state, backups and replacement files. Refresh failures
   retain usable source data; incompatible/stale comparisons are withheld.
6. Source-deletion previews, cancellation and backup restoration work on fixtures.
   Deleting source data preserves private lists; deleting backup/download files
   is permanent and creates no further backup.
7. Check free space, runtime logs, service restart behavior and current advisories.
   Measure host capacity before enabling optional full analysis.

Run repository hygiene, formatting/lint, type and unit checks locally, then build
and run `npm run test:e2e:smoke` as described in [Contributing](../CONTRIBUTING.md).
No GitHub Actions jobs run on push or pull request. Local tests do not validate
live upstream services, production backups or a deployment host.

## Backups and rollback

Back up all four databases with SQLite's online backup API or with writers stopped.
Do not copy only a live WAL database file. For one configured file, for example:

```sh
.venv/bin/python - <<'PYBACKUP'
import sqlite3
with sqlite3.connect("/absolute/path/to/user.db") as source:
    with sqlite3.connect("/absolute/path/to/user-backup.db") as destination:
        source.backup(destination)
PYBACKUP
```

Repeat for source/derived databases as needed and retain generation provenance.
Also back up price/category overlays, `product-details.json`, reference/audit
state and required worker evidence. Recovery backups created by deletion are
additional copies and need their own retention and disk-space plan. Test a
restore before relying on backups. A DB backup does not reconnect a lost browser
cookie; keep personal exports for that recovery case.

For an application rollback, stop the service, restore the previous release and
its dependency versions, then restart against preserved data. Do not overwrite
mutable corrections, delete databases or restore older data as part of a routine
code rollback. A separate data rollback requires stopped writers, a reviewed
consistent backup set and explicit operator approval. Existing ingestion jobs
and schedules remain unchanged by repository publication or application rollout.
