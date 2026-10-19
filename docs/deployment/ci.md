# CI integration coverage

The `integration` workflow job runs only on Ubuntu because it exercises PostgreSQL, the Python forecasting worker, Go race tests, a real BFF HTTP server, and Chromium in one host network namespace. It does not use Docker or any cloud service.

The job creates separate `stocksense` and `stocksense_e2e` databases inside its disposable PostgreSQL 16 service, applies migrations to both, and sends Go integration tests to the former. It starts the worker with a test-only process-local token and gives `STOCKSENSE_TEST_WORKER_URL` only to the real Go integration tests. It then starts the opt-in `STOCKSENSE_E2E=1` fixture, which is the sole permitted mock: a local external Cognito code/PKCE/JWKS provider. The fixture still uses real BFF session handling, PostgreSQL, and API routing.

Playwright runs with `REAL_E2E=1`; Vite proxies browser requests to the running BFF fixture. Background worker and fixture process IDs are cleaned up in an `always()` step. Failure-only diagnostics include process logs and Playwright output, but the workflow never prints the test token.

This workflow definition has not been observed on GitHub Actions yet. It needs an Ubuntu runner with PostgreSQL client tools, Node, Go, Python, uv, and Playwright Chromium installation support. The existing API, node, worker, and synthetic jobs remain focused gates.
