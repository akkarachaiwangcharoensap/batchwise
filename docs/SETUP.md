# Setup

## Requirements

- Node.js 22+ and npm; `package-lock.json` records JavaScript dependencies.
- Python 3.12+ for the supported full setup, including optional model tools.
  The standalone flyer script documents its own lower minimum.
- Persistent local storage for SQLite files and worker state.
- Network access for dependency installation and live source downloads.

Run commands from the repository root. `npm ci` honors `.npmrc`, which disables
installation scripts. The installed `better-sqlite3` package includes native
prebuilds for supported platforms. Verify that one loads on your machine:

```sh
npm ci
node -e 'const Database = require("better-sqlite3"); const db = new Database(":memory:"); console.log(db.prepare("select sqlite_version() as version").get()); db.close()'
```

If the module does not load, check the upstream package's platform/build
instructions and install or build a compatible binary on the target host. Do not
copy `node_modules` from another OS or architecture.

## macOS and Linux

```sh
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt
cp .env.local.example .env.local
```

Edit `.env.local` and replace `FLYER_DB` with an absolute path. Use an existing
flyer database if one is already maintained by your ingestion job. To create a
new one, replace the example postal code and Flipp region slug, then run:

```sh
export FLYER_DB="$PWD/flyers.db"
.venv/bin/python flyer_ingest.py --location K1N7K8:ottawa-on
npm run dev
```

Set `FLYER_DB` to that same absolute path in `.env.local`. Python commands use
exported variables; Next.js reads `.env.local`. Without explicit configuration,
Python defaults to `./flyers.db` and Node to `../flyers.db`.

Open <http://127.0.0.1:3000>. Stop the development server with Ctrl+C.

## Windows PowerShell

```powershell
npm ci
py -3 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
Copy-Item .env.local.example .env.local
$env:FLYER_DB = Join-Path $PWD "flyers.db"
$env:PYTHONUTF8 = "1"
.\.venv\Scripts\python.exe flyer_ingest.py --location K1N7K8:ottawa-on
npm run dev
```

Set the same absolute database path in `.env.local`, using forward slashes if
preferred, such as `C:/flyers/flyers.db`. Replace the location before downloading.
The Node launcher selects `.venv/Scripts/python.exe` for workers on Windows.

## Optional monthly averages

Browse does not require Statistics Canada data. To load it, export the database
paths used by the app and run:

```sh
.venv/bin/python -m grocery_pipeline refresh-statscan
.venv/bin/python -m grocery_pipeline status
```

On PowerShell, use `.\.venv\Scripts\python.exe`. `STATSCAN_DB` and `BENCHMARK_DB`
default beside `FLYER_DB`. Refresh validates and publishes `statscan.db`, then
builds `benchmark.db`. A comparison rebuild can be retried with
`python -m grocery_pipeline match` using the project's interpreter.

Direct Python commands do not read `.env.local` or `.env.python.example`. Export
any overrides explicitly. [Configuration](CONFIGURATION.md) lists paths and
[operations](OPERATIONS.md) explains failure behavior and offline archive replay.

## Offline demo with synthetic data

For a demo without downloading real flyers, install development tools and build
fixtures in a separate directory. The fixture builder recreates its four
databases; use a dedicated disposable path.

```sh
.venv/bin/python -m pip install -r requirements-dev.txt
.venv/bin/python -m tests.setup_fixture /tmp/flyer-web-demo
```

Set these values in `.env.local`, adapting paths for your OS:

```dotenv
FLYER_DB=/tmp/flyer-web-demo/flyers.db
STATSCAN_DB=/tmp/flyer-web-demo/statscan.db
BENCHMARK_DB=/tmp/flyer-web-demo/benchmark.db
USER_DB=/tmp/flyer-web-demo/user.db
PIPELINE_STATE_DIR=/tmp/flyer-web-demo/state
PIPELINE_RAW_DIR=/tmp/flyer-web-demo/raw
FLYER_PRICE_OVERRIDES=/tmp/flyer-web-demo/item-prices.json
FLYER_CATEGORY_OVERRIDES=/tmp/flyer-web-demo/item-categories.json
```

Run `npm run dev`. Synthetic offers are for testing, not actual shopping prices.
On Windows, choose a dedicated directory such as `C:/Temp/flyer-web-demo`.

## Production and optional analysis

```sh
npm run build -- --webpack
npm run start:local
```

Webpack is the explicitly verified production build path. `npm run build` retains
Next.js's default bundler selection. Match `NEXT_DIST_DIR` between build and start
if you override it. See [deployment](RELEASE.md) before exposing the app remotely.
OCR, Chromium and model assets are optional; follow [analysis setup](ANALYSIS.md).
They are not required to browse an existing database.

## Troubleshooting

| Symptom                                  | Check                                                                                                   |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| Flyer data unavailable                   | Confirm `FLYER_DB` is the same existing SQLite file for Node and Python and contains the `items` table. |
| Empty current week                       | Check stored dates, location and filters; visiting Browse does not download offers.                     |
| Monthly averages unavailable             | Load `statscan.db`; a comparison rebuild also needs current flyer data.                                 |
| Workers or shared editing disabled       | Check the interpreter, write permissions and [access controls](CONFIGURATION.md#access-controls).       |
| New Python settings have no effect       | Export them for direct Python commands; copying an example file alone does not load it.                 |
| Lists unavailable after clearing cookies | Restore a personal export in Your data; records are not linked automatically to a new profile.          |
