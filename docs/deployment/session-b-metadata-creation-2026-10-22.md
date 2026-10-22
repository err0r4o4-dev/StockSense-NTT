# Session B — Barcode / Descriptive Unit Creation Recovery

วันที่ 2026-10-22 — **COMPLETED_LOCAL เฉพาะ frontend; P0 NOT RESOLVED / Phase 3 IN_PROGRESS**

## สิ่งที่แก้และขอบเขต

ตรวจ API/migration เดิมก่อนแก้: barcode และ descriptive unit ใช้ catalog-authorized POST ใน transaction/idempotency/audit/outbox เดิม แต่ frontend เดิมไม่เก็บ body/key เมื่อผลไม่แน่นอน และยืนยัน success โดยไม่ตรวจ persisted resource

- เพิ่ม `product-metadata-creation.tsx` สำหรับสอง form เดิม เก็บ raw draft, normalized exact body และ original key แยก org/product/kind ใน session memory; remount กลับมา retry ข้อมูลเดิมได้
- ล็อก attempt และ serialize pending barcode/unit/category assignment ต่อ product; ตรวจ current query-cache membership ณ จุดส่งและยืนยัน response ไม่อาศัย `canWrite` prop เพียงอย่างเดียว
- ตรวจ persisted UUID/org/product/timestamp และ exact barcode หรือ normalized name/integer conversion ก่อน reset/success; barcode leading zeros คงเป็น string, conversion ยังคง raw integer validation/range เดิม ไม่มีการคำนวณ stock หรือแปลงราคา
- รักษา late success/unmount/authority change ไว้เป็น uncertain attempt; first definitive conflict/validation rejection แก้ draft และใช้ key ใหม่ได้ แต่ error หลัง uncertainty ไม่อนุญาตให้ทิ้ง original key
- 401/403 quarantine ต้อง explicit fresh authorized access; ปรับ shared access helper ให้ malformed/duplicate/unauthorized fresh snapshot ไม่ล้าง denial แล้ว cache update ภายหลังทำให้เปิด retry เอง
- แปล recovery controls/error ใหม่ภาษาไทย; API, FORCE RLS, grants และ saved stock/history ไม่เปลี่ยน

Recovery เป็น session memory เท่านั้น ไม่รับรอง hard reload, crash หรือ multiple tabs การเพิ่ม units ยังเป็น descriptive metadata ตาม API เดิม ไม่มี unit edit/delete หรือ category create/rename recovery รวมในงานนี้

## ไฟล์

- เพิ่ม `apps/web/src/features/products/product-metadata-creation.tsx`, `product-metadata-creation.test.tsx`
- แก้ `product-metadata.tsx` เพื่อใช้ forms ใหม่และ pending locks; คง collection reads/paging เดิม
- แก้ `catalog-edit-recovery.tsx` เฉพาะ access-resource union และ fresh authority quarantine guard
- เติม complete persisted POST fixtures ใน `product-metadata.test.tsx`; รอ rendered refetch ใน existing explicit-null category test (`product-category-assignment.test.tsx`) โดยคง assertions เดิม
- `common.th.json`, `TODO.md`, `docs/workflows/catalog-lifecycle.md`, รายงานนี้

## ผลตรวจจริง

หลักฐาน `.local/session-b-metadata-creation/` และ `source-hashes.json`

| Check | ผล |
| --- | --- |
| Initial regression ก่อน implementation | 30 FAIL (`web-red.log`) |
| Exact saved-name confirmation regression | 1 FAIL / 13 PASS / 18 skipped ก่อนแก้ schema trim (`confirmation-red.log`) |
| Explicit ambiguous access regression | 2 FAIL / 32 skipped ก่อนแก้ quarantine (`access-refresh-red.log`) |
| Focused creation/metadata/assignment/edit/detail suites | PASS 160 / 5 files (`web-focused-final.log`) |
| `npm test` | PASS 926 / 55 files (`web-full.log`) |
| `npm run typecheck`, `npm run build` | PASS; existing >500 kB Vite chunk warning ยังคงอยู่ |
| `npm run lint` final | PASS (`lint-rerun.log`); initial lint failed no-control-regex, แก้ด้วย character-code validation โดยคงการปฏิเสธ controls |
| `node scripts/generate-contracts.mjs --check` | PASS current |
| `node --test scripts/test_generate_contracts.mjs scripts/test_inventory_read_contract.mjs scripts/test_receipt_read_contract.mjs scripts/test_web_bundle.mjs` | PASS 18; receipt checks เป็น source wiring เท่านั้น |
| Independent static review รวม followup access guard | ไม่พบ concrete defect; reviewer ไม่ได้รัน tests หรือรับรอง runtime |
| Go runtime/race, Python/browser, signed-session acceptance | BLOCKED ตาม application-control/approved execution/identity gates เดิม; ไม่ลองซ้ำหรือสลับ interpreter/environment หลบ policy |

Intermediate focused run พบ 4 incomplete POST-fixture failures และ 1 async refetch assertion failure; เติม UUID/org/timestamp/request fields ให้ตรง API และรอ UI notification โดยไม่ลด assertions หรือ validation First draft ของ ambiguous-access test ยังไม่รอ rendered authority จึงผ่านก่อนเวลา; เพิ่มรอ independent category-access UI แล้วเห็น RED ทั้ง 2 ก่อนแก้ source

## ส่งต่อ Session A และงานต่อ

ตรวจ current source manifest ก่อนรับรองผ่าน approved execution และ signed identities/restricted isolated DB: original-key retry/one resource/one audit/outbox, malformed/foreign confirmation, tenant/branch/role change, pending remount/late response, duplicate membership refresh และ rollback UI tests ไม่แทน API authorization/transaction/race acceptance

P0 source/isolated SQL evidence ยังอยู่ `session-b-database-security-2026-10-22.md`; actual restricted API role/receiving/branch/race acceptance ยัง BLOCKED ไม่ปิด A-001/A-002 จาก frontend tests ไม่แก้ `.env`, shared services/database หรือ Session A evidence; `REPORT.th.md` SHA256 ยังคง `44E9EDD7CEFAF327797BDB59E0673568B03D0AA04CF001F2538E59155EFA61AD`

งานถัดไป: ประเมิน category create/rename recovery ใน metadata workspace; archive/restore/status ต้องคง UUID/history และผ่าน downstream/Go/PostgreSQL gates ตาม readiness register
