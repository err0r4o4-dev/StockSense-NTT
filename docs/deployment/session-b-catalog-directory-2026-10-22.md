# Session B — Catalog Directory Pagination

วันที่ 2026-10-22; source baseline `310fbbd`. **COMPLETED_LOCAL สำหรับ directory UI เท่านั้น; Phase 3 IN_PROGRESS; P0 NOT RESOLVED.**

เพิ่มการแบ่งหน้ารายการสินค้าและซัพพลายเออร์แยกกัน หน้าแสดง 20 แถว ขอ API 21 แถวเพื่อยืนยันว่ามีหน้าถัดไป ใช้ API limit/offset เดิมซึ่งตอบ `{items}` โดยไม่สมมติ total/next_offset มี previous/next, refresh กลับหน้าแรก และ retry รวมภาษาไทย/อังกฤษและตารางเลื่อนด้วยคีย์บอร์ดบนมือถือ

ตรวจทั้งหน้ารวมแถว lookahead: UUID ไม่ซ้ำและเป็น tenant ที่เลือก, ค่า integer และขอบเขตข้อมูลถูกต้อง เปลี่ยนองค์กรแล้ว reset หน้า/cancel request; ไม่แสดง cached rows ระหว่าง loading/paused/error/denied ผู้ใช้ viewer อ่านได้ตาม API ไม่เปลี่ยน business mutation, idempotency, RLS หรือ audit/outbox

ไฟล์: `apps/web/src/app.tsx`, `apps/web/src/features/products/catalog-directory.{tsx,css,test.tsx}`, `apps/web/src/i18n/common.th.json`, `apps/web/e2e/catalog-directory.spec.ts`, `docs/workflows/catalog-lifecycle.md`, `TODO.md`

| คำสั่งที่รันจริง | ผล |
| --- | --- |
| `npm run test --workspace @stocksense/web -- src/features/products/catalog-directory.test.tsx --reporter=dot` | PASS 21; ก่อน implementation tests ใหม่ล้มเหลวเพราะไม่มี directory/navigation |
| `npm test` | PASS 765 tests / 49 files |
| `npm run build` | PASS exit 0 รวม TypeScript; Vite เตือน chunk >500 kB |
| `npm run lint` | PASS exit 0 |
| `node scripts/generate-contracts.mjs --check` | PASS generated artifacts current |
| `node --test scripts/test_generate_contracts.mjs scripts/test_inventory_read_contract.mjs scripts/test_receipt_read_contract.mjs scripts/test_web_bundle.mjs` | PASS 16 |
| `node .local/session-b-directory/browser-runner.mjs` | PASS 8 Chromium cases: directory/create/edit ที่ 1280/390px; intercepted API เท่านั้น |
| Signed-session/API/PostgreSQL/RLS/branch/race acceptance | BLOCKED: approved Go execution และ designated identities ยังไม่มี |

หลักฐานใหม่แยกใน `.local/session-b-directory/`: web-tests.log, build.log, lint.log, contracts.log, browser.log และ browser-results screenshots ตรวจภาพมือถือแล้ว ตารางอยู่ในพื้นที่เลื่อน ไม่ทำให้หน้าจอ overflow ไม่แตะ Session A runtime/database/evidence, `.env` หรือ security policy ไม่ commit/push/deploy

Session A สามารถรัน focused tests และ spec ซ้ำใน isolated Vite/Chromium ก่อนตรวจ API จริงใน environment ที่อนุมัติ ต้องยืนยัน tenant/role denial, directory bounds/order และสร้าง/แก้ไขแล้วยังคง same-key replay/event integrity ผล browser interception ไม่แทน acceptance นี้

งานถัดไปที่เลือก: ซ่อม `scripts/verify_local.py browser` ซึ่งยังไม่ส่ง restricted `STOCKSENSE_E2E_RUNTIME_DATABASE_URL` ตาม contract ใหม่ของ fixture โดยไม่รัน Go ที่ถูก Smart App Control บล็อก งาน Phase 3 ที่เหลือคือ supplier server search, category/status filters และ archive/restore พร้อม downstream rules และ PostgreSQL acceptance
