# Batchwise

Browse Canadian grocery flyers, compare prices and plan a shopping list. Batchwise
uses Next.js, React, TypeScript and SQLite, with a separate Python data pipeline.

## Features

- Search flyer offers with product suggestions or temporary grocery tags, then filter by store, category, freshness and location.
- Browse retained offers by shopping week and return to the same filters and scroll position.
- Compare similar offers across stores and view prices for the same quantity.
- Compare suitable products with Statistics Canada monthly averages and inspect their price history.
- Search Statistics Canada products separately in Price trends, inspect monthly history, and select an offline reference list: print/PDF, text download, copy or email draft.
- Save offers or grocery needs in watchlist groups, check off purchases, and print or share lists.
- Correct product details, price, package size and category, or choose a reference for a listing.
- Keep a private library of custom reference prices and export or restore personal data.
- Choose nearby stores and flyers before downloading products, remember choices by area, and optionally run local OCR and AI analysis on eligible offers.

The in-app guide is at `/welcome`, under **More → How it works**. The logo returns
to Browse. Successful saves show a check icon beside the logo without shifting
the page.

## Screenshots

Captured December 6, 2026 from stored flyer and monthly-average data, with sample
watchlist and shopping-reference selections. Browse shows a retained shopping
week; offer dates and reference months remain visible. Prices are historical
snapshots, not current shopping prices.

| Browse and filter offers                                                                                                   | Compare prices for the same quantity                                                                                                                |
| -------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| ![Desktop Browse with store filters, product images and calculated price comparisons](docs/screenshots/browse-desktop.png) | ![An offer compared with a Statistics Canada average, including its region, month and confidence](docs/screenshots/price-comparison.png)            |
| **Build a shopping watchlist**                                                                                             | **Fetch flyers through the app**                                                                                                                    |
| ![A saved flyer offer and a typed grocery need in the shopping watchlist](docs/screenshots/watchlist-desktop.png)          | ![The guided flyer download workflow starts with a postal code and continues through stores, flyers and review](docs/screenshots/fetch-flyers.png)  |
| **Explore monthly price trends**                                                                                           | **Take reference prices shopping**                                                                                                                  |
| ![Statistics Canada product catalogue and monthly apple price history for Ontario](docs/screenshots/trends-desktop.png)    | ![Selected Statistics Canada products with prices, units, region and print, text, copy and email actions](docs/screenshots/shopping-references.png) |

View [flyer search suggestions](docs/screenshots/browse-search.png),
[Statistics Canada search suggestions](docs/screenshots/trends-search.png),
the [mobile watchlist](docs/screenshots/watchlist-mobile.png), or
[reproduce these captures](docs/screenshots/README.md).

## Quick start

Use Node.js 22 or newer, npm and Python 3.12 or newer. Run these commands from
your cloned repository on macOS or Linux:

```sh
npm ci
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt
cp .env.local.example .env.local
```

Start the app:

```sh
npm run dev
```

Open <http://127.0.0.1:3000> and choose **Fetch flyers**. Enter your Canadian
postal code, select stores and flyers, then fetch the selected offers. The app
shows progress and creates its local database; no ingestion command is needed.
After saving flyers, it automatically loads Statistics Canada averages if they
are missing. If that load fails, your flyers remain available; use **Load
Statistics Canada data** on Fetch Flyers to retry. Databases are excluded from
the repository.

If you already maintain a database with `flyer_ingest.py`, set `FLYER_DB` in
`.env.local` to that file's absolute path. Existing configured paths are preserved.
See [setup](docs/SETUP.md) for Windows commands, an offline fixture demo and
optional Statistics Canada data.

For a production build:

```sh
npm run build -- --webpack
npm run start:local
```

The local launcher binds to `127.0.0.1`. For remote hosting, follow the
[deployment guide](docs/RELEASE.md) and configure protected operations explicitly.

For Docker, start the daemon and run:

```sh
cp .env.docker.example .env.docker
docker compose --env-file .env.docker up -d --build --wait
```

Open <http://127.0.0.1:3000>. The container starts with empty persistent storage
and protected operations disabled. Configure token mode before fetching or
editing shared data. For hot reload, use the independent development configuration:

```sh
docker compose --env-file .env.docker -f compose.dev.yaml up --build
```

Development runs at <http://127.0.0.1:3001> with its own data volume. See
[development and production deployment](docs/DEPLOYMENT.md) for initial data,
HTTPS, storage, updates and backups, and [project structure](docs/PROJECT_STRUCTURE.md)
for the source/runtime layout. Keep an existing `.env.docker` when updating.

