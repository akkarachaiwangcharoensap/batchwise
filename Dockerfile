# syntax=docker/dockerfile:1
FROM node:24-trixie-slim AS base

WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PYTHONUTF8=1 \
    PATH="/opt/venv/bin:$PATH" \
    PIPELINE_PYTHON=/opt/venv/bin/python \
    FLYER_DB=/data/sources/flyers.db \
    STATSCAN_DB=/data/sources/statscan.db \
    BENCHMARK_DB=/data/sources/benchmark.db \
    USER_DB=/data/user/user.db \
    PIPELINE_STATE_DIR=/data/state \
    PIPELINE_RAW_DIR=/data/raw \
    FLYER_PRICE_OVERRIDES=/data/overrides/item-prices.json \
    FLYER_CATEGORY_OVERRIDES=/data/overrides/item-categories.json \
    BENCHMARK_SEEDS=/app/data/curated/overrides.json \
    DATASET_REFRESH_ENABLED=0 \
    FLYER_REFRESH_ENABLED=0

RUN apt-get update \
    && apt-get install -y --no-install-recommends python3 python3-venv ca-certificates libstdc++6 \
    && rm -rf /var/lib/apt/lists/* \
    && python3 -m venv /opt/venv \
    && mkdir -p /data/sources /data/user /data/state /data/raw /data/overrides \
    && chown -R node:node /app /data
COPY requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt

FROM base AS dependencies
COPY package.json package-lock.json .npmrc ./
RUN npm ci \
    && node -e 'const D = require("better-sqlite3"); const db = new D(":memory:"); db.prepare("SELECT 1").get(); db.close()'

FROM dependencies AS development
COPY requirements-dev.txt requirements-enrichment.txt ./
RUN pip install --no-cache-dir -r requirements-dev.txt -r requirements-enrichment.txt
COPY --chown=node:node . .
USER node
ENV NODE_ENV=development NEXT_DIST_DIR=.next-dev HOSTNAME=0.0.0.0 PORT=3000
EXPOSE 3000
ENTRYPOINT ["/bin/sh", "/app/docker/entrypoint.sh"]
CMD ["node", "node_modules/next/dist/bin/next", "dev", "--hostname", "0.0.0.0", "--port", "3000"]

FROM dependencies AS build
COPY . .
ENV NODE_ENV=production NEXT_DIST_DIR=.next NEXT_OUTPUT=standalone
RUN npm run build -- --webpack

FROM base AS production
ENV NODE_ENV=production NEXT_DIST_DIR=.next HOSTNAME=0.0.0.0 PORT=3000
COPY --from=build --chown=node:node /app/.next/standalone ./
COPY --from=build --chown=node:node /app/.next/static ./.next/static
COPY --from=build --chown=node:node /app/public ./public
# These are loaded by subprocesses or filesystem paths, outside Next's JS graph.
COPY --chown=node:node grocery_pipeline ./grocery_pipeline
COPY --chown=node:node flyer_ingest.py ./
COPY --chown=node:node data/curated ./data/curated
COPY --chown=node:node docker ./docker
USER node
RUN node -e 'const D = require("better-sqlite3"); const db = new D(":memory:"); db.prepare("SELECT 1").get(); db.close()' \
    && python -m grocery_pipeline --help \
    && python -c 'from pathlib import Path; assert not list(Path("/app").rglob("*.db*")), "Database files must not be packaged"; assert not list(Path("/app").glob(".env*")), "Environment files must not be packaged"'
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=10s --start-period=30s --retries=3 CMD ["node", "/app/docker/healthcheck.mjs"]
ENTRYPOINT ["/bin/sh", "/app/docker/entrypoint.sh"]
CMD ["node", "server.js"]
