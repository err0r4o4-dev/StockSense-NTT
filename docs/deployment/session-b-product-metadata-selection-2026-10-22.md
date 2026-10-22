# Session B — Product metadata selection recovery

วันที่ 2026-10-22. **LOCAL FRONTEND VERIFIED; P0 NOT RESOLVED; Phase 3 IN_PROGRESS.** ไม่เปลี่ยน database/runtime/credentials หรือหลักฐาน Session A ไม่ commit/push/deploy

## งานที่ทำ

Product chooser เดิมตรวจเพียง display fields และ parent selected detail ใช้ shared cache ที่ยังไม่ตรวจ tenant/requested UUID ครบ จึงแสดงข้อมูลผิด scope หรือเปิด nested editor ระหว่างอ่านไม่ได้ได้ Search change ยังล้าง selection และ draft

- เพิ่ม `product-metadata-selection.ts`: ตรวจ HTTP/raw shared cache ด้วย persisted product schema, tenant, requested UUID, distinct IDs และ 21-row lookahead; selection event อ่าน validated cache ปัจจุบันและเลือกได้เฉพาะ 20 rows ที่แสดง
- Pending/fetching/paused/error และ sticky 401/403 ซ่อน chooser/detail/identity/category/barcode/unit fields; explicit retry ต้องสำเร็จสดและมี current valid idle cache จึงปลด denial ได้ Search/page/remount ไม่ล้าง denial
- รักษา selected snapshot เพื่อให้ nested form controllers/drafts/immutable body/key ยัง mounted; ทั้ง send และ late confirmation ตรวจ live list/detail readiness พร้อม authority เดิม
- ProductMaintenance ใช้ parent-owned detail fetching เมื่อ embedded และรักษาพฤติกรรม standalone เดิม; off-page selected label ใช้ validated current detail เท่านั้น
- เปลี่ยน/ล้าง search คง selected product และ nested draft; เพิ่มข้อความสถานะภาษาไทย และเติม persisted fields ใน fixtures โดยรักษา assertions

ไม่มี API/SQL/stock/ledger/audit/outbox contract changes

## ไฟล์ milestone

- `apps/web/src/features/products/product-metadata-selection.ts` (ใหม่)
- `apps/web/src/features/products/product-metadata-selection.test.tsx` (ใหม่)
- `apps/web/src/features/products/product-metadata.tsx`
- `apps/web/src/features/products/product-maintenance.tsx`
- `apps/web/src/features/products/product-metadata.test.tsx`
- `apps/web/src/i18n/common.th.json`
- `TODO.md`, `docs/workflows/catalog-lifecycle.md`, report นี้

## ผลตรวจที่รันจริง

| Check | ผล |
|---|---|
| Initial RED | 24 failed / 2 passed จาก 26 cases ตาม defect จริง |
| Search-retention RED | 2 failed / 33 passed ก่อนแก้ |
| Selection focused หลังแก้ | **PASS 35/35** |
| Full `npm test` | **PASS 1063 tests / 59 files** |
| `npm run typecheck` | **PASS exit 0** |
| `npm run lint` | **PASS exit 0**, max-warnings=0 |
| `npm run build` | **PASS exit 0**, existing Vite chunk >500kB warning |
| `node scripts/generate-contracts.mjs --check` | **PASS**, artifacts current |
| `node --test scripts/test_generate_contracts.mjs scripts/test_inventory_read_contract.mjs scripts/test_receipt_read_contract.mjs scripts/test_web_bundle.mjs` | **PASS 18/18** |
| `git diff --check` | **PASS exit 0**, Git CRLF notices only |
| Independent read-only static review | ไม่พบ concrete defect; reviewer ไม่ได้รันทดสอบ |

Focused command: `npm run test --workspace @stocksense/web -- src/features/products/product-metadata-selection.test.tsx`

Logs และ source hashes: `.local/session-b-product-metadata-selection/` โดย full run อยู่ `web-full-first.log`; quality logs คือ `typecheck.log`, `lint.log`, `build.log`, `contract-drift.log`, `contracts.log`

## P0 และ Session A

P0 source fixes/historical isolated SQL evidence ดู `docs/deployment/session-b-database-security-2026-10-22.md`: owner fallback และ development-only role guard เป็นสาเหตุ A-001; receipt table ขาด explicit grants เป็น A-002. Intended role คือ `stocksense_runtime`, credentials แยกจาก migration, guard ทุก environment, migration 15 ให้ receipt-item SELECT/INSERT เท่านั้น และคง FORCE RLS

**ไม่ได้รัน SQL suite ซ้ำใน milestone นี้**; actual shared API role ยัง UNVERIFIED. Historical fresh72/upgrade72/pinned8 SQL results ไม่ใช่ receiving/branch API acceptance

**BLOCKED:** Go tests/startup/receiving/RBAC/race จาก Smart App Control; repository Python/Python-supervised browser จาก Windows Application Control; signed identities และ coordinated restricted isolated runtime ยังจำเป็น ไม่มีการ retry/bypass/เปลี่ยน interpreter

Session A ต้องตรวจ source hashes และ independently รับรอง restricted actual API credential, no-context/cross-tenant denial, branch restrictions, authorized receiving, ledger/rollback และ original-key single audit/outbox บน database/identities แยก ก่อนปิด P0. Report ของ Session A SHA-256 ยังเป็น `44E9EDD7CEFAF327797BDB59E0673568B03D0AA04CF001F2538E59155EFA61AD`

## งานที่เหลือและงานถัดไป

Phase 3 ยังขาด archive/restore/status model และ downstream eligibility/contracts/acceptance ตาม `docs/workflows/catalog-archive-readiness.md`; pagination/search/category filtering ที่มีอยู่ไม่ต้องสร้างใหม่ แต่ signed-session/Go/PostgreSQL gates ยังเปิด

งานอิสระถัดไปที่ต้องตรวจยืนยัน: metadata pager มี upper-offset guard ตรง server clamp หรือไม่ หากพบ gap ให้เพิ่ม bounded navigation โดยรักษา selection/drafts/retry และไม่เปลี่ยน server contract
