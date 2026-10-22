# CI integration coverage

The `integration` workflow job runs only on Ubuntu because it exercises PostgreSQL, the Python forecasting worker, Go race tests, a real BFF HTTP server, and Chromium in one host network namespace. PostgreSQL uses an Actions service container; no AWS deployment is involved.

The job creates separate `stocksense` and `stocksense_e2e` databases inside its disposable PostgreSQL 16 service, applies migrations to both, and sends Go integration tests to the former. It starts the worker with a test-only process-local token and gives `STOCKSENSE_TEST_WORKER_URL` only to the real Go integration tests. It then starts the opt-in `STOCKSENSE_E2E=1` fixture, which is the sole permitted mock: a local external Cognito code/PKCE/JWKS provider. The fixture still uses real BFF session handling, PostgreSQL, and API routing.

The browser fixture requires `STOCKSENSE_E2E_RUNTIME_DATABASE_URL` separately from the owner fixture URL. The prepared CI job provisions `stocksense_runtime` with the actual role script after migration and supplies a distinct job-only runtime password; the HTTP server cannot fall back to the test owner or bypass startup validation. This updated CI path has not been executed. Existing Session A fixtures/services are not restarted or reconfigured by this source change.

Playwright runs with `REAL_E2E=1`; Vite proxies browser requests to the running BFF fixture. Background worker and fixture process IDs are cleaned up in an `always()` step. Failure-only diagnostics include process logs and Playwright output, but the workflow never prints the test token.

This workflow definition has not been observed on GitHub Actions yet. It needs an Ubuntu runner with PostgreSQL client tools, Node, Go, Python, uv, and Playwright Chromium installation support. The existing API, node, worker, and synthetic jobs remain focused gates.

The node job also prepares `node --test scripts/test_web_bundle.mjs` as a one-minute-bounded production-graph gate. It builds in memory and checks that optional charts and operational route implementations are absent from static entry dependencies but remain dynamically reachable. This command passed locally; the workflow edit has not been pushed or executed remotely. Worker pytest includes generated synthetic-scenario integration via a test-only source path; no production worker dependency on the generator was introduced.

## Prepared manual race/PostgreSQL gate

`.github/workflows/ubuntu-race-postgres.yml` adds a manual-only, secret-backed disposable PostgreSQL verification definition. It has not been executed or triggered. See `ubuntu-race-postgres.md` for toolchain, exact commands, security boundaries, required owner/admin approvals and deliberately pending CSV acceptance. It does not replace the existing browser/live-worker gates or authorize remote source transfer. Existing automatic CI fixture credentials are not copied into the new workflow; review them separately before approving execution of those jobs.
