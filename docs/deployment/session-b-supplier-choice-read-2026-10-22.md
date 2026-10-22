# Session B — Supplier choice read validation

วันที่ 2026-10-22. **LOCAL FRONTEND VERIFIED; P0 NOT RESOLVED; Phase 3 IN_PROGRESS.** ไม่เปลี่ยน shared runtime/database/credentials หรือหลักฐาน Session A ไม่ commit/push/deploy

## 1. P0 findings และ root causes

Session A findings A-001/A-002 ยังเปิด: owner/BYPASSRLS runtime fallback และ missing `goods_receipt_items` SELECT/INSERT grants. Source fixes, intended `stocksense_runtime`, migration separation, migration 15 และ historical isolated SQL evidence อยู่ใน `docs/deployment/session-b-database-security-2026-10-22.md`; actual shared API role and receiving acceptance remain UNVERIFIED.

## 2. Supplier choice gap and fix

Generic `ReferenceSelect` validated only display-oriented IDs and optional names. Supplier Catalog therefore could render a foreign-tenant row, malformed UUID/lead-time/timestamp, duplicate IDs or malformed shared infinite-query pages before `SupplierDetails` performed its own detail validation. The consumer boundary also had no safe raw-cache validation before the infinite observer read `pages`.

Added `SupplierChoiceSelect` and wired only Supplier Catalog to it. It validates each network and raw-cache page against the persisted supplier shape, selected organization, UUID/name/lead-time/timestamp bounds, unique IDs, 21-row lookahead and contiguous offsets. Unsafe or denied data is concealed; saved labels and selection are not exposed until a valid fresh read. Explicit retry is required after 401/403. Search changes preserve validated selection and nested supplier/detail/terms drafts; invalid later pages retain earlier choices and can be retried. Selection events re-read the current validated cache before calling the form controller.

Generic `ReferenceSelect` remains unchanged for branch/product/category and other consumers.

## 3. Files

- `apps/web/src/features/products/supplier-choice-select.tsx` (new)
- `apps/web/src/features/products/supplier-choice-read.test.tsx` (new)
- `apps/web/src/features/products/supplier-catalog.tsx`
- supplier catalog/search/terms test fixtures with complete persisted supplier rows
- `TODO.md`, `docs/workflows/catalog-lifecycle.md`, this report

## 4. Verification

| Check | Result |
|---|---|
| Initial supplier boundary RED | **15 failed / 15** against the missing validation/cache boundary |
| Focused supplier choice tests | **PASS 15/15** |
| Related supplier catalog/search/terms tests | **PASS 73/73** |
| Full web suite | **PASS 1086 tests / 61 files** |
| Typecheck | **PASS exit 0** |
| ESLint | **PASS exit 0**, max-warnings=0 |
| Production build | **PASS exit 0**; existing Vite chunk >500kB warning |
| Generated contract drift | **PASS**, artifacts current |
| Contract/inventory/receipt/bundle checks | **PASS 18/18** |
| `git diff --check` | **PASS exit 0**, CRLF notices only |
| Go startup/receiving/RBAC/race | **BLOCKED** Smart App Control; no bypass/retry |
| Python/Python-supervised browser | **BLOCKED** Windows Application Control; no interpreter substitution |
| Signed-session/restricted API/PostgreSQL | **BLOCKED** designated identities and approved isolated runtime unavailable |

Commands:

```powershell
npm run test --workspace @stocksense/web -- src/features/products/supplier-choice-read.test.tsx src/features/products/supplier-choice-search.test.tsx src/features/products/supplier-catalog.test.tsx src/features/products/supplier-term-recovery.test.tsx src/features/products/supplier-terms-read.test.tsx
npm test
npm run typecheck
npm run lint
npm run build
node scripts/generate-contracts.mjs --check
node --test scripts/test_generate_contracts.mjs scripts/test_inventory_read_contract.mjs scripts/test_receipt_read_contract.mjs scripts/test_web_bundle.mjs
git diff --check
```

Evidence logs: `.local/session-b-supplier-choice-read/` (`web-red.log`, `web-first.log`, `web-related-green.log`, `web-full.log`, quality/build/contract logs). The initial RED log is retained; final checks contain no local failures.

## 5. Session A handoff

Session A report SHA-256 remains `44E9EDD7CEFAF327797BDB59E0673568B03D0AA04CF001F2538E59155EFA61AD`; no Session A evidence/runtime/database was changed. Independently verify supplier search/page/tenant denial, detail and terms read scoping, same-key draft continuity and server authorization with designated signed identities. Frontend tests do not prove RLS, branch restrictions, audit/outbox atomicity or persistence.

## 6. Remaining Phase 3 and next milestone

Archive/restore and status filtering still require authoritative state/version, downstream eligibility, migrations, contracts, concurrency and database acceptance. Existing product/supplier pagination/search/category filtering remains locally covered but signed-session/Go/PostgreSQL acceptance is pending. Next independent task is to inspect the remaining supplier terms/reference read boundary or archive/restore prerequisites; do not implement archive flags without the settled backend contract.
