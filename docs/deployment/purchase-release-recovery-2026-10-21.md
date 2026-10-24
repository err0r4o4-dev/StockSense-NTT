# Purchase release recovery — 2026-10-21

Status: frontend reliability correction COMPLETED_LOCAL; real release/idempotency/approval/branch reacceptance EXTERNAL_VERIFICATION_PENDING. No phase newly complete; production NOT READY.

## Implemented

`apps/web/src/features/purchase-release.tsx` replaces only the generic purchase release action with a dedicated organization-keyed recovery form. It exposes controls only for current `organization_admin` and `purchasing_manager` memberships, rechecks the idle membership cache immediately before sending and inside the mutation, and quarantines the originating organization after a server 401/403 until explicit access refresh. Submit, cancel, create and approval-inbox actions remain unchanged.

The form freezes the purchase-order ID, `{}` body and one Idempotency-Key in session query memory. Network/5xx/retry_required, malformed or mismatched successful responses and any ambiguous outcome retain the attempt and lock editing. Only a definitive first `422 validation_error` or `409 conflict` clears it for correction; a later rejection cannot erase uncertainty. Pending/remount and tenant guards prevent duplicate or cross-organization sends. A successful response is accepted only when its ID matches, organization matches, status is literal `released`, and `created_at` is a valid timestamp. The client does not claim revision-level guarantees because the existing API does not accept an expected-version release payload.

Successful mounted release clears the attempt and refreshes purchase-order and approval reads; unmounted completion remains recoverable for explicit same-key reconciliation. Full reload loses recovery, so the UI directs users to inspect saved orders before replacement. Go remains authoritative for approved status, approval version/expiry, completed steps, branch access and approver authority. Release does not add on-hand stock.

## Evidence

- RED `.local/verify/20261021T032506-35bdb9e6`:18 failing regressions against the generic release form, reproducing fresh-key retries, missing role gate, editable uncertain requests and unvalidated success handling.
- Focused GREEN `.local/verify/20261021T032655-bf7f4f68`:18passed. Final recovery suite `.local/verify/20261021T062307-8da22951`:663passed/40files, exit0. Remounted recovered releases reopen as uncertain so a pending operation cannot leave the form locked without a retry path.
- Final seven-spec browser presentation `.local/verify/20261021T044134-5611bebb`:37passed/1intentional real-CSV skip, build and cleanup exit0. Existing browser coverage is intercepted presentation/state behavior and does not establish release persistence or signed authorization.
- TypeScript project build and ESLint max-warnings0 from `apps/web`: exit0 after the change. `git diff --check`: exit0 with existing line-ending warnings. Independent read-only review confirmed release roles and `{}` contract: only `organization_admin`/`purchasing_manager`; no blockers.

Go executables remain blocked by Smart App Control; no retry/bypass. No real Go/PostgreSQL/race, Cognito, remote Actions, source transfer, push, secret inspection, installation or deployment occurred. Approval/idempotency runtime acceptance remains pending. Purchase rejected-goods accounting intentionally remains supplier-replacement semantics and was not changed.

Next: inspect remaining generic workflow mutations and dependent procurement lifecycle gaps; do not broaden this release correction into a speculative version-aware API.
