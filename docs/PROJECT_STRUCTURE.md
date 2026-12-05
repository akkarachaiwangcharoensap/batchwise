# Project structure

Batchwise has one Next.js application and a Python pipeline in the same repository.
Keep their current roots: route names, TypeScript aliases, worker working directories
and the original flyer command depend on them. Deployment files supply a separate
runtime layout without moving application code.

```text
app/                    Next.js pages, API routes, fonts and global styles
components/             React UI components
lib/                    Application rules, typed contracts and data access
  datasets/             Dataset registry, job launching and operation access
  user-data/            Cookie-scoped writable personal records
grocery_pipeline/       Python CLI, background workers and source-owned pipelines
  common/               Paths, locking, units, HTTP and SQLite helpers
  statscan/             Monthly-average ingestion and SQL migrations
  matcher/              Derived comparisons and SQL migrations
  enrichment/           Optional capture, OCR and CPU inference
flyer_ingest.py         Preserved standalone ingestion entry point
data/curated/           Version-controlled rules and initial correction seeds
public/                 Public static assets
scripts/                Local launchers, maintenance and capture commands
tests/                  Offline unit fixtures, browser tests and fixture builders
docs/                   Current guides, screenshots and historical plans
docker/                 Container initialization and process health probe
Dockerfile              Shared runtime, development, build and production targets
compose.yaml            Production service and persistent volume
compose.dev.yaml        Independent development service and persistent volume
.env*.example           Configuration examples, without deployment secrets
```

`app/` routes call server helpers in `lib/`; UI and routes do not open source
SQLite files directly. `lib/db.ts` owns read-only source connections and
`lib/user-data/` owns personal-data writes. Source updates and shared corrections
run through Python subprocesses. See [architecture](ARCHITECTURE.md) for ownership
and generation handling. Extend these boundaries when adding features.

The production image contains Next's standalone server and traced dependencies,
static assets, the original flyer entry point, Python modules and SQL migrations,
and curated JSON rules. Development dependencies, tests and documentation are
available in the development target, outside the production runtime. Host secrets,
databases, virtual environments, `node_modules` and build output are excluded from
the Docker build context. Dependencies are installed for the image's Linux platform.

Container state uses a different root from application code:

```text
/app/                   Application release; replaced on deployment
  data/curated/         Rules and initial seed copies from this release
/opt/venv/              Python worker environment
/data/                  Persistent volume, owned by container UID/GID 1000
  sources/              flyers.db, statscan.db, benchmark.db and sidecars
  user/                 user.db and sidecars
  state/                Jobs, corrections, history, backups and analysis state
  raw/                  Source downloads and replay evidence
  overrides/            Mutable item-prices.json and item-categories.json
```

The web process and its existing worker subprocesses share the same container,
paths, user and PID namespace. They remain separate processes and retain separate
database ownership. A worker on another container or host needs a different queue
and liveness protocol; sharing the state directory alone is insufficient.

Development and production use separate Compose projects and volumes. Mount the
storage directory, not individual database files: SQLite needs lock/WAL files and
the publishing workers replace complete files atomically. Runtime files at the
checkout root remain supported for existing native setups and ingestion jobs.
Use the [deployment guide](DEPLOYMENT.md) for commands and migration instructions.
