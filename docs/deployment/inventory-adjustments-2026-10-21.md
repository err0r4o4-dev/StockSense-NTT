# Inventory adjustment checkpoint — October 21, 2026 (Asia/Bangkok)

Execution crossed local midnight; retained timestamps are October 20 UTC. Production remains **NOT READY**. No phase newly complete; the roadmap continues.

## Implemented boundary

Dedicated `inventory-adjustment.tsx` replaces only the Inventory route's generic adjustment form. Other generic operational forms are unchanged. Existing Go/PostgreSQL mutation, roles, transactional stock semantics and authorization are not modified by this slice. `apiRequest` gains an optional explicit logical idempotency key; all other callers retain automatic UUID defaults and cookie/tenant headers.

Validated current memberships gate controls and are rechecked at submission; tenant drafts and old responses are isolated. Raw string syntax prevents fractional rounding, unsafe conversion and browser truncation before an exact integer is submitted. Body/key freeze, no automatic retry, validated response identity, safe errors, origin-only invalidation and tenant-keyed in-memory reconciliation replace unsafe repeated-key generation for this form. No new synthetic business results or durable recovery guarantee.

## Actual regression evidence

All paths below are under `.local/verify/` and retain stdout/stderr/evidence. Failures were not deleted or reclassified as passes.

| Run | Observed result |
| --- | --- |
| `20261021T000608-40c8e79a` | Role-control RED4 failed /10 unselected: viewer, purchasing, unknown and missing membership still saw adjustment controls. |
| `20261021T000610-5eaede77` | Explicit logical-key RED1 failed /2 unselected: retries generated different keys. |
| `20261021T001034-77d57c43` | First focused2 failed /15 passed: native number-step validation suppressed accessible fractional errors, and a permission observer assertion ran before notification. Added explicit form validation and waited for notification. |
| `20261021T001139-88b0cf1b` | Focused17 passed. |
| `20261021T001231-b9e0e7f7` | Additional permission-snapshot/current-cache RED2 failed /19 unselected. |
| `20261021T001347-1dbd4146` | Hardened3 failed /39 passed: query tracked-property usage missed data-only membership updates; the ledger integration seeded membership before its original request settled. Read reactive membership data and independently recheck cache at submit; wait for the fixture request to settle. |
| `20261021T001500-10d3bbb0` | Focused42 passed; navigation additions44 passed at `20261021T001619-8a290ff1`. |
| `20261021T001753-4a61df83`, `20261021T001811-68d82188` | Separate retention/default-value RED1 each. Recovery prefix now explicitly has `gcTime: Infinity`; successful recovered forms must reset to blank, not their recovered defaults. |
| `20261021T001828-80216474`, `20261021T001927-97862501` | Each1 failed /43 passed: resetting undefined still retained the recovered numeric input. Final raw-string form defaults/reset fixed this without a numeric cast. |
| `20261021T002044-7c764c8c` | Too-narrow name filter skipped25; this is NOT a reproduced failure or passing behavior check. |
| `20261021T002118-3397c31d` | Actual rounding RED2 failed /4 passed /19 unselected. Fractional text near the upper/lower bound rounded to an accepted integer. |
| `20261021T002208-cb67cba9` | After schema-only change, still2 failed /52 passed because native number input normalization lost the raw fractional text. Exact text input plus pre-conversion syntax validation produced54 passed at `20261021T002313-0a06876a`. |
| `20261021T002552-665c8f7e` | Browser `maxLength` truncation RED1 failed /6 passed /27 unselected for an overlong leading-zero integer. Removed quantity input truncation; schema rejects the complete raw value. Focused7 passed /27 unselected at `20261021T002619-3d5a0148`. |

## Final available checks

- Full web **285 passed /30 files**, exit0, `20261021T002725-7978d6b9`: `verify_local.py command --name adjustment-final-web --timeout 85 -- node node_modules/vitest/vitest.mjs run --root apps/web`. Includes 34 adjustment tests, shared API compatibility and existing adjustment-to-balance/ledger invalidation integration. Quantity boundaries±1e12, wrong/malformed success identities/values/timestamps, late completion key ownership and recovery across tenants are covered. Recovery tests inspect the explicit GC option; no fake-clock test advances beyond five minutes.
- Browser **16 presentation passed /1 real CSV skipped**, build/cleanup exit0, `20261021T002725-5b8002a0`: six-spec `verify_local.py web-ui` command with timeout80/build45/ready15. Existing viewer checks now assert no adjustment write control. New mobile operator scenario simulates an ambiguous503 and validates identical body/key on retry and a validated accepted response. It does not execute a real stock transaction. An earlier finalizing run also passed284 web /16 presentation before the added truncation regression.
- TypeScript `node ../../node_modules/typescript/bin/tsc -b --pretty false` and ESLint `node ../../node_modules/eslint/bin/eslint.js . --max-warnings=0` exited0 from `apps/web` after final source changes. Production build entry446.85kB/gzip135.45; operations26.02kB/gzip6.90; no runtime performance claim.
- Mobile operator screenshot from `20261021T002410-8f5ad1ff` was inspected; empty post-success inputs, accessible labels/status and no horizontal page overflow. Other reviewed screenshots/test variants cover desktop/mobile read states. No full application visual/role audit is claimed.

## Security and remaining gates

Final independent follow-up source review reported no remaining blockers after the exact-text correction. Main-agent verification subsequently passed all final checks above. Production graph tests passed3 at `.local/verify/20261021T002953-29906e40/`; `node scripts/generate-contracts.mjs --check` confirmed current artifacts, and `node --test scripts/test_generate_contracts.mjs scripts/test_inventory_read_contract.mjs` passed7. These source checks do not substitute for database acceptance.

Independent source review identified fractional-rounding risk; direct failing and passing runtime component regressions cover the finding and variants. Reviewers execute no tests. A separate commit-pinned isolated post-patch-validation campaign was **not run**; direct workspace RED/GREEN, variants, full regressions and independent source review are not represented as that campaign. No authentication/authorization, RLS or backend validation was weakened.

Real signed-session branch access, current-authority replay, concurrent/ambiguous stock persistence and PostgreSQL transaction acceptance for this UI remain pending approved Go/PostgreSQL execution. The known Smart App Control test-executable block was not retried or bypassed. The separately added balance-read Go regression also remains unexecuted despite offline vet/build passing. Ubuntu authorization/source transfer/push/service containers and CI-secret provisioning remain unconfirmed. No deployment, remote CI or paid operation occurred.

Next inspect remaining quantity-entry surfaces, beginning with absolute stock counts, for the same exact raw-integer requirement. Native Excel, broader catalog/procurement/reporting/connector/model operations and production gates remain open.
