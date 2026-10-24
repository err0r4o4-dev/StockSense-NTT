# Session B — Archived Catalog Edit Reconciliation

วันที่ 2026-10-22; milestone นี้เป็น **COMPLETED_LOCAL เฉพาะ frontend recovery**. P0 และ Phase 3 ยังไม่ผ่าน runtime acceptance.

## งานที่เสร็จและ root causes

ตรวจ source แล้ว API ตรวจ original idempotent replay ก่อน mutation operation และ active guard อยู่แล้ว แต่ Product/Supplier detail UI ใช้เงื่อนไข active เดียวกันทั้ง edit ใหม่กับ retry ทำให้ผล edit ที่ไม่ชัดเจน reconcile ไม่ได้หลัง record ถูก archive.

พบเพิ่มว่า active check อ่าน rendered snapshot แทน live cache และ generic edit confirmation เขียน response เก่าทับ current detail ได้ก่อน refetch. Regression เริ่มต้น **6 FAIL / 0 PASS** ยืนยันทั้งสอง resource; queued-mutation guard เพิ่มอีก **2 FAIL / 6 PASS** ก่อนแก้. เมื่อรวม remount coverage แล้ว final focused suite **10 PASS**.

- Edit ใหม่ต้องผ่าน current permission, validated readable detail และ active state ทั้งตอนเริ่ม submit และก่อน queued mutation ส่ง HTTP.
- Original uncertain retry ใช้ body/expected fields/key เดิมและยังต้องผ่าน current permission/read readiness; archive ที่เกิดภายหลังไม่บล็อก reconciliation. Server ยังคงเป็นผู้ตัดสินว่า key เดิม replay ได้หรือ operation ต้องถูกปฏิเสธ.
- Response ของ edit เดิมไม่แทนที่ detail cache ที่มี lifecycle version ใหม่กว่า; confirmation ของ operation เดิมยังเสร็จได้และ invalidate เพื่ออ่านสถานะล่าสุด.
- Draft ที่ยังไม่ส่งถูกล็อกช่องแก้หลัง archive แต่ยังกด discard ได้; pending/uncertain attempt ยังห้าม discard. Recovery ยังคงอยู่ใน application-session memory และรองรับ route remount.

## ไฟล์ที่แก้

1. `apps/web/src/features/products/catalog-detail-contract.ts` — live active-only detail readiness.
2. `apps/web/src/features/products/catalog-edit-recovery.tsx` — แยก canStart จาก reconciliation และรักษา newer lifecycle cache.
3. `apps/web/src/features/products/product-maintenance.tsx` — ใช้ start/retry gates และคง discard ของ unsent draft.
4. `apps/web/src/features/products/supplier-details.tsx` — ขอบเขตเดียวกันสำหรับ supplier.
5. `apps/web/src/features/products/catalog-archived-edit-recovery.test.tsx` — 10 regressions สำหรับสอง resource.
6. `TODO.md`, `docs/workflows/catalog-lifecycle.md`, `docs/workflows/catalog-archive-readiness.md` และรายงานนี้ — ขอบเขตหลักฐานและงานคงเหลือ.

ไฟล์เหล่านี้มีงานเดิมจาก milestones ก่อนอยู่ใน working tree; รายการนี้ระบุเฉพาะความรับผิดชอบของ checkpoint นี้ ไม่ถือว่าทุก diff จาก HEAD เป็นงานใหม่.

## ผลทดสอบจริง

| Check | ผล |
| --- | --- |
| New archive/edit regressions | **10 PASS** รวม original retry หลัง archive ทั้งหน้าเดิมและ remount, batched cache/submit, queued send และ late confirmation ที่ไม่ลด lifecycle version |
| Related detail/maintenance/category suite ก่อนเพิ่ม remount cases | **76 PASS / 5 files** |
| `npm test` รอบสุดท้าย | **1,197 PASS / 67 files**, ไม่มี test failures |
| `npm run typecheck`, `npm run lint`, `npm run build` | **PASS**; build ยังเตือน existing chunk >500kB |
| Contract/bundle regression group | **18 PASS** |
| `node scripts/generate-contracts.mjs --check` | **PASS** |
| `git diff --check` | **PASS** หลัง review |
| Go/PostgreSQL/race, signed-session receiving/tenant/branch/ledger/rollback | **BLOCKED / ไม่ได้รันใน checkpoint frontend นี้**; ดู P0 checkpoint และ previous lifecycle evidence |

