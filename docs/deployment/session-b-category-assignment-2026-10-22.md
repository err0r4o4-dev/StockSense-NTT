# Session B — Category Assignment Safe Retry

วันที่ 2026-10-22 — **COMPLETED_LOCAL เฉพาะ frontend; P0 NOT RESOLVED / Phase 3 IN_PROGRESS**

## สิ่งที่แก้

การกำหนดหมวดหมู่เดิมเรียก PATCH แบบครั้งเดียวและสร้าง key ใหม่เมื่อส่งซ้ำ จึงไม่มีการคืน attempt หลัง network uncertainty หรือ component remount เพิ่ม recovery โดยใช้ `useCatalogEditRecovery` เดิมกับ resource `product-metadata` ซึ่งแยก key จาก product identity edits และส่ง `/products/{id}/metadata` ตาม API เดิม

- เก็บ `{category_id: UUID|null}` และ idempotency key เดิมแบบ immutable ใน session memory; ล็อก draft/discard ระหว่าง pending/uncertain และคืน attempt หลัง remount
- ตรวจ current successful/idle membership ที่ไม่ซ้ำ ณ จุดส่งและยืนยันผล; 401/403 ต้อง explicit access refresh ก่อน retry
- ยืนยัน persisted product response ด้วย schema เดิมและ exact org/product/category; response ไม่ตรงหรือ late success หลังสิทธิ์เปลี่ยนยังคง attempt สำหรับ reconciliation
- คง changed-category review/discard guard เดิม การ retry attempt เดิมทำได้แม้ remote category เปลี่ยนภายหลัง; guarded error reset หลัง explicit discard ไม่ล้าง uncertain attempt
- คงการปิด barcode/unit writes ขณะ metadata PATCH pending และแปล recovery controls ภาษาไทย

ไม่มี backend migration/authorization/stock calculation ใหม่ Backend metadata ยังเป็น full replacement **ไม่มี expected-value/version guard**; ห้ามอ้างว่าป้องกัน concurrent replacement/ABA ได้ Recovery ไม่ durable ข้าม hard reload/tab/crash

## ไฟล์

- เพิ่ม `apps/web/src/features/products/product-category-assignment.tsx` และ `product-category-assignment.test.tsx`
- แก้ `catalog-edit-recovery.tsx`, `product-metadata.tsx`, `common.th.json`
- เติม persisted org/timestamp/category ให้ metadata test fixture ตาม API จริงใน `product-metadata.test.tsx` โดยคง assertions เดิม
- `TODO.md`, `docs/workflows/catalog-lifecycle.md`, รายงานนี้

## ผลตรวจจริง

หลักฐาน: `.local/session-b-category-assignment/` พร้อม source manifest

| Check | ผล |
| --- | --- |
| Initial regression ก่อน implementation | 11 FAIL (`web-red.log`) |
| Additional explicit discard regression | 1 FAIL / 11 PASS ก่อน guarded error reset (`web-discard-red.log`) |
| Focused assignment/metadata/edit/detail suites | PASS 126 / 4 files (`web-focused.log`) |
| `npm test` | PASS 892 / 54 files (`web-full.log`) |
| `npm run typecheck`, `npm run lint`, `npm run build` | PASS; existing Vite chunk >500 kB warning ยังคงอยู่ |
| `node scripts/generate-contracts.mjs --check` | PASS current |
| `node --test scripts/test_generate_contracts.mjs scripts/test_inventory_read_contract.mjs scripts/test_receipt_read_contract.mjs scripts/test_web_bundle.mjs` | PASS 18; receipt checks เป็น source wiring เท่านั้น |
| Independent static review | ไม่พบ concrete defect; reviewer ไม่ได้รัน tests หรือรับรอง runtime |
| Browser/Python / Go runtime/race / signed-session acceptance | BLOCKED ตาม application-control และ designated-identity gates เดิม; ไม่รันซ้ำหรือเปลี่ยน environment เพื่อหลบ policy |

Intermediate focused failures: async read notification ต้องรอ rendered refetch และ metadata fixture เดิมไม่มี persisted fields; แก้ fixture/await โดยไม่ลด controls หรือ assertions

## ส่งต่อ Session A

ตรวจ source hashes และ replay ผ่าน signed identities/restricted isolated database: exact original key/body, one audit/outbox, null clearing, malformed/mismatched confirmation, changed authority, 401/403 quarantine, later remote category และ route remount ห้ามอาศัย frontend suite แทน authorization/transaction acceptance

ไม่แก้ `.env`, shared runtime/database หรือ Session A evidence; SHA256 `REPORT.th.md` ยังเป็น `44E9EDD7CEFAF327797BDB59E0673568B03D0AA04CF001F2538E59155EFA61AD` ระหว่าง milestone นี้ P0 evidence เดิมอยู่ `session-b-database-security-2026-10-22.md`; actual restricted API rollout/receiving/branch/race ยัง BLOCKED

งานต่อ: ตรวจ metadata category create/rename และ barcode/unit creation ว่ายังมีช่องว่าง immutable retry/current authority/confirmation ที่ทำได้อย่างอิสระ ส่วน archive/restore/status ยังต้องผ่าน downstream semantics และ Go/PostgreSQL acceptance ตาม readiness register
