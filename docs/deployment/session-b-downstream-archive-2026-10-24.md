# Session B downstream archive acceptance — 2026-10-24

This checkpoint settles the source-level policy for purchase and transfer documents that already exist when a product or supplier is archived. The later native closeout recheck records the PostgreSQL and restricted-runtime execution; race and signed-session acceptance remain separate gates.

## Decision

Archive gates new catalog references and draft revisions. Existing purchase and transfer documents keep their saved snapshots and continue through submit, approval, release, dispatch, receipt, and cancellation using the existing policy, authority, quantity, reservation, branch, and idempotency checks. Archive does not silently reprice or cancel a document, release a reservation, or prevent receipt of in-transit stock.

## Changes

- Added `services/api/internal/application/catalog_downstream_lifecycle_test.go` with purchase and transfer regressions covering archive-after-draft followed by downstream transitions.
- Documented the state decision in `docs/workflows/catalog-archive-readiness.md` and `docs/workflows/catalog-lifecycle.md`.
- No production Go business-logic change was needed; current active guards remain on new purchase/revise and transfer creation paths.

## Verification

- `gofmt -w services/api/internal/application/catalog_downstream_lifecycle_test.go` — passed.
- The original source-only run recorded the two PostgreSQL cases as skipped because `STOCKSENSE_TEST_DATABASE_URL` was unset.
- A fresh disposable native PostgreSQL run now passes all six archive cases, both owner/restricted runtime workflow variants, migration rollback checks, and the full `go test ./...` retry. Exact commands and limits are recorded in [the native closeout recheck](session-b-native-closeout-2026-10-24.md).

## Remaining gate

The backend lifecycle gate is complete for the documented archive policy, including direct branch denial, audit/outbox/idempotency rollback, over-receipt, reservation release and concurrent approval assertions. Real Cognito/browser acceptance remains a separate gate.
