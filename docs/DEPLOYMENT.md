# Development and production deployment

Run commands from the repository root. The app needs a persistent Node process,
SQLite-compatible local storage and Python subprocesses. Keep one app instance
per data volume. Production and development have independent Compose projects;
neither configuration installs a scheduler or changes an existing ingestion job.

## Native development

Use Node 22+ and Python 3.12+. Follow [setup](SETUP.md), or start with:

```sh
npm ci
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt
cp .env.local.example .env.local
npm run dev
```

Visit <http://127.0.0.1:3000>. The native launcher binds to loopback and enables
the existing local operation controls. **Fetch flyers** creates source data;
Browse alone does not download it. For offline data and verification commands,
see [setup](SETUP.md#offline-demo-with-synthetic-data) and
[contributing](../CONTRIBUTING.md). Direct Python commands need exported paths;
they do not load Next.js environment files.

## Container development

Install Docker Engine/Desktop and the Compose plugin, and start the Docker daemon.
Use the development file on its own:

```sh
cp .env.docker.example .env.docker
docker compose --env-file .env.docker -f compose.dev.yaml config --quiet
docker compose --env-file .env.docker -f compose.dev.yaml up --build
```

Visit <http://127.0.0.1:3001>. Source directories are mounted for hot reload;
Linux `node_modules`, Python dependencies and Next output stay inside the image
or container. Host `.env.local` and databases are not mounted. Rebuild after
changing dependencies, Docker files, root configuration or other unmounted files.
Next can update its container-local `tsconfig.json`; it does not rewrite your
host configuration. Set `WATCHPACK_POLLING=true` if file changes are missed on
Docker Desktop. Stop with Ctrl+C; the data volume survives.

Protected writes start disabled. To fetch or edit through the app, edit
`.env.docker` to use `DATASET_REFRESH_ENABLED=token`, a private token generated
with `openssl rand -hex 32`, and `FLYER_REFRESH_ENABLED=1`. Restart/recreate the
service and supply the token in the app's operation controls when prompted.
The container listens on `0.0.0.0` internally, so `local` authorization is
unavailable even though the published host port is loopback-only.

For shell access and offline checks:

```sh
docker compose --env-file .env.docker -f compose.dev.yaml exec web sh
docker compose --env-file .env.docker -f compose.dev.yaml exec web npm test
docker compose --env-file .env.docker -f compose.dev.yaml exec web python -m pytest -q
```

Tests create their own synthetic fixtures. For an interactive offline demo, use
the isolated native [fixture setup](SETUP.md#offline-demo-with-synthetic-data).
Never point a fixture builder at `/data` or existing databases: it recreates its
destination files.

## Production image and startup

The multi-stage Dockerfile uses Node 24 on Debian Trixie with Python 3.13, a
Python virtual environment, and Linux-native SQLite. The production target uses
Next's standalone output and explicitly ships worker code, SQL migrations,
curated rules, public assets and generated static assets. It does not require
your host Node/Python installations or a source checkout at runtime.

```sh
cp .env.docker.example .env.docker
docker compose --env-file .env.docker config --quiet
docker compose --env-file .env.docker build --pull
docker compose --env-file .env.docker up -d --wait
docker compose --env-file .env.docker ps
docker compose --env-file .env.docker logs --tail=100 web
```

Keep an existing `.env.docker` when updating. These commands build locally;
they do not publish an image or expose a public site. `BATCHWISE_IMAGE` selects
the image tag and `BATCHWISE_PORT` selects the host port, default 3000. The host
port binds to `127.0.0.1`. Inside the container the listener uses port 3000;
do not override its internal port independently of Compose's mapping.

The runtime runs as `node` (UID/GID 1000). A new Docker volume receives the
prepared `/data` directories with that ownership. Initialization seeds missing
price/category overlays atomically and preserves existing files. It does not
create or replace source databases. A bind-mounted data directory must already
be writable by UID/GID 1000. Mount the full directory at `/data`, preserving the
subdirectories in [project structure](PROJECT_STRUCTURE.md).

The image health probe requests `/welcome`; it checks HTTP serving even on a
fresh empty volume. It does not certify source freshness, worker success or
backup health. An unhealthy status does not itself restart a running container;
`restart: unless-stopped` handles process exits. Watch dataset status and worker
logs separately.

The example uses a maintained major/OS base tag. For a release, record the built
image ID/digest and use an immutable release tag or digest. Rebuild deliberately
to obtain base updates. npm dependencies are lockfile-resolved; Python requirements
still use ranges. Registry/network access is needed for builds. Supported target
architectures depend on the bundled native SQLite binaries; validate Linux amd64
and arm64 separately before claiming support on both.

## Configuration and first data

`.env.docker` is used by Compose for interpolation. It is not copied into the
image and is not a replacement for `.env.local` in native development. Compose
passes the access settings and flyer locations listed in the example; runtime
storage paths come from the Dockerfile. Other [configuration](CONFIGURATION.md)
variables can be added through a host-owned Compose override. Do not put tokens
in `NEXT_PUBLIC_*`, build arguments, tracked files or command-line arguments.
Treat rendered `docker compose config` output and container inspection as private
when tokens are configured; `config --quiet` validates without printing them.

Default protected operations are disabled. Personal lists/settings can still be
saved, but fetching, shared corrections and analysis require explicit token mode.
Use **Fetch flyers** after configuring token mode and flyer opt-in, or populate
sources through the CLI. The equivalent administrative commands run in the same
service environment and do not require an HTTP token:

```sh
docker compose --env-file .env.docker exec web python -m grocery_pipeline status
docker compose --env-file .env.docker exec web python -m grocery_pipeline refresh-statscan
docker compose --env-file .env.docker exec web python -m grocery_pipeline match
docker compose --env-file .env.docker exec web python flyer_ingest.py --help
```

Pass the original flyer script's options exactly as in native usage. Container
defaults point its outputs at `/data/sources`. If an existing external ingestion
job is still authoritative, arrange a reviewed directory mount and matching paths
instead of starting a second ingest workflow. Do not copy a live WAL database
without its committed state. The [operations guide](OPERATIONS.md) documents
refresh semantics, locations, locks and scheduling considerations.

For first migration from native storage, stop writers and take a consistent backup
of all four databases and required state. Copy the reviewed files into the volume's
corresponding directories, including mutable price/category overlays and worker
state. Verify ownership before startup, then check status and representative
lists/comparisons. Cookie identity is tied to the browser/origin; keep personal
exports for a hostname/browser migration. Do not replace existing volume contents
as a routine application update.

## HTTPS and remote access

Use a reverse proxy on the host to terminate HTTPS and reach
`http://127.0.0.1:3000`. For example, a Caddy site on that host can use:

```caddyfile
groceries.example.com {
    reverse_proxy 127.0.0.1:3000
}
```

Replace the domain and configure DNS/TLS on the host. A proxy running in another
container needs its own reviewed Compose network configuration; its loopback
address cannot reach this service. Preserve the public `Host`, origin and forwarded
protocol through the proxy. Do not cache personal API responses. Verify profile
cookies and same-origin protected writes over the final HTTPS address in staging.
Keep `PIPELINE_LOCAL_BOUND` unset. Startup rejects local mode and empty-token
configurations rather than silently enabling remote writes.

Token authorization protects operations, not browsing or account access. Add
host/proxy login controls if the whole site should be private. The app has no
account sign-in; see [security](../SECURITY.md) and [configuration](CONFIGURATION.md).

## Optional browser, OCR and model analysis

The production image supports browsing, personal data, shared edits, flyer
ingestion, monthly-average refresh and matching. It does not include Chromium,
Playwright/tsx capture dependencies, Tesseract or model/runtime downloads. The
development image includes Python analysis dependencies and npm development tools,
but browser/system tools and model assets remain separate installation steps.

Use [analysis setup](ANALYSIS.md) on a native host, or build a separately reviewed
image extension with those dependencies and capture scripts. Store runtime/model
files under persistent `/data/state`, download them explicitly, and validate
the selected Linux runtime on your target architecture. Do not share PID-based
active job files across unrelated running hosts. Base-container deployment does
not claim optional analysis readiness or a tested memory budget.

## Updates, shutdown and rollback

Before updating, finish or cancel running jobs and confirm they have stopped.
Workers survive a Node process restart while the container remains running;
replacing/stopping the container terminates all of its processes. Saved job and
analysis checkpoints remain on disk, and interrupted operations may need retry.
Compose uses an init process and a 60-second stop grace period.

1. Take consistent backups and retain the running image's release tag/digest.
2. Check out the reviewed release and build an explicitly tagged image, for example
   by setting `BATCHWISE_IMAGE=batchwise:RELEASE_ID` in the private environment file.
3. Run `docker compose --env-file .env.docker build --pull`, then
   `docker compose --env-file .env.docker up -d --wait`.
4. Verify HTTP health, source status, personal saves, worker operations and proxy
   behavior. Use the staging checklist in [release](RELEASE.md#staging-acceptance).

For code rollback, select the retained compatible image with `BATCHWISE_IMAGE`
and run `docker compose --env-file .env.docker up -d --no-build --wait`.
Preserve the data volume and overlays. A code rollback does not reverse data/schema
changes; assess compatibility before switching images. Data restoration is a
separate operator-reviewed procedure with all writers stopped.

`docker compose --env-file .env.docker down` removes the service/network while
preserving named data volumes. Do not add `--volumes` or prune volumes as part of
deployment or rollback. Development and production have separate volume names;
keep the Compose project names stable to reconnect the same storage.

## Backups and recovery

Back up the entire `/data` tree to protected storage outside the container host.
Use SQLite's online backup API for live database snapshots, and retain mutable
overlays, job/audit state and required raw evidence. For a consistent filesystem
backup of the whole tree, finish/cancel jobs, stop the service, and archive the
volume using host administration tooling. Copying only a live `.db` can omit WAL
transactions. See [backup examples](RELEASE.md#backups-and-rollback).

Test restore into a new isolated volume: restore files with UID/GID 1000 access,
run SQLite integrity checks on each database, start the matching release on an
unused loopback port, and verify lists, corrections, status and comparisons.
Keep the original volume until acceptance. A restored database cannot recreate a
lost browser cookie; personal exports cover that separate recovery case.

## Native production alternative

The existing host workflow remains supported:

```sh
npm ci
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt
npm run build -- --webpack
npm start -- --hostname 127.0.0.1 --port 3000
```

Supply absolute persistent paths and explicit access settings through the service
manager. Keep `NEXT_OUTPUT` unset for this workflow and leave
`PIPELINE_LOCAL_BOUND` unset behind a proxy. Use the host's process supervisor
for startup, logs and restart policy. The [release guide](RELEASE.md) describes
storage ownership, native binary checks, staging and rollback in more detail.

References: [Next.js standalone output](https://nextjs.org/docs/app/api-reference/config/next-config-js/output),
[self-hosting](https://nextjs.org/docs/app/guides/self-hosting),
[official Node images](https://hub.docker.com/_/node), and
[Compose file handling](https://docs.docker.com/compose/how-tos/multiple-compose-files/merge/).
