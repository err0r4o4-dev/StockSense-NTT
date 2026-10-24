# Session B — Branch/location creation safe retry

วันที่ 2026-10-22. **LOCAL FRONTEND VERIFIED; P0 และ authenticated runtime acceptance ยังไม่ resolved.** ไม่เปลี่ยนฐานข้อมูล, shared runtime, credentials หรือหลักฐานของ Session A

## 1. สิ่งที่ทำ

- แทนที่ generic `ApiForm` ของ branch/location ด้วย recovery ที่ผูกกับ tenant และ resource
- เก็บ request body เดิม, actor subject เดิม และ idempotency key เดิมตลอด ambiguous response, remount และ tenant round trip
- serialise rapid submit และตรวจ current administrator/branch authority ก่อนส่งและก่อนยืนยันผล
- เก็บ attempt เมื่อ 401/403, 5xx, timeout หรือ persisted response ผิดรูป; definitive 409 conflict และ 422 validation เปิดให้แก้ draft และสร้าง key ใหม่
- ยืนยัน UUID, tenant, ชื่อ, code, branch และ kind จาก response ก่อนล้าง attempt
- permission refresh อ่าน `/me` โดยตรงและไม่เขียน transient error ลง shared `SessionGate` query; successful refresh จึงค่อย reconcile `['me']` และล้าง denial
- เพิ่ม regression ที่ครอบด้วย `SessionGate` เพื่อยืนยันว่า failed refresh ไม่ทำให้ session ถูก sign-out และ retry เดิมยังคงถูกกักไว้
- เพิ่มข้อความภาษาไทยสำหรับสถานะและการกู้คืน branch/location

## 2. ไฟล์หลัก

- `apps/web/src/features/locations/location-creation.tsx`
- `apps/web/src/features/locations/location-creation-access.ts`
- `apps/web/src/features/locations/location-creation-contract.ts`
- `apps/web/src/features/locations/location-creation-recovery.ts`
- `apps/web/src/features/locations/location-creation.test.tsx`
- `apps/web/src/features/operations.tsx`
- `apps/web/src/i18n/operations.th.json`
- `docs/workflows/branches-locations.md`
- `TODO.md`

## 3. ผลการตรวจ

| Check | ผล |
|---|---|
| Focused location creation/directory/selector suites | **PASS 77 tests / 4 files** |
| Full web suite | **PASS 1174 tests / 65 files** |
| Typecheck | **PASS** |
| ESLint | **PASS** |
| Production build | **PASS**; Vite เตือน chunk หลัก 666.79 kB เกิน 500 kB ตามเดิม |
| OpenAPI generated artifacts | **PASS current** |
| Contract/inventory/receipt/bundle checks | **PASS 18/18** |
| `git diff --check` | **PASS**; มีเพียง CRLF conversion notices |
| Go tests/startup/race | **BLOCKED** Smart App Control; ไม่ bypass |
| Authenticated browser/Python supervisor | **BLOCKED** Windows Application Control; ไม่เปลี่ยน interpreter |
| Isolated PostgreSQL/API runtime-role acceptance | **BLOCKED** Docker Engine pipe `dockerDesktopLinuxEngine` ไม่มี; ไม่แตะ shared services |

ผล focused ล่าสุดเก็บไว้ที่ `.local/session-b-location-creation/web-related-final.log`; ไฟล์ `web-red.log` และ `web-green.log` เป็นหลักฐานระหว่างพัฒนาและไม่ใช่ผลสุดท้าย

## 4. P0 findings และ root causes

Session A รายงาน A-001/A-002 เป็น HIGH: API runtime เดิมใช้ owner/superuser หรือ `BYPASSRLS` จึงข้าม FORCE RLS และ role ที่ restricted ขาด `SELECT/INSERT` บน `goods_receipt_items` การแก้ source/evidence เดิมเตรียม `stocksense_runtime` แบบ `NOSUPERUSER`, `NOBYPASSRLS`, แยก migration/runtime credentials และ migration 15 สำหรับ grants แล้ว แต่ยังไม่ได้พิสูจน์ coordinated API rollout หรือ authenticated receiving จริง

## 5. Handoff ให้ Session A

- รายงาน Session A ไม่ถูกแก้ไข; SHA-256 ยังคง `44E9EDD7CEFAF327797BDB59E0673568B03D0AA04CF001F2538E59155EFA61AD`
- ต้องตรวจ API process จริงด้วย restricted role และ isolated identities: no-context zero rows, own-tenant positive read, cross-tenant/branch denial, receiving/history, same-key replay, audit/outbox, ledger consistency และ rollback
- ห้ามใช้ frontend/jsdom หรือ SQL-only evidence แทน Go/API acceptance และห้ามชี้ไป Session A database/runtime

## 6. งาน Phase 3 ที่เหลือ

Catalog directory pagination, archive/restore lifecycle, supplier search และ category/status filtering ยังต้องตรวจ signed-session/API/PostgreSQL acceptance รวมถึง backend contracts/downstream rules ตาม roadmap; P0 runtime gate ยังเปิดอยู่

## 7. Milestone ถัดไป

เมื่อมี approved isolated execution ให้ปิด P0 runtime-role/receiving acceptance ก่อน จากนั้นทำ Catalog Directory Pagination ต่อโดยคง RBAC, tenant isolation, FORCE RLS, idempotency, audit/outbox และ transaction guarantees
