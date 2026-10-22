# Session B — Catalog Submit Event Eligibility

วันที่ 2026-10-22; **COMPLETED_LOCAL เฉพาะ frontend**. P0 และ Phase 3 ยังเปิดอยู่.

## Defect และผลแก้ไข

ตาม gap ที่พบใน supplier terms ตรวจอีกห้า forms แล้วพบว่าตรวจ eligibility หลัง React Hook Form async validation เท่านั้น. หาก submit event เกิดตอน detail เป็น archived แต่ restore เข้ามาก่อน validation continuation ทั้ง category/barcode/unit/product-detail/supplier-detail จะส่ง HTTP ใหม่ได้.

เพิ่ม synchronous eligibility guard ก่อนเริ่ม validation ในทั้งห้า forms; ยังตรวจ current read/role/active หลัง validation และที่ queued HTTP ตามเดิม. Submit ที่ ineligible ไม่สร้าง attempt/key หรือส่ง HTTP ภายหลังโดยอัตโนมัติ. Draft ยังอยู่และผู้ใช้ submit ใหม่หลัง restore ได้. Original uncertain retry ใช้ปุ่ม/attempt/body/key เดิมและไม่ถูกบังคับ active-only.

## Modified files

- `apps/web/src/features/products/product-category-assignment.tsx`
- `apps/web/src/features/products/product-metadata-creation.tsx`
- `apps/web/src/features/products/product-maintenance.tsx`
- `apps/web/src/features/products/supplier-details.tsx`
- `apps/web/src/features/products/catalog-archived-metadata-recovery.test.tsx` — เพิ่ม 3 event-boundary cases.
- `apps/web/src/features/products/catalog-archived-edit-recovery.test.tsx` — เพิ่ม 2 cases; existing disabled-state assertion รอ observer render โดยยังตรวจ no HTTP/no attempt ก่อน.
- `TODO.md`, lifecycle/readiness docs และรายงานนี้.

## Actual checks

| Check | ผล |
| --- | --- |
| New event cases ก่อนแก้ | **5 FAIL / 25 PASS** ในสอง archive suites; ทุก failure คือ unwanted HTTP |
| First related run หลังแก้ | **2 FAIL / 130 PASS**; disabled-state assertion เดิมอ่านก่อน async query observer render เพราะ synchronous guard ไม่เรียก form validation อีกต่อไป. เพิ่มการรอ archived notice แล้วคง assertions เดิม |
| Final related 7 files | **132 PASS** |
| `npm test` | **1,234 PASS / 69 files** |
| `npm run typecheck`, `npm run lint`, `npm run build` | **PASS**; build ยังมี existing >500kB chunk warning |
| Contract/bundle group | **18 PASS** |
| `node scripts/generate-contracts.mjs --check` | **PASS** |
| `git diff --check`, scoped source/diff review | **PASS** |
| Actual Go/API/PostgreSQL/race/signed-session acceptance | **BLOCKED / ไม่ได้รันใน checkpoint นี้** |

Commands จาก root:

```powershell
npm run test --workspace @stocksense/web -- --run src/features/products/catalog-archived-metadata-recovery.test.tsx src/features/products/catalog-archived-edit-recovery.test.tsx src/features/products/catalog-detail-read.test.tsx src/features/products/product-metadata-creation.test.tsx src/features/products/product-category-assignment.test.tsx src/features/products/product-maintenance.test.tsx src/features/products/supplier-details.test.tsx
npm test
npm run typecheck
npm run lint
npm run build
node --test scripts/test_generate_contracts.mjs scripts/test_inventory_read_contract.mjs scripts/test_receipt_read_contract.mjs scripts/test_web_bundle.mjs
node scripts/generate-contracts.mjs --check
git diff --check
```

Logs/source hashes: `.local/verify/session-b-catalog-submit-event/`. Baseline RED: `.local/verify/session-b-catalog-submit-event-red.log`. `related.log` คือรอบที่ยังมี 2 timing failures; final เป็น `related-final.log`. Source hashes เป็น snapshot ของ checkpoint นี้ โดยไม่เขียนทับ prior evidence.

## P0 / Session A

ไม่มี backend/database/credentials/RLS changes ใน checkpoint นี้. Historical P0 source/SQL fixes และ role/grants อยู่ `session-b-database-security-2026-10-22.md`: intended non-owner `stocksense_runtime` NOSUPERUSER/NOBYPASSRLS, startup checks ทุก environment, separate migration credentials และ forward migration 15 ให้ SELECT/INSERT บน receipt lines; FORCE RLS คงเดิม. **Current actual API runtime และ receiving/tenant/branch/ledger/rollback ยัง UNVERIFIED/P0 OPEN**.

Isolated database URLs ยังไม่มี; ตาม prior probe Docker client มีแต่ Engine pipe ไม่พร้อม. Full Go purchasing test binary ถูก Application Control บล็อก และ race มี compiler/cgo gate; ไม่ retry/bypass. Session A report hash คงเป็น `44E9EDD7CEFAF327797BDB59E0673568B03D0AA04CF001F2538E59155EFA61AD`. ไม่แก้ Session A database/runtime/evidence, secrets, Git history หรือ deploy.

Session A ต้อง verify actual restricted-runtime role/grants และ receiving/denial/ledger/rollback ก่อนปิด P0. สำหรับ lifecycle ให้ตรวจ server-side active denial, original committed same-key replay หลัง archive, uncommitted-key rejection, single audit/outbox และ unchanged stock/history. Local UI tests ไม่แทน acceptance เหล่านั้น.

## Next milestone

อ่าน specification กับ actual purchase/transfer submit/approval/release/dispatch paths เพื่อกำหนดและตรวจ existing-document behavior หลัง archive ตาม acceptance matrix โดยรักษา receiving และ reservation release. ทำเฉพาะงานอิสระที่ตรวจพบ gap จริง; P0 runtime gates และ Phase 3 ยังไม่เสร็จ.
