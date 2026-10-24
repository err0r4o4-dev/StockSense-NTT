# Session B — Reference Choice Read Recovery

วันที่ 2026-10-22; **FRONTEND VERIFIED / LIVE ACCEPTANCE BLOCKED. P0 NOT RESOLVED; Phase 3 IN_PROGRESS.**

ตรวจ Supplier Catalog ต่อจาก directory search แล้วพบ generic reference selectors ใช้ response `items` โดยไม่มี runtime validation ก่อน filter/render และ infinite `getNextPageParam` การตอบ `{items:null}`, missing items, null rows หรือ object display fields ทำให้ render/query evaluation ล้ม Regression ก่อนแก้ยืนยัน 9 failures พร้อม TypeError; ไม่อ้างเป็น server data leak

เพิ่ม Zod boundary สำหรับ envelope, array bounds (default ไม่เกิน server max500; paginated ไม่เกิน requested21), nonempty string ID และ optional string name/SKU/code ใช้ passthrough เพื่อคง resource fields อื่น Default query ใช้ `select` ตรวจ shared cache ด้วย; paginated query ตรวจแต่ละ response ก่อน pagination ทั้งคู่ส่ง AbortSignal และมี explicit retry บน initial errors ไม่เปลี่ยน server/contract/grants/RLS

ระหว่าง review พบ 401/403 ของ later page/refetch ยังแสดง cached choices/saved labels และ paginated select ยังเปิดให้เลือกได้ เพิ่ม denial handling: ซ่อน labels/choices, disable selector, ไม่แสดง load-more ระหว่างถูกปฏิเสธ และแสดง explicit retry ค่า RHF/selected identity เดิมคงอยู่ใน session เพื่อคืนเมื่อ fresh query สำเร็จ Network500 หรือ malformed later page ยังคง earlier validated choices พร้อม retry ตาม existing contract; ไม่ถือ successful SQL หรือ UI state เป็น backend authorization acceptance

Validation นี้เป็น shape/display boundary ของ generic selector ไม่ตรวจ UUID/tenant ของทุก resource และไม่รับรอง complete reference authorization; Go ยังเป็นเจ้าของ membership/branch/tenant checks เช่นเดิม

## ผลที่รันจริง

| Check | ผล / หลักฐาน |
| --- | --- |
| Malformed baseline | RED9 + runtime TypeError; `.local/session-b-reference-recovery/web-red.log` |
| Denial baseline หลังแก้ shape | RED4; `denial-red.log` |
| Focused selector suite | PASS18; `focused-final.log` |
| `npm test` | PASS808 / 49 files; `web-final-2.log` |
| `npm run typecheck`, `npm run lint`, `npm run build` | PASS exit0; `*-final-2.log`; existing Vite chunk warning >500kB |
| `node scripts/generate-contracts.mjs --check` | PASS artifacts current; `drift-final-2.log` |
| `node --test scripts/test_generate_contracts.mjs scripts/test_inventory_read_contract.mjs scripts/test_receipt_read_contract.mjs scripts/test_web_bundle.mjs` | PASS18; `contracts-final-2.log` |
| Independent read-only review | No concrete findings; static only, no extra execution/backend claims |
| Browser/Python/Go/full signed-session acceptance | BLOCKED by documented application-control/identity prerequisites; not retried or bypassed |

Lint รอบแรกหลังเพิ่ม selection restoration พบ hook dependency warning; แก้ด้วย memoized options โดยไม่ปิด rule แล้วรัน full suite/typecheck/lint/build/contracts ใหม่ผ่าน เก็บ failed logs เดิมไว้

ไฟล์: `apps/web/src/features/reference-selects.tsx`, `reference-selects.test.tsx`, TODO, lifecycle register และรายงานนี้ ไม่มี backend หรือ operational writes

Session A รัน malformed initial/later page, retry, RHF saved value, current/exclude, tenant reset และ 401/403 refetch/next-page browser acceptance บน isolated designated identities หลัง approved supervisor execution แยก ผล unit/static นี้ไม่ปิด A-001 runtime rollout หรือ A-002 application receiving/branch/race gates ไม่แก้ evidence/database/services/fixtures ของ Session A, `.env`, host policy ไม่มี commit/push/deploy

งานถัดไปที่ควรทำ: Supplier terms mutation ยังสร้าง key ใหม่ต่อ submit และไม่มี uncertainty recovery; ตรวจ immutable same-key retries โดยคง existing full-replacement semantics และ saved purchase snapshots ไม่เพิ่ม expected-version guarantee ที่ backend ไม่มี