คำสั่งที่รันจาก root:

```powershell
npm run test --workspace @stocksense/web -- --run src/features/products/catalog-archived-edit-recovery.test.tsx
npm run test --workspace @stocksense/web -- --run src/features/products/catalog-archived-edit-recovery.test.tsx src/features/products/catalog-detail-read.test.tsx src/features/products/product-maintenance.test.tsx src/features/products/supplier-details.test.tsx src/features/products/product-category-assignment.test.tsx
npm test
npm run typecheck
npm run lint
npm run build
node --test scripts/test_generate_contracts.mjs scripts/test_inventory_read_contract.mjs scripts/test_receipt_read_contract.mjs scripts/test_web_bundle.mjs
node scripts/generate-contracts.mjs --check
git diff --check
```

Final web/lint/build logs และ source hashes อยู่ใน `.local/verify/session-b-archived-edit/`. Typecheck/contracts/focused results อยู่ใน tool execution; ไม่อ้างว่า directory นี้มี raw logs ของทุกคำสั่ง. Queued-archive RED log อยู่ใน `.local/verify/session-b-catalog-lifecycle-final/queued-archive-red.log`; ไม่แทนหลักฐาน PASS ของ milestone ก่อน.

## P0 / runtime role / Session A

Source guard ทุก environment, credential separation และ migration 15 ยังคงเดิม. Runtime ที่ตั้งใจใช้คือ restricted non-owner `stocksense_runtime` แบบ NOSUPERUSER/NOBYPASSRLS; receipt-item grants เป็น SELECT/INSERT และ FORCE RLS ยังจำเป็น. **Actual shared runtime role ยัง UNVERIFIED**; frontend tests ไม่ปิด A-001/A-002.

Existing blockers: Docker Engine pipe ไม่พร้อม, isolated test/runtime URLs และ designated identities ไม่ตั้งค่า; full uncached Go suite เคยถูก Application Control บล็อกบน purchasing executable และ race ยังมี cgo/compiler gate. ไม่ retry blocked binaries หรือเปลี่ยน host policy. Session A database/runtime/evidence ไม่ถูกแก้ และ report hash คงเป็น `44E9EDD7CEFAF327797BDB59E0673568B03D0AA04CF001F2538E59155EFA61AD`.

Session A ควรตรวจ original edit → response uncertainty → later archive → same-key retry ผ่าน actual restricted API: ได้ original saved result, ไม่เกิด edit/audit/outbox ซ้ำ, current detail ยังคง archived/version ล่าสุด และ role/tenant/branch-scope change ถูกปฏิเสธตามเดิม. ตรวจกรณี key เดิมยังไม่มี committed result แล้วเจอ archived guard ด้วย; client ต้องไม่ discard/เปลี่ยน key เพื่อเลี่ยงผลที่ยังไม่ยืนยัน.

## งานคงเหลือและ milestone ถัดไป

P0 restricted-runtime receiving/tenant/branch/ledger/rollback acceptance ยังสำคัญสูงสุดเมื่อ environment พร้อม. Phase 3 ยัง IN_PROGRESS และต้องยืนยัน lifecycle/concurrency/migration 16 จริง. งานอิสระถัดไปคือ archive-aware category/barcode/unit และ supplier-term controls ตาม gap ที่พบจริง โดยรักษา historical reads และ original same-key attempts; downstream existing-draft submit/approve/release/dispatch policy ยังเป็นงานเปิดใน acceptance matrix.
