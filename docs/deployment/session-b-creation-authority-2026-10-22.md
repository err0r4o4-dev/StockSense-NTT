# Session B — Catalog Creation / Terms Authority Reconciliation

วันที่ 2026-10-22 — **COMPLETED_LOCAL เฉพาะ frontend; P0 NOT RESOLVED / Phase 3 IN_PROGRESS**

## Findings และการแก้

ตรวจ flow เดิมหลัง metadata recovery พบสองช่องว่างที่ reproduce ได้ โดยไม่สร้าง catalog CRUD ซ้ำ:

- Catalog product/supplier creation ล้าง original attempt เมื่อ response สำเร็จแม้ current membership เปลี่ยนก่อน React render/unmount รับรู้ แก้ให้ตรวจ `canSubmit()` ณ confirmation อีกครั้ง มิฉะนั้นเก็บ original body/key สำหรับ reconciliation เมื่อมีสิทธิ์ปัจจุบัน
- Creation refresh ล้าง denial ก่อน request สำเร็จ และ supplier terms refresh ล้างหลัง HTTP success โดยไม่ตรวจ authority แก้ให้ปลด quarantine เฉพาะ explicit fresh snapshot ที่ UUIDs ไม่ซ้ำและ current org มี administrator/purchasing-manager เท่านั้น Failed/ambiguous/viewer responses และ granted cache update ภายหลังไม่ปลด denial เอง

การส่ง request ยังตรวจ current successful/idle authority ตามเดิม เก็บ key/body เดิมผ่าน remount/late results ไม่มี backend/RBAC/RLS/idempotency/transaction semantics ใหม่ และ session-memory recovery ยังไม่ durable ข้าม reload/tab/crash

## ไฟล์

- `apps/web/src/features/products/catalog-create.tsx`, `catalog-create.test.tsx`
- `apps/web/src/features/products/supplier-term-recovery.ts`, `supplier-term-recovery.test.tsx`
- `TODO.md`, `docs/workflows/catalog-lifecycle.md`, รายงานนี้

## ผลตรวจจริง

หลักฐาน `.local/session-b-creation-authority/` พร้อม `source-hashes.json`

| Check | ผล |
| --- | --- |
| Creation regression ก่อนแก้ | 12 FAIL / 23 existing PASS (`web-red.log`) |
| Supplier terms regression ก่อนแก้ | 2 FAIL / 13 PASS (`supplier-access-red.log`); failed-refresh case ผ่านเดิม ส่วน duplicate/viewer ยืนยัน defect |
| Focused creation/edit/metadata/terms/read suites | PASS 144 / 5 files (`web-focused-final.log`) |
| `npm test` | PASS 941 / 55 files (`web-full.log`) |
| `npm run typecheck` | PASS |
| `npm run lint` final | PASS (`lint-rerun.log`); initial prefer-const failure ใน new test แก้ declaration เป็น const โดยไม่เปลี่ยน assertions |
| Creation suite หลัง const-only lint fix | PASS 35 (`web-const-rerun.log`); production code ตรงกับ full-suite snapshot |
| `npm run build` | PASS รวม TypeScript; existing Vite chunk >500 kB warning ยังคงอยู่ |
| `node scripts/generate-contracts.mjs --check` | PASS current |
| `node --test scripts/test_generate_contracts.mjs scripts/test_inventory_read_contract.mjs scripts/test_receipt_read_contract.mjs scripts/test_web_bundle.mjs` | PASS 18; receipt checks เป็น source wiring เท่านั้น |
| Independent read-only static review | ไม่พบ concrete defects; reviewer ไม่ได้รัน tests/typecheck หรือรับรอง backend |
| `git diff --check` | PASS exit 0; working tree มีงาน concurrent/inherited ที่คงไว้ |
| Go runtime/race, Python/browser, signed-session acceptance | BLOCKED ตาม application-control/approved execution/identity gates; ไม่ retry หรือเปลี่ยน environment หลบ policy |

## Session A / P0 handoff

P0 สาเหตุเดิม: development API มี owner URL fallback และไม่บังคับ runtime-role guard ทุก environment; migration12/provisioning ขาด receipt SELECT/INSERT Source fixes และ migration15/isolated SQL evidence อยู่ `session-b-database-security-2026-10-22.md` Role ที่เตรียมคือ `stocksense_runtime`, non-owner/NOSUPERUSER/NOBYPASSRLS/NOINHERIT พร้อม explicit grants; receipt items SELECT/INSERT เท่านั้น FORCE RLS คงเดิม

ผล SQL fresh/upgrade 72 checks ต่อชุดและ pinned comparison 8 เป็นหลักฐานเดิม ไม่ใช่การรันใหม่ใน milestone นี้ Actual shared API role/receiving/branch/tenant/race acceptance ยังไม่ได้รับรอง จึง **ไม่ปิด P0** ต้องมี approved execution, restricted isolated DB, designated signed identities และ coordinated rollout ก่อนยอมรับ A-001/A-002

สำหรับงาน frontend รอบนี้ให้ตรวจ original-key replay/one audit-outbox, batched authority change ก่อน success, denied refresh ที่ failed/duplicate/viewer ตามด้วย favorable cache และ valid explicit refresh บน approved API/browser path ห้ามนำ unit tests แทน authorization/transaction acceptance

ไม่เปลี่ยน Session A database/runtime/fixtures/evidence, `.env`, production data หรือ Windows policy ไม่ commit/push/deploy `REPORT.th.md` SHA256 ยังเป็น `44E9EDD7CEFAF327797BDB59E0673568B03D0AA04CF001F2538E59155EFA61AD`

งานถัดไปที่เลือก: category create/rename immutable retry/current authority/confirmation ตาม source gap ใน Product Metadata; archive/restore/status ยัง pending downstream semantics และ Go/PostgreSQL acceptance ตาม `docs/workflows/catalog-archive-readiness.md` Phase 3 ยัง IN_PROGRESS
