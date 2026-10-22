# Session B — Category metadata read recovery

วันที่ 2026-10-22; milestone นี้แก้เฉพาะ read boundary ของ category ใน Product Metadata และไม่แก้ฐานข้อมูล, runtime ร่วม หรือหลักฐานของ Session A

## Implemented

- เพิ่ม schema ตรวจหน้า category ก่อน render: envelope ต้องมีไม่เกิน 21 รายการ, UUID ถูกต้อง, `organization_id` ตรง tenant ที่เลือก, ชื่อยาว 1–120 ตัวอักษร และไม่มี UUID ซ้ำ
- ตรวจ shared TanStack Query cache ด้วย schema เดียวกัน เพื่อไม่ให้ `{items:null}`, foreign rows หรือข้อมูล malformed ทำให้หน้า Catalog crash หรือแสดงข้อมูลข้าม tenant
- ระหว่าง pending/fetching/paused/error/denial ซ่อน category rows, rename/create fields และ category assignment; controller, draft, attempt body และ idempotency key เดิมยังอยู่ใน memory
- 401/403 ใช้ tenant-scoped read quarantine; cache ที่ดูดีขึ้นเองไม่ปลด quarantine ต้อง explicit successful retry ที่ได้ข้อมูลสดและ valid เท่านั้น
- Category create/rename และ assignment ตรวจ live read state/cache ก่อนส่งและก่อนยืนยันผล late response; ไม่เปลี่ยน same-key retry หรือ current authority/RBAC guard
- แก้ fixtures เดิมให้สะท้อน persisted category contract (`organization_id`, timestamps)

## Verification

| Check | Result |
|---|---|
| Initial focused RED | 13 failed / 1 passed; พบ `items:null` ทำให้ `.slice` crash |
| Focused category read regression | **PASS 17/17** |
| Related metadata/assignment/management regressions | **PASS 85/85** |
| Full web suite | **PASS 993 tests / 57 files** |
| TypeScript typecheck | **PASS** |
| ESLint (`--max-warnings=0`) | **PASS** |
| Vite production build | **PASS**; existing >500 kB chunk warning remains |
| Contract/inventory/receipt/bundle checks | **PASS 18/18** |

## Scope limits and Session A handoff

หลักฐานนี้เป็น frontend/local verification เท่านั้น ไม่รับรอง API authorization, PostgreSQL RLS, signed Cognito session, branch restrictions, audit/outbox transactionality หรือ race/concurrency. Go test/startup/race, Python-supervised browser และ shared-runtime rollout ยังคง **BLOCKED** ตาม `docs/deployment/session-b-database-security-2026-10-22.md` และ Session A report; ห้ามใช้ผลชุดนี้ปิด P0 หรือประกาศ Phase 3 เสร็จ

Session A ควรตรวจ source diff ของ `category-metadata-read.ts`, parent integration, category management/assignment guards และรัน acceptance บน Session B-owned restricted database เมื่อ execution/identities ได้รับอนุมัติ โดยไม่แตะ database หรือ fixtures ของ Session A
