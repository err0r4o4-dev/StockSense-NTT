# Session B — isolated native closeout recheck (2026-10-24)

This checkpoint reran the current source against disposable PostgreSQL 16.15 without loading `.env`, using a new loopback cluster, private data directory, random migration-owner and restricted-runtime credentials, and owned-process cleanup. No shared database, API, worker, Cognito session, AWS resource, deployment, or paid inference was changed.

## Results

| Area | Result | Evidence |
| --- | --- | --- |
| Native SQL/RLS/grants | **73/73 PASS** | `scripts/verify_database_security.py --backend native --scenario fresh --check all`; owned cluster reported `ready=true`, graceful stop and process closure. |
| Archived purchase/transfer lifecycle | **6/6 PASS** | Existing submit/approve/release/dispatch/receive, snapshot preservation, over-receipt rollback with unchanged audit/outbox/idempotency effects, cancellation/reservation release, branch denial after archive, and concurrent approval. |
| Restricted runtime workflow | **2/2 PASS** | Owner and actual `stocksense_runtime` LOGIN variants of `TestRuntimeRoleCompletesOperationalWorkflow`; receiving rollback trigger and append-only paths exercised. |
| Migration/rollback evidence | **2 top-level PASS plus 7 approval subtests PASS** | `TestMigrationsDownUpWithinRollback` and `TestApprovalRollbackRefusesLossOfWorkflowEvidence`. |
| Full Go suite | **PASS on retry** | `go test ./... -count=1`: all API, module, platform and e2e packages passed. The first run had one non-reproducible fixture key collision; the inventory pagination test passed 5/5 in isolation and the full suite passed on the clean retry. |
| Go static checks | **PASS** | `go vet ./...`. |
| Web | **1254/1254 PASS** | Full Vitest run; typecheck, lint and production build also passed. |
| Contracts/bundle | **PASS** | OpenAPI generated-artifact check and 3 web bundle checks. |
| Worker | **79/79 PASS** | Pytest with task-owned `--basetemp` and cache directory. The default run reproduced the known global-temp permission errors; no source change or policy bypass was used. |

## Limits that remain open

- `go test -race` cannot start on this Windows host: after moving `GOCACHE` into the workspace and enabling cgo, the toolchain reports `cgo: C compiler "gcc" not found`. No compiler substitution or host-policy bypass was attempted.
- The archive matrix now has direct PostgreSQL assertions for branch denial, audit/outbox/idempotency rollback, over-receipt, reservation release and concurrent approval. Tenant denial remains covered by the broader restricted-runtime suite; real Cognito signed-session/browser acceptance is still separate.
- Real Cognito signed-session/browser acceptance still needs designated administrator and branch-restricted identities. Intercepted/test-provider browser evidence is not promoted to Cognito evidence.
- AWS Application remains blocked by the regional Lambda quota; the three accepted worker HIGH CVEs and the Bedrock destination-region policy remain external release gates.

The disposable run directories and logs are under `.local/verify/` and contain no committed credentials. This evidence does not authorize deployment, pushing, or shared-runtime replacement.
