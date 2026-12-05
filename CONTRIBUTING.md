# Contributing

Read [AGENTS.md](AGENTS.md) and the relevant [guides](docs/README.md) before editing.
The application source is currently unlicensed; no reuse license is implied by
repository visibility.

## Development setup

For container development, follow [deployment](docs/DEPLOYMENT.md#container-development).
Use `compose.dev.yaml` on its own; it mounts source directories and keeps Linux
dependencies and development data separate from the host and production volume.
The [structure guide](docs/PROJECT_STRUCTURE.md) describes where new code belongs.

Follow [setup](docs/SETUP.md), then install development dependencies:

```sh
.venv/bin/python -m pip install -r requirements-dev.txt -r requirements-enrichment.txt
npx playwright install chromium
```

Use `.venv/Scripts/python.exe` on Windows. Linux may require Playwright's system
libraries (`npx playwright install-deps chromium`). Downloads are installation
steps; tests use synthetic fixtures and do not fetch real flyers or models.

## Checks

```sh
npm run check:repo
npm test
npm run typecheck
npm run lint
npm run format:check
.venv/bin/python -m pytest -q
.venv/bin/python -m ruff check grocery_pipeline tests docker
.venv/bin/python -m ruff format --check grocery_pipeline tests docker
.venv/bin/python flyer_ingest.py --selftest
git diff --check
```

Format changed TypeScript/CSS/config files with Prettier and Python pipeline/tests
and container helpers with Ruff. `flyer_ingest.py` retains its existing formatting and invocation.
`npm run typecheck` generates Next.js route types and `next-env.d.ts` first, so
it also works before the first development server or build in a fresh checkout.
Run `npm run check:repo` before staging and after staging to catch runtime files,
common credential patterns and missing local Markdown link destinations. It does
not replace a full secret/history review or check remote URLs/heading fragments.

## Browser checks

The development suite starts its own fixture app on port 3101:

```sh
npm run test:e2e
```

For the local production smoke suite, build first:

```sh
NEXT_DIST_DIR=.next-build npm run build -- --webpack
npm run test:e2e:smoke
```

On PowerShell, set `$env:NEXT_DIST_DIR = ".next-build"` before building.
`playwright.production.config.ts` starts that build with isolated source/user DBs
in `/tmp/flyer-web-e2e`, as used by the existing fixture suite. Run browser suites
one at a time: they share that disposable directory and port. Do not rebuild a
directory while its server is running. The production configuration can also
run other suites via `npx playwright test --config playwright.production.config.ts`.

Separate offline capture checks use `npm run test:capture`. This suite is not
included in the main browser smoke selection.

### Known broader-suite failure

On November 24, 2026, `prices.spec.ts`'s shared-price correction scenario expected
`$0.75 per kg` after a price change but the item had no selected reference. It
failed at the same assertion on an unchanged HEAD snapshot. See [PLAN.md](docs/PLAN.md),
section 66, for measured results. The smoke selection covers saving and welcome
navigation; it does not claim the full browser suite passes. Resolve or assess
this comparison failure before treating the full suite as a release gate.

## Change requirements

- Preserve existing API fields, URL state, saved records and Back behavior.
- Keep source ownership separate and web source connections read-only.
- Label calculated values, assumptions, geography, month, confidence and sources.
- Use fixture data for destructive/refresh tests. Never modify external jobs or
  schedules as a side effect of development.
- Keep curated matching rules in version control and production state out of it.
- Update the appropriate guide and record verification/deviations in `docs/PLAN.md`.

For benchmark implementation work, complete the required investigation checkpoint
in AGENTS.md. The supplied benchmark guideline and old plan interfaces are not
descriptions of current code. Follow the installed Next.js guides in
`node_modules/next/dist/docs/` before changing framework behavior.
