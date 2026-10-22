# Session B — Catalog metadata read recovery

วันที่ 2026-10-22; **COMPLETED_LOCAL สำหรับ malformed collection handling; Phase 3 IN_PROGRESS; P0 NOT RESOLVED.**

## สาเหตุและขอบเขตแก้ไข

ระหว่างทดสอบ directory พบ Product Metadata ทำให้ Catalog ทั้งหน้าล้มเมื่อ HTTP 200 ส่ง `{items: null}` หรือขาด `items`: query เดิมเชื่อ TypeScript generic แล้วเรียก `.items.slice()`/`.length` ใน render โดยไม่ได้ตรวจ JSON จริง ทดสอบ RED ทั้ง products/categories/barcodes/units ยืนยัน rendering crash ก่อนแก้

`product-metadata.tsx` ตรวจ collection envelope และชนิดข้อมูลที่ UI อ่านก่อนให้ query สำเร็จ จำกัดจำนวนรายการตาม requested page 21 หรือ organization limit 500 รายการ เมื่อผิดรูปแบบจะเข้าสู่ error/retry เดิม ไม่ส่ง raw diagnostics ไปหน้าจอ และลองใหม่ได้เมื่อ API กลับมาถูกต้อง ตรวจ scalar fields ของรายการที่ใช้แสดงผล รวม integer conversion bound เดิม; นี่ไม่ใช่ full business/tenant-contract validator ของ metadata ทุก endpoint และไม่แทน server authorization

ไม่เปลี่ยน write payloads, idempotency, conflict recovery, RLS/grants, database transaction หรือ business lifecycle ไม่เพิ่ม supplier search/archive/restore โดยอาศัย browser flags

## หลักฐาน

- RED: 4 malformed-list cases ทำให้ test boundary แสดง `Metadata rendering crashed`; `.local/session-b-directory/metadata-red.log`
- เพิ่ม 10 cases ครอบคลุม null/missing/non-array envelope, null/object-valued rows, fractional conversion, oversized collection และ explicit retry พร้อม full Catalog integration กรณี missing items
- `npm test`: **PASS 775 tests / 49 files**, `.local/session-b-directory/web-tests-final.log`
- `npm run build`, `npm run lint`: **PASS exit 0**; build มี Vite chunk warning >500 kB ตาม log
- Chromium create/edit/directory: **PASS 8** ที่ 1280/390px รวม reload Catalog ด้วย malformed products แล้ว retry สำเร็จ หลักฐาน `.local/session-b-directory/browser-final.log` และ screenshots; API ถูก intercept ทุกกรณี
- รันผ่าน repository supervisor ซ้ำด้วยคำสั่ง `web-ui` ที่บันทึกไว้ด้านล่าง: **PASS 8**, build/cleanup สำเร็จ; `.local/verify/20261022T131511-118e9dd1/evidence.json` ยืนยัน scope `presentation_only_no_backend_acceptance`
- `node --test scripts/test_generate_contracts.mjs scripts/test_inventory_read_contract.mjs scripts/test_receipt_read_contract.mjs scripts/test_web_bundle.mjs`: **PASS 16** กับ final web source
- Go/PostgreSQL/provider/branch/race และ shared restricted runtime: **BLOCKED** ตาม P0 handoff เดิม ไม่ลองรัน executable ที่ถูกบล็อก

## ทำซ้ำและงานคงเหลือ

ใช้ `npm run test --workspace @stocksense/web -- src/features/products/product-metadata.test.tsx src/features/products/catalog-directory.test.tsx` และคำสั่ง `verify_local.py web-ui` สำหรับ Catalog ใน `docs/deployment/local.md` runner allowlist เพิ่มเฉพาะ presentation specs ที่ตรวจแล้ว และลบ inherited runtime/owner database URLs ไม่เริ่ม PostgreSQL/Go/worker

ไฟล์แก้เพิ่มเติม: `product-metadata.tsx`, `product-metadata.test.tsx`, directory integration/browser tests, runner allowlist/test, local workflow documentation และ TODO ไม่แก้ Session A evidence/database/runtime หรือ `.env`

งาน Phase 3 ที่เหลือยังเป็น supplier server search, category/status filtering และ archive/restore พร้อม downstream rules, atomic audit/outbox และ real PostgreSQL acceptance; P0 ต้องรับรอง restricted role บน API runtime จริง พร้อม receiving/tenant/branch/idempotency/rollback ใน execution environment ที่ได้รับอนุมัติ
