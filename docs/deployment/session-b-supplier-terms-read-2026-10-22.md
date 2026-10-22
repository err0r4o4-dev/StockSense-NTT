# Session B — Supplier Terms Read Recovery

วันที่ 2026-10-22; **FRONTEND VERIFIED / LIVE ACCEPTANCE BLOCKED. P0 NOT RESOLVED; Phase 3 IN_PROGRESS.**

Saved Supplier Terms เดิมส่ง unchecked page เข้า generic DataState และเชื่อ `next_offset` โดยตรง Regression ยืนยัน malformed envelope/null row/object name ทำให้ render ล้ม และ foreign/mismatched/invalid-next pages ไม่ถูกปฏิเสธ

เพิ่ม shared feature contract สำหรับ persisted terms ใช้ร่วม response confirmation และ read boundary: UUID org/supplier/product/id, id alias product_id, money0..1e9 และ quantity1..1e12 แบบ safe integer; list ต้องมีชื่อ/SKUที่แสดงได้ ตรวจทุกแถวว่าตรง org/supplier ที่ขอ, distinct products, items ไม่เกิน20 และ required next_offset ต้อง null หรือ offset+20 ของ full20-row page ปฏิเสธ invalid page ทั้งหน้า ไม่เงียบตัดทิ้งเฉพาะแถว

UI ซ่อน cached rows ระหว่าง fetching/paused/error ใช้ generic/permission error ที่ไม่แสดง private diagnostic มี explicit retry และ refresh กลับหน้าแรก ส่ง AbortSignal และคง tenant/supplier/page query keys ปิด navigation ระหว่าง busy/error หรือ write attempt pending/uncertain; guard offset0..100000 จึงไม่ส่ง oversized next ที่ server `bounds` จะเปลี่ยนเป็น0 ไม่มีการอ้าง total หรือ snapshot pagination

Shared persisted schema ถูกย้ายจาก recovery hook ไป `supplier-terms-contract.ts` โดยคง same-key/confirmation/authority semantics เดิม Read retry ไม่ล้าง immutable write attempt; regression รวมการ recovery malformed read ระหว่าง uncertain write และยืนยัน retry key เดิม

| Check ที่รันจริง | ผล / หลักฐาน |
| --- | --- |
| Baseline malformed/foreign/paging cases | RED18 พร้อม render TypeErrors; `.local/session-b-supplier-terms-read/web-red.log` |
| Focused terms read/recovery/existing catalog | PASS46 ก่อนเพิ่ม final cross-read/write case; `web-focused.log` |
| `npm test` | **PASS838 / 51 files** รวม cross-read/write case; `web-full.log` |
| `npm run typecheck`, `npm run lint`, `npm run build` | PASS exit0; `typecheck.log`, `lint.log`, `build.log`; existing Vite chunk warning >500kB |
| `node scripts/generate-contracts.mjs --check` | PASS current; `drift.log` |
| `node --test scripts/test_generate_contracts.mjs scripts/test_inventory_read_contract.mjs scripts/test_receipt_read_contract.mjs scripts/test_web_bundle.mjs` | PASS18; `contracts.log` |
| Browser/Python/Go/signed-session acceptance | BLOCKED ตาม application-control/identity prerequisites; ไม่ retry blocked binaries หรือเปลี่ยน execution environment |

ไฟล์: `supplier-terms-contract.ts`, `supplier-terms-read.test.tsx`, `supplier-catalog.tsx`/tests, recovery hook/tests ที่ใช้ shared schema, `common.th.json`, TODO และ lifecycle register Existing test fixture เติม organization และ full20-row page เมื่อมี next_offset ให้ตรง API จริง คง workflow assertions เดิม ไม่แก้ backend/SQL/grants/RLS/stock/audit/outbox

Session A ต้องรับรอง restricted signed API read, tenant/supplier denial, role/branch authority, later page concurrency, offset limit และ browser reload/recovery บน isolated environment เมื่อ execution ได้รับอนุมัติ Source guards ที่ max offset ผ่าน static review ของ main agent; ไม่อ้างว่ากดครบ5000หน้าผ่าน browser ผล unit ไม่เทียบเท่า HTTP RLS หรือ source/runtime correspondence

ไม่แก้ Session A evidence/database/services/fixtures, `.env`, host policy ไม่มี commit/push/deploy งานถัดไป: เชื่อม supplier server search เข้ากับ paginated Supplier Catalog chooser โดยคง selected supplier/draft/recovery แม้ supplier นั้นอยู่นอกผลค้นหา
