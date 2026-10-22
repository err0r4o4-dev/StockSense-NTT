# Session B — Supplier terms shared-cache read validation

วันที่ 2026-10-22. **LOCAL FRONTEND VERIFIED; P0 NOT RESOLVED; Phase 3 IN_PROGRESS.** ไม่เปลี่ยน shared runtime/database/credentials หรือหลักฐาน Session A ไม่ commit/push/deploy

## งานและสาเหตุ

Supplier terms network responses ใช้ `readSupplierTermsPage`, แต่ query cache ที่เขียนโดย observer อื่นหรือ test/runtime code ถูกแสดงผ่าน `terms.data` โดยไม่ตรวจซ้ำที่ render boundary. Foreign tenant, duplicate product IDs หรือ `{items:null}` จึงอาจเผย saved terms หรือ edit controls ได้

เพิ่ม current-cache validation ใน `SupplierTerms` ด้วย contract เดิม: organization/supplier/product pair, UUIDs, exact integer bounds, distinct products, max 20 rows และ forward `next_offset`. ระหว่าง invalid/failed cache conceal rows and edit controls; explicit retry reloads the page. Network `queryFn` และ `select` ยังคงตรวจ parser เดิม, same-key terms recovery/paging/search behavior ไม่เปลี่ยน

## ไฟล์

- `apps/web/src/features/products/supplier-catalog.tsx`
- `apps/web/src/features/products/supplier-terms-read.test.tsx`
- `TODO.md`, `docs/workflows/catalog-lifecycle.md`, this report

## Verification

| Check | Result |
|---|---|
| Initial shared-cache RED | **3 failed / 3** |
| Focused terms-read suite | **PASS 21/21** |
| Full web suite | **PASS 1089 tests / 61 files** |
| Typecheck / ESLint | **PASS exit 0** |
| Production build | **PASS exit 0**; existing Vite chunk >500kB warning |
| Generated contract drift | **PASS**, artifacts current |
| Contract/inventory/receipt/bundle | **PASS 18/18** |
| `git diff --check` | **PASS exit 0**, CRLF notices only |
| Go startup/receiving/RBAC/race | **BLOCKED** Smart App Control; no bypass/retry |
| Python/Python-supervised browser | **BLOCKED** Windows Application Control; no interpreter substitution |
| Signed-session/restricted API/PostgreSQL | **BLOCKED** approved execution and designated identities unavailable |

Commands:

```powershell
npm run test --workspace @stocksense/web -- src/features/products/supplier-terms-read.test.tsx
npm test
npm run typecheck
npm run lint
npm run build
node scripts/generate-contracts.mjs --check
node --test scripts/test_generate_contracts.mjs scripts/test_inventory_read_contract.mjs scripts/test_receipt_read_contract.mjs scripts/test_web_bundle.mjs
git diff --check
```

Evidence: `.local/session-b-supplier-terms-cache/` (`web-red.log`, `web-green4.log`, `web-full.log`, quality/build/contract/diff logs). Session A report SHA-256 remains `44E9EDD7CEFAF327797BDB59E0673568B03D0AA04CF001F2538E59155EFA61AD`.

## Remaining scope

P0 actual restricted API role, receiving, branch/tenant denial, ledger/rollback and audit/outbox replay remain unverified. Phase 3 archive/restore/status semantics still require backend state/version, downstream eligibility, migration and concurrency decisions. This cache fix is local presentation integrity only.
