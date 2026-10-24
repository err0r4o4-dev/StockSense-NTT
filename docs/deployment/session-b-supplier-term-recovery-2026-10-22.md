# Session B — Supplier Terms Safe Retry

วันที่ 2026-10-22; **FRONTEND VERIFIED / FULL API ACCEPTANCE BLOCKED. P0 NOT RESOLVED; Phase 3 IN_PROGRESS.**

## พฤติกรรมและขอบเขต

Supplier Terms editor เดิมสร้าง key ใหม่ใน `apiRequest` ทุก submit, อนุญาตเปลี่ยน draft หลัง network/server uncertainty และถือ 200 response ใด ๆ ว่าสำเร็จ จึงเสี่ยงส่ง replacement ใหม่แทน reconcile attempt ที่อาจ commit แล้ว Backend `saveSupplierTerms` และ route transaction มี scoped idempotency/audit/outbox อยู่แล้ว รอบนี้ใช้ contract เดิม ไม่เพิ่ม backend version/expected-value semantics

เพิ่ม feature-owned recovery hook: เก็บ exact raw input, integer body, product/term snapshot และ key ต่อ organization+supplier ใน QueryClient session memory; freeze input/edit/discard/paging ขณะ pending หรือ uncertain; ใช้ local in-flight guard และ mutation cache กัน submit ซ้อนข้าม remount; retry body/key เดิม ไม่มี automatic mutation retry

ตรวจ current successful/idle membership snapshot ที่ write boundary ต้องไม่ซ้ำ/ผิดรูปแบบและเป็น organization_admin หรือ purchasing_manager; 401/403 กัก attempt จน explicit fresh access read สำเร็จ ตรวจ returned UUID alias/product/supplier/organization และ exact integer values ก่อนยืนยัน ถ้า response ผิดรูปแบบ/ไม่ตรงถือว่ายังไม่ยืนยัน Late success หลัง unmount/role change ไม่ล้าง attempt แต่ให้ same-key reconciliation เมื่อมีสิทธิ์อีกครั้ง

First definitive 409/conflict หรือ 422/validation_error ก่อน uncertainty อนุญาตแก้ draft และใช้ key ใหม่; error เหล่านี้หลัง uncertainty ไม่อนุญาต replacement/discard โดยปริยาย ยืนยันสำเร็จแล้วล้าง draft เป็นค่าว่างและ refresh existing tenant terms/recommendations queries

Recovery อยู่เฉพาะ session memory ไม่ durable หลัง reload/tab closure และไม่ serialize คนละ browser/tab Saved purchase snapshots, full replacement upsert, current server branch/tenant checks และ idempotency hash เดิมคงอยู่ ไม่มีการแก้ business/database mutations หรือ grants

## ผลตรวจที่รันจริง

| Check | ผล / หลักฐาน |
| --- | --- |
| Initial recovery/response regressions | RED8; `.local/session-b-supplier-term-recovery/web-red.log` |
| Remount confirmation reset regression | RED1: form.reset คืน recovered draft เดิม; แก้เป็น explicit blanks แล้วผ่าน; `remount-red.log` |
| Focused terms/recovery suites | PASS27 ก่อนเพิ่ม final late-authority case; `focused-final.log` |
| `npm test` | **PASS819 / 50 files** รวม final late-authority case; `web-full.log` |
| `npm run typecheck`, `npm run lint`, `npm run build` | PASS exit0; `typecheck-final.log`, `lint.log`, `build.log`; existing Vite chunk warning >500 kB |
| `node scripts/generate-contracts.mjs --check` | PASS current; `drift.log` |
| `node --test scripts/test_generate_contracts.mjs scripts/test_inventory_read_contract.mjs scripts/test_receipt_read_contract.mjs scripts/test_web_bundle.mjs` | PASS18; `contracts.log` |
| Independent read-only review | No concrete findings; static only ไม่มี extra execution/backend acceptance |
| Go/PostgreSQL/race/startup/signed session integration | BLOCKED ตาม host policy/identity prerequisites; ไม่ใช้ unit mocks แทน replay/audit/outbox integration |
| Python/browser supervisor and real browser terms recovery | BLOCKED เพราะ repository Python interpreter ถูก Windows Application Control ปฏิเสธก่อนหน้า ไม่ retry/switch interpreter/environment เพื่อหลบ policy |

Unit tests ตรวจ immutable original body/key, exact leading-zero raw input, lock navigation, retry/remount, subsequent422 retention, malformed/foreign/mismatched200, duplicate membership denial, explicit403 access recovery, pending-overlap/late success และ role change ก่อน response ค่า mock success เดิมใน `supplier-catalog.test.tsx` ถูกปรับให้ echo actual submitted values/organization ตาม backend contract แทนค่าคงที่ที่ไม่ตรง payload ไม่ลบ assertions เดิม

## ไฟล์และ Session A handoff

- `apps/web/src/features/products/supplier-term-recovery.ts` และ tests ใหม่
- `supplier-catalog.tsx`, existing `supplier-catalog.test.tsx`, `common.th.json`
- TODO, lifecycle register และรายงานนี้; source hashes ใน evidence directory เดียวกัน

Session A ต้องใช้ designated signed identities และ isolated restricted runtime เพื่อรับรอง original same-key replay หลัง lost response, audit/outbox เพียงครั้งเดียว, role/branch/tenant changes, later remote term replacement, saved purchase snapshots และ no stock side effects ต้องยืนยัน replay คืน original operation ไม่เขียนทับ later replacement และ current query แสดงค่าปัจจุบันแยกจาก replay เมื่อ approved execution พร้อม

ไม่แก้ Session A database/evidence/services/fixtures, `.env`, host policy ไม่มี commit/push/deploy P0 A-001 runtime role rollout และ A-002 receiving/branch/race ยังเปิดตาม database-security report

งานถัดไป: Supplier terms read boundary ยังไม่ได้ validate page/tenant/pair/next_offset ก่อน render; เติม malformed-read recovery และ bounded pagination โดยรักษา attempt store ที่เพิ่มแล้ว
