# Release readiness checkpoint — 2026-10-25

This checkpoint verifies the current working tree in disposable local environments. It does not publish, deploy, run a shared migration, or import operational sales. Evidence is under `.local/release-readiness-20261025-v1/`.

## Checks run

| Area | Result |
| --- | --- |
| Web focused Stock Alerts/dashboard | PASS: 10/10 |
| Web full Vitest | PASS: 1,540/1,540 across 106 files |
| Web lint, typecheck, build, bundle | PASS; bundle remains above Vite's advisory size threshold |
| Stock Alerts browser presentation | PASS: 2/2 at desktop/mobile using intercepted APIs |
| AI worker | PASS: 80/80 |
| Retail preparation scripts | PASS: 98/98 |
| Contracts and release-tool tests | PASS; 38/38 infrastructure/release tests, one intentional skip |
| Infrastructure | PASS: infra tests 38/38, TypeScript build, legacy CDK synth and staging CDK synth |
| Disposable PostgreSQL fresh schema | PASS: all migrations through 000019 and security/RLS checks |
| Disposable PostgreSQL upgrade schema | PASS after making runtime grants conditional for tables introduced by 000018/000019 |
| Go API focused and full race suite | PASS: focused migration/stock-alert checks and full `go test -race ./...` |
| Import lifecycle rollback | PASS: reconciliation evidence remains protected when RLS hides rows; empty/legacy-only rollback remains allowed |

The release fixes made during this checkpoint are:

1. `000017_import_job_lifecycle.down.sql` temporarily disables `FORCE ROW LEVEL SECURITY` while its migration owner checks for reconciliation evidence, then restores it. A non-superuser owner can no longer downgrade away evidence hidden by tenant RLS.
2. `infra/local/runtime-role.sql` grants tables introduced by later migrations only when those tables exist. Older schemas can be provisioned before migrations 000018/000019 and receive those grants after the later migrations run.
3. `import_job_lifecycle_migration_test.go` contains the regression for the RLS-hidden evidence case.

The four existing sales-import browser cases still fail when a concurrent unsaved-navigation dialog intercepts a navigation click; the combined run had 9 passes, 4 failures and 1 intentional skip. The Stock Alerts browser spec passes independently. This known UI workflow issue remains a release gate for the full browser matrix.

## Deployment status

No deployment was executed. The current branch is `develop`, but the working tree contains uncommitted changes and the staging workflows require a complete commit SHA already present on remote `develop`. The latest remote CI read shows the prior committed `d4bc7a3` CI runs failed, while the older staging web publication run `40111546836` succeeded for that older frontend source. The current Stock Alerts/API/migration changes are not in that deployed source.

The backend workflow only prepares immutable API, worker or migration artifacts; it does not update Lambda/ECS or execute migrations. Before a staging rollout, an operator must review a committed source, recovery point, schema compatibility and change set. The deployed worker replacement remains blocked by the recorded ECR `HIGH=3` findings. Signed Cognito acceptance also remains open because the available account has no organization membership.

No AWS mutation, Git push, database write, migration against staging, CloudFormation update, operational import or new cloud resource was performed. GitHub Actions was read-only inspected; no dispatch was attempted.

## Safe next release sequence

1. Resolve the four sales-import browser failures and rerun the full browser matrix.
2. Review the three release-owned file changes and all concurrent user changes, then create a reviewed commit on `develop`.
3. Run the CI workflow for that exact SHA and keep the API/worker/migration artifacts separate.
4. Take and verify a staging recovery point; inspect the CloudFormation change set and migration compatibility.
5. Deploy the reviewed API/frontend pair to staging, apply migration 000019 only through the approved operator path, and verify rollback evidence.
6. Use designated Cognito administrator and branch-restricted identities to test the signed import → forecast → risks flow. Keep Favorita/M5/UCI in separate organizations and do not import until explicit operational approval.

The exact commands and evidence index are recorded in `.local/release-readiness-20261025-v1/release-evidence-20261025-v2.json`.
