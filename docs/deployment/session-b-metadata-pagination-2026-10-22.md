# Session B — Metadata pagination boundary

วันที่ 2026-10-22. **LOCAL FRONTEND VERIFIED; P0 NOT RESOLVED; Phase 3 IN_PROGRESS.** ไม่เปลี่ยน shared runtime/database/credentials หรือหลักฐาน Session A ไม่ commit/push/deploy

## 1. P0 findings และ root causes

P0 เดิมยังเปิด: A-001 Compose owner fallback และ role guard เฉพาะ production ทำให้ API ใช้ superuser/BYPASSRLS ได้; A-002 migration receipt items ไม่อยู่ใน explicit runtime grant list. Source fixes และ historical isolated SQL evidence อยู่ใน `docs/deployment/session-b-database-security-2026-10-22.md`. ไม่รัน SQL suite ซ้ำและไม่เปลี่ยน shared API ใน milestone นี้

## 2. งานที่แก้ใน milestone นี้

พบ metadata pager ส่ง offset เกิน 100000 ได้ แต่ `services/api/internal/application/api.go` ฟังก์ชัน `bounds()` เปลี่ยนค่าที่เกินเป็น 0 จึงมีโอกาสแสดงหน้าแรกซ้ำเสมือนเป็นหน้าถัดไป ทั้ง products/categories/barcodes/units ใช้ pager เดียวกัน

- แยก pager เดิมแบบไม่เปลี่ยนพฤติกรรมเป็น feature-owned `metadata-pager.tsx`; related เดิม 38 tests ผ่านหลังแยก
- Boundary regressions 7 cases ล้มเหลวตาม defect จริงก่อนแก้ จากนั้นเพิ่ม guard และ bounded next action ไม่ให้เกิน 100000
- เพิ่มปุ่ม First page สำหรับทุก later page รวมหน้าว่าง และข้อความเมื่อถึงขอบเขต พร้อมภาษาไทย
- ไม่ล้าง selected product หรือ remount mutation controllers. Integration test จริงของ ProductMetadata ยืนยัน barcode attempt ที่ได้รับ 503 ยังคง draft/body/key หลัง More → First page → Retry และคง unit draft ด้วย

ไฟล์ที่เปลี่ยนใน milestone นี้:

- `apps/web/src/features/products/metadata-pager.tsx` (ใหม่)
- `apps/web/src/features/products/metadata-pager.test.tsx` (ใหม่)
- `apps/web/src/features/products/product-metadata.tsx`
- `apps/web/src/features/products/product-metadata.test.tsx`
- `apps/web/src/i18n/common.th.json`
- `TODO.md`, `docs/workflows/catalog-lifecycle.md`, report นี้

ไม่แก้ API/SQL contract, authorization, idempotency wrapper, migration, ledger หรือ audit/outbox

## 3. Database runtime role และ grants

Intended runtime คือ `stocksense_runtime` แบบ non-owner/NOSUPERUSER/NOBYPASSRLS ไม่มี privileged membership/schema CREATE; migration credentials แยก process และไม่มี owner fallback. Forward migration 15 ซ่อม `goods_receipt_items` ให้ SELECT/INSERT เท่านั้น และคง FORCE RLS. **Actual shared runtime role ยัง UNVERIFIED** ไม่ได้อ้างว่า rollout แล้ว

## 4. ผลทดสอบที่รันจริง

| Check | ผล |
|---|---|
| Existing metadata หลัง extraction | **PASS 38** |
| Boundary initial RED | **7 failed / 7** |
| Pager/metadata/selection focused | **PASS 80 / 3 files** ก่อนเพิ่ม replay integration |
| Pager/metadata พร้อม replay integration | **PASS 46 / 2 files** |
| Full web | **PASS 1071 tests / 60 files** |
| Typecheck / lint / build | **PASS exit 0** ทุกคำสั่ง; build ยังมี Vite chunk >500kB warning เดิม |
| Generated contract drift | **PASS**, artifacts current |
| Contract/inventory/receipt/bundle | **PASS 18/18** |
| Diff review / `git diff --check` | **PASS exit 0**, มี Git CRLF notices เท่านั้น; main agent ตรวจ scoped code/tests |
| Go tests/startup/receiving/RBAC/race | **BLOCKED** Smart App Control ตาม gate เดิม ไม่ retry/bypass |
| Python / Python-supervised browser | **BLOCKED** Windows Application Control ตาม gate เดิม ไม่เปลี่ยน interpreter |
| Real signed-session API/PostgreSQL acceptance | **BLOCKED** approved execution, designated identities และ isolated restricted runtime ยังจำเป็น |

Commands จาก root:

```powershell
npm run test --workspace @stocksense/web -- src/features/products/metadata-pager.test.tsx src/features/products/product-metadata.test.tsx
npm test
npm run typecheck
npm run lint
npm run build
node scripts/generate-contracts.mjs --check
node --test scripts/test_generate_contracts.mjs scripts/test_inventory_read_contract.mjs scripts/test_receipt_read_contract.mjs scripts/test_web_bundle.mjs
git diff --check
```

หลักฐานของ Session B: `.local/session-b-metadata-pagination/` มี extraction/RED/focused/full/quality/contract/diff logs, `source-hashes.json`, `checks.json` และ `session-a-integrity.json`. ไม่มี final failing local check; initial RED เป็นหลักฐานก่อนแก้

## 5. Findings สำหรับ Session A

รายงาน `.local/verify/session-a/REPORT.th.md` มี SHA-256 ตรงเดิม `44E9EDD7CEFAF327797BDB59E0673568B03D0AA04CF001F2538E59155EFA61AD`. ไม่ส่งข้อความหรือเปลี่ยน environment ของ Session A

P0 ต้องรับรอง actual restricted API credential, authorized purchase/transfer receiving, no-context/cross-tenant denial, branch restrictions, original-key single audit/outbox, stock-ledger reconciliation และ rollback บน isolated database กับ approved Go execution ก่อนปิด findings. Historical fresh72/upgrade72/pinned8 SQL results ไม่ใช่ application-runtime acceptance

Frontend milestone นี้ต้องตรวจ pagers ที่ขอบเขตและ First page ด้วย signed session จริง รวม selection/draft/body/key continuity; intercepted jsdom tests ไม่แทน backend persistence/replay

## 6. Phase 3 ที่เหลือ

Archive/restore/status filtering ยังขาด authoritative state/version/contracts/downstream rules และ database/concurrency acceptance ตาม `docs/workflows/catalog-archive-readiness.md`. Pagination/search/category filtering มี implementation แล้ว ไม่สร้างซ้ำ; current signed-session/Go/PostgreSQL gates ยังเปิด

## 7. Milestone ถัดไป

เลือกงานอิสระจาก source gap จริง: supplier chooser ใน `ReferenceSelect` ยังรับ display-only string ID/name และไม่ตรวจ tenant/UUID/duplicate rows ก่อนแสดง choice. ตรวจและเสริม supplier boundary โดยรักษา search/paging/drafts/retry และไม่ broad rewrite reference consumers อื่น. P0 acceptance/rollout ยังคงมีลำดับสูงสุดเมื่อ approved execution/identities พร้อม
