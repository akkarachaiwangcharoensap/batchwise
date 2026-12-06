# Setup

For Docker development with source mounts, or production container deployment,
use [development and production deployment](DEPLOYMENT.md). The instructions below
run directly on your host and retain the existing loopback-only launcher.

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

Copy environment examples only for a new setup. When updating an existing
installation, keep its environment files and review new settings individually.

## macOS and Linux

```sh
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt
cp .env.local.example .env.local
```

Start the app without downloading data from the command line:

```sh
npm run dev
```

Open <http://127.0.0.1:3000> and choose **Fetch flyers**. Enter your postal code,
choose nearby stores and flyers, review your selection and choose **Fetch selected
flyers**. Follow the progress, then select **Browse offers**. The worker creates
`flyers.db` in the repository root. An empty checkout shows setup guidance until
you fetch; opening Browse does not start downloads automatically.

To reuse a database maintained by an existing ingestion job, set `FLYER_DB` in
`.env.local` to its absolute path. If no path is configured and only a legacy
`../flyers.db` exists, the app continues to use it. Direct Python commands do not
read `.env.local`; export any custom database path before running those commands.
Stop the development server with Ctrl+C.

## Windows PowerShell

```powershell
npm ci
py -3 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
Copy-Item .env.local.example .env.local
$env:PYTHONUTF8 = "1"
npm run dev
```

Open <http://127.0.0.1:3000> and follow **Fetch flyers** as above. To reuse an
existing database, set its absolute path in `.env.local`, using forward slashes
if preferred, such as `C:/flyers/flyers.db`.
The Node launcher selects `.venv/Scripts/python.exe` for workers on Windows.

## Optional monthly averages

Browse remains usable without Statistics Canada data. After saving flyer offers,
the app automatically loads monthly averages if they are missing or contain no
observations, then rebuilds comparisons. Existing monthly data is reused.

To load the averages before fetching flyers, or retry a failed automatic load,
open **Flyers & analysis → Fetch Flyers** and choose **Load Statistics Canada
data**. Once loaded, that button becomes **Update Statistics Canada data**.
Follow the progress there. A failed reference load does not undo saved flyers;
unsuitable comparisons remain unavailable. Advanced refresh and comparison
rebuild controls remain in **Sources & tools**.

Once monthly averages are loaded, **More → Price trends** works independently of
flyer offers. Search source products, open their history, or check products and
use **Review list** to print, copy, download or open an email draft of reference
prices. **Reload prices** rereads the stored data; it does not fetch a release.

For optional command-line administration, export the database paths used by the
app and run:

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

| Symptom                                  | Check                                                                                                         |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| No flyer data yet                        | Choose **Fetch flyers** in the app. For an existing database, check the configured path and read permissions. |
| Empty current week                       | Check stored dates, location and filters; visiting Browse does not download offers.                           |
| Monthly averages unavailable             | Load `statscan.db`; a comparison rebuild also needs current flyer data.                                       |
| Workers or shared editing disabled       | Check the interpreter, write permissions and [access controls](CONFIGURATION.md#access-controls).             |
| New Python settings have no effect       | Export them for direct Python commands; copying an example file alone does not load it.                       |
| Lists unavailable after clearing cookies | Restore a personal export in Your data; records are not linked automatically to a new profile.                |
