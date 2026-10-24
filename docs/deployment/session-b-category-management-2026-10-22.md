# Session B — Category Create / Rename Recovery

วันที่ 2026-10-22 — **COMPLETED_LOCAL เฉพาะ frontend; P0 NOT RESOLVED / Phase 3 IN_PROGRESS**

## Scope และสิ่งที่แก้

ตรวจ `catalog_metadata.go`, migration8 และ authoritative OpenAPI ก่อนแก้ API เดิมมี POST category และ PATCH rename โดย server เป็นผู้ตรวจ catalog role/tenant และทำ idempotency/audit/outbox transaction Frontend เดิมส่งซ้ำด้วย key ใหม่และยืนยัน success โดยไม่ตรวจ persisted category

- เพิ่ม org-scoped category controller ที่เก็บ operation, original rename UUID/name, raw draft, normalized `{name}` body และ original key ใน session memory; remount/tenant round-trip คืน attempt เดิมได้
- Serialize category create/rename ต่อ org; ปิด draft และการเลือก rename ใหม่ระหว่าง pending/uncertain การ retry ใช้ endpoint/UUID/body/key เดิมแม้ saved category name/page เปลี่ยน
- ตรวจ persisted UUID/org/name/created_at/updated_at และ exact rename UUID; ไม่ reset หรือยืนยัน malformed/foreign/mismatched success
- ตรวจ current successful/idle/unambiguous administrator/purchasing authority ตอนส่งและ confirmation; late unmount/authority change เก็บ attempt สำหรับ reconciliation, 401/403 ต้อง explicit authorized access refresh
- First definitive 409/conflict หรือ 422/validation_error อนุญาตแก้ draft ด้วย key ใหม่; error หลัง uncertainty ไม่ล้าง original attempt
- ย้ายเฉพาะ category forms/controller จาก `product-metadata.tsx`; list/paging, category assignment, barcode/unit recovery เดิมยังอยู่ แปล recovery controls ภาษาไทย

Backend rename ยังคง full replacement **ไม่มี expected/version guard**; งานนี้ไม่รับรอง concurrent replacement/ABA ไม่เพิ่ม archive/delete หรือแก้ saved product/stock/history Recovery ไม่ durable ข้าม hard reload/tab/crash

## ไฟล์

- เพิ่ม `apps/web/src/features/products/product-category-management.tsx`, `product-category-management.test.tsx`
- แก้ `product-metadata.tsx` เพื่อใช้ controller/forms ใหม่และ pending/uncertainty locks
- `catalog-edit-recovery.tsx` เพิ่ม access-resource union ของ categories เท่านั้น ไม่มีการเปลี่ยน edit/retry core
- `product-metadata.test.tsx` เติม complete persisted category POST/PATCH/pending fixtures ตาม API; คง assertions เดิม
- `common.th.json`, `TODO.md`, `docs/workflows/catalog-lifecycle.md`, รายงานนี้

## ผลตรวจจริง

หลักฐาน `.local/session-b-category-management/` พร้อม `source-hashes.json`

| Check | ผล |
| --- | --- |
| Initial regressions ก่อน implementation | 33 FAIL (`web-red.log`) |
| Focused management/metadata/assignment/creation suites | PASS 117 / 4 files (`web-focused-rerun.log`) |
| `npm test` | PASS 974 / 56 files (`web-full.log`) |
| `npm run typecheck`, `npm run lint`, `npm run build` | PASS; existing Vite >500 kB chunk warning ยังคงอยู่ |
| `node scripts/generate-contracts.mjs --check` | PASS current |
| `node --test scripts/test_generate_contracts.mjs scripts/test_inventory_read_contract.mjs scripts/test_receipt_read_contract.mjs scripts/test_web_bundle.mjs` | PASS 18; receipt checks เป็น source wiring เท่านั้น |
| Independent read-only static review | ไม่พบ concrete defect; ไม่ได้รัน tests หรือรับรอง runtime |
| `git diff --check` | PASS exit 0; preserve inherited/concurrent working tree |
| Go runtime/race, Python/browser, signed-session acceptance | BLOCKED ตาม application-control/approved execution/identity gates เดิม; ไม่ retry หรือเปลี่ยน interpreter/environment หลบ policy |

Intermediate focused run: new management33 PASS แต่ existing metadata2 FAIL เพราะ category fixtures เดิมคืน list envelope/partial invalid UUID เป็น mutation response เติม UUID/org/name/both timestamps ตาม API จริง โดยไม่ลด response validation หรือ assertions

## Session A handoff / งานต่อ

ตรวจ source hashes ก่อนรับรองบน approved execution, signed identities และ restricted isolated DB: create/rename original-key replay/one resource-audit-outbox, current role/tenant/branch denial, late success/unmount, uncertain conflict และ later remote rename UI tests ไม่รับรอง transaction/race semantics

P0 source/isolated SQL evidence อยู่ `session-b-database-security-2026-10-22.md`; actual restricted API role/receiving/branch/race acceptance ยัง BLOCKED ไม่ปิด P0 ไม่แก้ shared database/runtime, Session A fixtures/evidence หรือ `.env` `REPORT.th.md` SHA256 ยังคง `44E9EDD7CEFAF327797BDB59E0673568B03D0AA04CF001F2538E59155EFA61AD`

งานถัดไป: ตรวจ metadata category collection/cache read boundaries ที่ยังตรวจเพียง display fields และอาจแสดง stale/error snapshots; ทำเฉพาะช่องว่างที่ reproduce ได้ โดยคง attempt/draft และ server authorization ส่วน archive/restore/status ยังต้องผ่าน downstream semantics และ approved Go/PostgreSQL acceptance ตาม readiness register
