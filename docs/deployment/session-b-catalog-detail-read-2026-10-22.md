# Session B — Catalog detail read recovery

วันที่ 2026-10-22; **IMPLEMENTED / LOCAL FRONTEND VERIFIED**. P0 และ Phase 3 ยังคงไม่เสร็จ ไม่เปลี่ยน Session A database/runtime/evidence หรือ private configuration

## ปัญหาและการแก้

ProductMaintenance/SupplierDetails เดิมเชื่อ generic TypeScript response โดยไม่มี runtime validation และ render cached details แม้ read ล้มเหลว ทำให้ response ผิดรูป crash หรือผิด tenant/UUID ถูกใช้เป็น edit snapshot ใน browser ได้ การแก้เป็น client containment ไม่ใช่การยืนยันว่ามี HTTP tenant leak จาก Go

- เพิ่ม `catalog-detail-contract.ts`: ตรวจ persisted UUID/org/name/timestamp และ product SKU/unit/safety/category หรือ supplier lead time; ตรวจ exact requested tenant/UUID
- ตรวจผ่าน query `select` เพื่อครอบ HTTP และ shared query-cache entries รวม mutation-confirmation cache โดยใช้ schema เดียวกับ mutation confirmation เดิม
- ซ่อน summary/fields/retry-write controls ระหว่าง pending/fetching/paused/error พร้อม explicit detail read retry; ปิด automatic retry/focus/reconnect refetch
- เก็บ original editor snapshot/form controller ระหว่าง concealment เพื่อไม่ทิ้งร่างหรือเปลี่ยน expected values ตาม remote read ใหม่
- ตรวจ query-cache status/fetchStatus/identity/shape ณ จุดส่งและยืนยันผลอีกครั้ง ป้องกัน batched invalid cache + submit และ late success ระหว่าง denied read; คง immutable attempt/body/key สำหรับ reconciliation
- การเปลี่ยน tenant/record ยังคง remount และ cancel read เดิมตามเดิม; ไม่มี backend/version semantics ใหม่

## ไฟล์

- เพิ่ม `apps/web/src/features/products/catalog-detail-contract.ts` และ `catalog-detail-read.test.tsx`
- แก้ `product-maintenance.tsx`, `supplier-details.tsx`, `catalog-edit-recovery.tsx` (ย้าย schema เท่านั้น)
- ปรับ test fixtures ใน `product-maintenance.test.tsx`, `supplier-details.test.tsx`, `product-metadata.test.tsx` ให้ detail response มี tenant/timestamp ตาม API จริง; คง assertions เดิมทั้งหมด
- `TODO.md`, `docs/workflows/catalog-lifecycle.md`, รายงานนี้

## การตรวจจริง

หลักฐาน `.local/session-b-catalog-detail-read/` พร้อม `source-hashes.json`

| Check | ผล |
| --- | --- |
| Initial regression ก่อน implementation | 28 FAIL / 2 PASS; failures ยืนยัน malformed/cache/read concealment gaps, 2 PASS คือ cancellation เดิม |
| Additional batched-submit/late-confirmation regressions ก่อนแก้ | 4 FAIL / 30 PASS |
| Focused detail/edit suites | PASS 98 / 4 files |
| Metadata integration suite หลังแก้ fixture | PASS 38 |
| `npm test` final | PASS 880 / 53 files (`web-full-rerun.log`) |
| `npm run typecheck`, `npm run lint`, `npm run build` | PASS; existing >500 kB Vite chunk warning ยังคงอยู่ |
| `node scripts/generate-contracts.mjs --check` | PASS current |
| `node --test scripts/test_generate_contracts.mjs scripts/test_inventory_read_contract.mjs scripts/test_receipt_read_contract.mjs scripts/test_web_bundle.mjs` | PASS 18; receipt checks เป็น source wiring เท่านั้น |
| Independent read-only review | ไม่พบ concrete defect; static review ไม่ได้รัน tests หรือรับรอง backend |
| Browser/Python / Go runtime/race / signed identities | BLOCKED ตาม application-control/approved execution/identity gates เดิม; ไม่ลองรันซ้ำหรือหลบ policy |

Intermediate focused run พบ 2 fixture failures จาก tenant-switch ที่คืน tenant A ให้ tenant B; แก้ response ให้ตรง requested tenant โดยคง isolation assertions เดิม Intermediate full run พบ 2 metadata fixture failures จาก missing tenant/timestamp ทำให้ detail error alert กลบ category alert; เติม fields ตาม API จริงและรันใหม่ผ่าน 880 ไม่ลด validation หรือ assertions

## ส่งต่อ Session A และงานต่อ

ตรวจ source manifest ก่อนรันซ้ำใน approved environment; exercise detail GET และ PATCH ด้วย signed identities/restricted isolated database รวม wrong tenant/record, permission changes, paused/read error, original expected-value conflict และ same-key replay (one audit/outbox) ไม่มีการนำ web tests ไปแทน Go/PostgreSQL authorization acceptance

P0 source/isolated SQL evidence อยู่ `session-b-database-security-2026-10-22.md`; actual API role/branch/receiving/race ยัง BLOCKED ไม่ปิด P0

งานถัดไป: ประเมิน backend Archive/Restore/downstream operation rules ตาม lifecycle register โดยรักษา UUID, FORCE RLS, stock/history และ saved purchase/transfer snapshots ก่อนเพิ่ม migrations/contracts/mutations
