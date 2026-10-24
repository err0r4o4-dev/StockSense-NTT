# Workflow cancellation recovery — 2026-10-21

Status: frontend reliability correction COMPLETED_LOCAL; real cancellation/idempotency/authorization reacceptance EXTERNAL_VERIFICATION_PENDING. No phase newly complete; production NOT READY.

## Implemented

`apps/web/src/features/workflow-cancel.tsx` replaces the generic cancel forms for purchase orders and transfers. Purchase cancellation requires current `organization_admin` or `purchasing_manager`; transfer cancellation requires the existing stock roles. Both forms recheck the idle organization membership cache before send and inside the mutation, quarantine the originating organization after 401/403, and provide explicit access refresh.

Each attempt freezes organization, document ID, `{}` body and one Idempotency-Key in session query memory. Ambiguous network/5xx/retry-required, malformed/mismatched success and subsequent validation/conflict responses retain the attempt and lock editing. Only a definitive first `422 validation_error` or `409 conflict` clears it. Validated success requires matching ID and organization, literal `cancelled`, and a valid `created_at`; successful mounted cancellation refreshes only the originating document collection. Full reload recovery remains intentionally unavailable; inspect saved documents before replacement.

Submit, create, receiving, dispatch and approval actions remain separate. No backend route, schema, migration or server-owned transition semantics changed.

## Evidence

- Focused `.local/verify/20261021T060610-56fe3f88`:7passed for role boundaries, same-key/body retry, validated success and first-versus-uncertain rejection handling.
- Final `verify_local.py command --name workflow-recovery-final --timeout 90 -- node node_modules/vitest/vitest.mjs run --root apps/web`: `.local/verify/20261021T062307-8da22951`,663passed/40files, exit0. A read-only review found remount recovery could restore a pending attempt without uncertainty; cancel, submit and release now reopen recovered attempts as uncertain before retry.
- Final seven-spec browser presentation `.local/verify/20261021T060944-0238e74b`:37passed/1intentional real-CSV skip, build and cleanup exit0. This remains intercepted presentation/state verification, not persisted cancellation acceptance.
- TypeScript build and ESLint max-warnings0 from `apps/web`: exit0 after the final test fix. `git diff --check`: exit0 with existing line-ending warnings. No contract or API artifact changes were needed.

Go executables remain blocked by Smart App Control; no retry/bypass. No real Go/PostgreSQL/race, Cognito, remote Actions, source transfer, push, secret inspection, installation or deployment occurred. Production remains NOT READY.

Next: inspect remaining generic submit/create paths only where a concrete reliability or contract gap is demonstrated; otherwise prioritize locally verifiable catalog/import or reporting acceptance rather than speculative backend changes.
