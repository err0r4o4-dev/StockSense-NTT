# Session B — Supplier Terms product-choice read validation

วันที่ 2026-10-22. **LOCAL FRONTEND VERIFIED; P0 NOT RESOLVED; Phase 3 IN_PROGRESS.** ไม่เปลี่ยน shared runtime/database/credentials หรือหลักฐาน Session A ไม่ commit/push/deploy

## งานและ root cause

The product selector inside Supplier Terms used the generic paginated reference shape (`id` plus optional display fields). It did not require tenant ownership or the persisted product fields before exposing a product label or allowing a terms selection. More critically, malformed shared infinite-query cache could reach `getNextPageParam` and dereference `lastPage.items` before any consumer validator ran.

เพิ่ม opt-in `validatePage` contract ให้ `ReferenceSelect` และใช้เฉพาะ Supplier Terms product selector. Product pages now validate full `productDetailSchema`, selected organization and distinct IDs. The paginated selector validates both network pages and selected raw cache; `getNextPageParam` safely handles malformed pages. Invalid/foreign/duplicate product choices are concealed and disabled until explicit retry. Generic branch/location/category selectors retain their existing contracts.

## Files

- `apps/web/src/features/reference-selects.tsx`
- `apps/web/src/features/products/supplier-catalog.tsx`
- `apps/web/src/features/products/supplier-product-choice-read.test.tsx` (new)
- supplier catalog/search/terms fixture rows completed with persisted product fields
- `TODO.md`, `docs/workflows/catalog-lifecycle.md`, this report

## Verification

| Check | Result |
|---|---|
| Raw shared-cache regression before guard | **FAILED** with `Cannot read properties of null (reading 'length')` in `getNextPageParam` |
| Focused product-choice suite after fix | **PASS 5/5** |
| Related reference/supplier suites | **PASS 63/63** |
| Full web suite | **PASS 1094 tests / 62 files** |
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
npm run test --workspace @stocksense/web -- src/features/products/supplier-product-choice-read.test.tsx
npm run test --workspace @stocksense/web -- src/features/reference-selects.test.tsx src/features/products/supplier-product-choice-read.test.tsx src/features/products/supplier-catalog.test.tsx src/features/products/supplier-term-recovery.test.tsx src/features/products/supplier-choice-search.test.tsx
npm test
npm run typecheck
npm run lint
npm run build
node scripts/generate-contracts.mjs --check
node --test scripts/test_generate_contracts.mjs scripts/test_inventory_read_contract.mjs scripts/test_receipt_read_contract.mjs scripts/test_web_bundle.mjs
git diff --check
```

Evidence logs: `.local/session-b-supplier-product-choice/` (`web-red.log`, `web-green2.log`, `web-related2.log`, `web-full.log`, quality/build/contract/diff logs). Session A report SHA-256 remains `44E9EDD7CEFAF327797BDB59E0673568B03D0AA04CF001F2538E59155EFA61AD`.

## Remaining acceptance

This validates the browser read boundary only. Session A still must verify actual restricted runtime role, product/supplier tenant isolation, role/branch denial, terms writes, same-key audit/outbox replay and PostgreSQL transaction behavior. P0 and Phase 3 remain open.
