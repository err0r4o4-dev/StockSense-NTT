# Workflow submission recovery — 2026-10-21

Status: frontend reliability correction COMPLETED_LOCAL; real submission/idempotency/authorization reacceptance EXTERNAL_VERIFICATION_PENDING. No phase newly complete; production NOT READY.

## Implemented

`apps/web/src/features/workflow-submit.tsx` replaces generic submit forms for purchase orders and transfers. Purchase submission requires current `organization_admin` or `purchasing_manager`; transfer submission uses the existing stock roles. Both forms recheck the idle organization membership cache before send and inside the mutation, quarantine the originating organization after 401/403, and provide explicit access refresh.

Each attempt freezes organization, document ID, `{}` body and one Idempotency-Key in session query memory. Ambiguous network/5xx/retry-required, malformed/mismatched success and subsequent validation/conflict responses retain the attempt and lock editing. Only a definitive first `422 validation_error` or `409 conflict` clears it. Validated success requires matching ID and organization, literal `pending_approval`, and valid `created_at`; success refreshes only the originating document collection. Full reload recovery remains intentionally unavailable; inspect saved documents before replacement.

The server remains authoritative for draft status, branch scope, policy matching, approval steps, expiry and audit/outbox transactions. No backend route, schema, migration or approval semantics changed; release, cancel, receiving and dispatch remain separate components.

## Evidence

- Focused `.local/verify/20261021T061651-ead2dbb3`:7passed for same-key/body retry, purchase/stock role boundaries, validated success and first-versus-uncertain conflict handling.
- Final `verify_local.py command --name workflow-recovery-final --timeout 90 -- node node_modules/vitest/vitest.mjs run --root apps/web`: `.local/verify/20261021T062307-8da22951`,663passed/40files, exit0. Remounted recovered submissions reopen as uncertain so a pending operation cannot leave the form locked without a retry path.
- Final seven-spec browser presentation `.local/verify/20261021T061841-6ae9e69f`:37passed/1intentional real-CSV skip, build and cleanup exit0. This is intercepted presentation/state verification, not persisted submission acceptance.
- TypeScript build and ESLint max-warnings0 from `apps/web`: exit0 after removing the obsolete generic action form. `git diff --check`: exit0 with existing line-ending warnings. No contract artifacts changed.

Go executables remain blocked by Smart App Control; no retry/bypass. No real Go/PostgreSQL/race, Cognito, remote Actions, source transfer, push, secret inspection, installation or deployment occurred. Production remains NOT READY.

Next: inspect remaining catalog/import/reporting lifecycle work; generic submit/release/cancel mutation recovery is now covered locally.
