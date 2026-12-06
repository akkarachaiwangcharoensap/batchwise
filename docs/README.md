# Documentation

Start with the repository [README](../README.md). Current instructions are grouped
by task:

| Task                                      | Guide                                                                |
| ----------------------------------------- | -------------------------------------------------------------------- |
| Install and run                           | [Setup](SETUP.md)                                                    |
| Use the app                               | [User guide](USER_GUIDE.md)                                          |
| View or reproduce app screenshots         | [Screenshot gallery and capture instructions](screenshots/README.md) |
| Configure paths and access                | [Configuration](CONFIGURATION.md)                                    |
| Refresh or manage stored data             | [Data operations](OPERATIONS.md)                                     |
| Set up optional capture/OCR/model tools   | [Analysis](ANALYSIS.md)                                              |
| Use the HTTP API                          | [API reference](API.md)                                              |
| Understand ownership and workers          | [Architecture](ARCHITECTURE.md)                                      |
| Understand matching and reference choices | [Matching](MATCHING.md)                                              |
| Publish source or deploy the app          | [Release guide](RELEASE.md)                                          |
| Run development/production deployments    | [Deployment](DEPLOYMENT.md)                                          |
| Find code and runtime storage             | [Project structure](PROJECT_STRUCTURE.md)                            |
| Develop and verify changes                | [Contributing](../CONTRIBUTING.md)                                   |
| Report a vulnerability                    | [Security policy](../SECURITY.md)                                    |
| Maintain the icon font                    | [Font instructions](../app/fonts/README.md)                          |

## Plans and historical evidence

These documents preserve decisions and measurements. Later entries and current
code take precedence over earlier proposals:

- [PLAN.md](PLAN.md): investigation checkpoints, authorized implementation and
  dated verification results. Some early interfaces and behavior were superseded.
- [BENCHMARK_GUIDELINES.md](BENCHMARK_GUIDELINES.md): the original benchmark brief,
  retained as supplied. Its proposed regular-only-price wording and browser-only
  persistence do not describe the current implementation.
- [DATA_PIPELINE.md](DATA_PIPELINE.md): storage and retrieval findings, with a
  clearly marked proposal for immutable weekly history. Those proposed tables
  are not implemented.
- [ITEM_ENRICHMENT_PLAN.md](ITEM_ENRICHMENT_PLAN.md): research, earlier pilot limits
  and later implementation checkpoints. Use [ANALYSIS.md](ANALYSIS.md) for current
  setup and eligibility.

Test results in plans are measurements from those runs. Host acceptance, live
upstream availability and current dependency advisories need separate checks.
Documentation screenshots show stored data with their capture date and source
periods recorded in the [capture metadata](screenshots/capture.json); they are
not evidence of current offer availability or a new source refresh.