## GitHub and hosting

GitHub hosts the source. No GitHub Actions workflows are enabled; validation
commands run locally to avoid Actions usage charges. The application needs
a persistent Node host, a compatible native SQLite module and writable storage.
Python is needed for refreshes, corrections and analysis. GitHub Pages is a
[static hosting service](https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages)
and cannot run this application.

The [release guide](docs/RELEASE.md) covers repository publication, configuration,
deployment checks, backups and rollback. Setup does not configure a remote or
publish the application.

## Documentation

| Guide                                           | Contents                                                     |
| ----------------------------------------------- | ------------------------------------------------------------ |
| [Setup](docs/SETUP.md)                          | Installation, initial data, offline demo and troubleshooting |
| [User guide](docs/USER_GUIDE.md)                | Browsing, comparisons, watchlists, editing and privacy       |
| [Configuration](docs/CONFIGURATION.md)          | Environment variables, paths and local/token access          |
| [Data operations](docs/OPERATIONS.md)           | Refreshes, optional scheduling, storage and deletion         |
| [Optional analysis](docs/ANALYSIS.md)           | Capture pilot, OCR, CPU models and evidence review           |
| [API](docs/API.md)                              | Read endpoints, saved data and protected writes              |
| [Architecture](docs/ARCHITECTURE.md)            | Storage ownership, workers, caching and personal profiles    |
| [Project structure](docs/PROJECT_STRUCTURE.md)  | Source boundaries, container targets and runtime layout      |
| [Dev/production deployment](docs/DEPLOYMENT.md) | Docker, native development, HTTPS, updates and recovery      |
| [Matching](docs/MATCHING.md)                    | Comparison rules, quantities, confidence and overrides       |
| [Deployment](docs/RELEASE.md)                   | GitHub preparation, persistent hosting, backups and rollback |
| [Contributing](CONTRIBUTING.md)                 | Development checks and change requirements                   |

The [documentation index](docs/README.md) identifies historical plans and
proposals. Dated measurements describe those runs, not current guarantees.

## Development checks

Install test dependencies once:

```sh
.venv/bin/python -m pip install -r requirements-dev.txt -r requirements-enrichment.txt
npx playwright install chromium
```

Then run:

```sh
npm run check:repo
npm test
npm run typecheck
npm run lint
npm run format:check
.venv/bin/python -m pytest -q
.venv/bin/python -m ruff check grocery_pipeline tests docker
.venv/bin/python -m ruff format --check grocery_pipeline tests docker
```

Build and run browser smoke tests locally as described in
[contributing](CONTRIBUTING.md). That guide also covers the full browser suite,
its known failure and separate capture tests. Dependency and
browser installation need network access; fixture tests do not fetch live flyers
or run model inference.

## Data, privacy and limitations

The flyer pipeline owns `flyers.db`, the StatCan pipeline owns `statscan.db`, and
the matcher owns `benchmark.db`. Web connections to these files are read-only.
The app separately writes `USER_DB` for lists, preferences, custom references and
shared listing-reference choices. Shared product corrections use worker-owned
overlay files. Keep writable state on persistent storage and include it in backups.

A browser profile cookie gives access to private lists and settings. There is no
sign-in or automatic device synchronization. Export personal data before clearing
cookies or moving browsers. Product corrections and references selected for a
listing are shared across the app; the rest of a custom reference library stays
private. See [privacy and saving](docs/USER_GUIDE.md#saving-and-privacy).

Calculated unit prices and comparisons include their basis and assumptions.
Statistics Canada averages include sales and promotions. A lower flyer price is
not a guarantee of savings. Ambiguous quantities and unsuitable matches remain
unavailable. Retained flyer history is not a complete record of every price
revision. OCR and AI output can be wrong and requires review.

## Attribution and license

Adapted from Statistics Canada, _Monthly average retail prices for selected
products_, reference month shown with each comparison. This does not constitute
an endorsement by Statistics Canada of this product.
[Source table 18-10-0245-01](https://www150.statcan.gc.ca/t1/tbl1/en/tv.action?pid=1810024501),
[Statistics Canada Open Licence](https://www.statcan.gc.ca/en/terms-conditions/open-licence).

Flyer content and images belong to their respective owners. Browsing thumbnails
load from source servers; optional analysis captures are local runtime artifacts.
The bundled icon font retains its [Bootstrap Icons MIT license](app/fonts/LICENSE-bootstrap-icons.txt).

No license is granted for this application's source code at this time. Third-party
licenses and data terms remain applicable. Report vulnerabilities using the
[security policy](SECURITY.md).
