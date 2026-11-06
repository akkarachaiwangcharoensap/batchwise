# Project working agreement

Read `README.md`, `docs/PLAN.md`, and `docs/BENCHMARK_GUIDELINES.md` before working on the Statistics Canada benchmark feature. The plan records repository findings and conservative corrections to the supplied guideline. Its proposed interfaces are designs, not existing functionality.

- Investigate, document the plan, and present the Phases 1–2 checkpoint before implementing. Resume implementation when the user authorizes the next phase or explicitly asks to proceed automatically.
- Preserve the existing flyer ingest invocation, API fields and parameters, URL state, saved preferences, item pages, and back-navigation behavior. Extend contracts additively.
- Keep source ownership separate: flyer ingest writes `flyers.db`, StatCan ingest writes `statscan.db`, and the matcher writes `benchmark.db`. Web connections are read-only; refresh work runs in a separate worker.
- Label calculated values and assumptions honestly. Every benchmark needs its basis, confidence, geography, reference month, and attribution. Prefer no match over a questionable match.
- Follow verified source semantics: StatCan averages include sales and promotions where applicable. Do not call them regular-only prices. Reject ambiguous flyer quantities for benchmarking without silently changing legacy flyer calculations.
- Keep refreshes idempotent, atomic, observable, protected, and safe under failure. Store curated mappings in version-controlled seed files. Never make flyer ingestion depend on StatCan availability.
- Ask before destructive operations, non-additive source-schema changes, deleting databases, or rewriting history. Do not modify external ingestion jobs or schedules without authorization.
- Work in verifiable phases. Run relevant offline tests and checks, record results and deviations in `docs/PLAN.md`, and distinguish measured results from future acceptance targets.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
