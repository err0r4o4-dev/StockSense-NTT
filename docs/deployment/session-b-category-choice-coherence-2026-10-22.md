# Session B — Category Choice Coherence

วันที่ 2026-10-22 — **COMPLETED_LOCAL เฉพาะ frontend; P0 NOT RESOLVED / Phase 3 IN_PROGRESS**

พบหลัง category management milestone ว่า mutation refresh เฉพาะ `product-metadata-categories` แต่ directory filter และ shared reference selectors ใช้ `product-categories` จึงแสดงชื่อเก่าหรือไม่เห็น category ใหม่ขณะยัง mounted เพิ่ม tenant-scoped invalidation ของ `product-categories` หลัง persisted create/rename confirmation โดยคง metadata invalidation เดิม

ไฟล์: `apps/web/src/features/products/product-category-management.tsx` (เพิ่ม invalidation 1 บรรทัด), `product-category-management.test.tsx` (integration tests/filter fixture), `TODO.md`, lifecycle register และรายงานนี้ ไม่มี API/migration/stock/authorization changes

หลักฐาน `.local/session-b-category-choice-coherence/` พร้อม `source-hashes.json`:

| Check | ผล |
| --- | --- |
| Integration ก่อนแก้ | 2 FAIL / 33 skipped (`web-red.log`): confirmed create/rename ไม่เปลี่ยน directory options |
| Focused management/metadata/directory suites | PASS 114 / 3 files (`web-focused.log`) |
| `npm test` | PASS 976 / 56 files (`web-full.log`) |
| `npm run typecheck`, `npm run lint`, `npm run build` | PASS; existing Vite chunk >500 kB warning ยังคงอยู่ |
| `node scripts/generate-contracts.mjs --check` | PASS current |
| `node --test scripts/test_generate_contracts.mjs scripts/test_inventory_read_contract.mjs scripts/test_receipt_read_contract.mjs scripts/test_web_bundle.mjs` | PASS 18; receipt checks เป็น source wiring เท่านั้น |
| `git diff --check` | PASS exit 0 |
| Go/runtime/race, Python/browser, signed-session acceptance | BLOCKED ตาม application-control/approved execution/identity gates; ไม่ retry หรือสลับ interpreter/environment หลบ policy |

Integration tests ใช้ actual mounted directory filter และ metadata forms ตรวจ option UUID/name ใหม่จริงหลัง server confirmation, shared paginated choices ถูก invalidated และ cache ของอีก tenant ไม่ถูก invalidate ไม่ใช่เพียง assertion ว่าเรียก mock invalidation function Source management/controller ได้ independent static review ใน milestone ก่อน; correction หนึ่งบรรทัดนี้ main ตรวจ diff และ regressions ไม่มีการอ้าง independent review เพิ่ม

Session A: ตรวจ approved browser/API path เพิ่มว่า category filter/assignment/reference choices refresh หลัง create/rename และ same-key replay โดยไม่เปลี่ยน selected filter UUID หรือ invalidate tenant อื่น การรับรอง transaction/audit/outbox/RBAC/RLS ยังต้องใช้ restricted isolated Go/PostgreSQL และ designated identities ตาม P0 handoff เดิม

ไม่แก้ `.env`, shared database/runtime, production data หรือ Session A evidence `REPORT.th.md` SHA256 ยังคง `44E9EDD7CEFAF327797BDB59E0673568B03D0AA04CF001F2538E59155EFA61AD` ไม่ปิด P0 หรือ Phase 3 จาก frontend evidence

งานถัดไป: ตรวจ category metadata list/shared-cache read boundaries ที่ยังมี display-shape validation เพียงบางส่วนและ stale/error concealment gaps พร้อมรักษา category draft/attempt; Archive/Restore/status และ actual restricted-runtime acceptance ยังคง pending/BLOCKED ตาม readiness register
