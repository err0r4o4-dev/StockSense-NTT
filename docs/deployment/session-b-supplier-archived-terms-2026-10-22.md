# Session B — Archived Supplier Term Commands

วันที่ 2026-10-22; **COMPLETED_LOCAL เฉพาะ frontend**. P0 และ Phase 3 ยังเปิดอยู่. ไม่มีการแก้ backend, migration, shared runtime, `.env` หรือหลักฐาน/ฐานข้อมูล Session A ใน checkpoint นี้.

## Findings / implementation

Backend มี active guard สำหรับ supplier/product terms replacement แล้ว แต่ UI ยังเริ่ม POST จาก saved terms หรือ choices ที่เก่ากว่า archive state ได้. Saved terms ไม่มี lifecycle fields และ selected product อาจไม่อยู่ใน active list จึงใช้เพียง existence หรือ prop ไม่พอ.

- เพิ่ม feature-owned `useSupplierTermEligibility`: observe shared supplier detail และอ่าน selected-product detail ผ่าน validated tenant/UUID/read-recovery boundary เดิม. ไม่อ่านทุก product ในตาราง; อ่านเฉพาะคู่ที่เลือก/กำลังแก้.
- New terms replacement ต้องมี current active supplier/product ที่ submit event, หลัง async validation, ที่ send และก่อน queued mutation ส่ง HTTP. ตรวจ event ก่อน validation เพื่อไม่ให้ submit ที่ยัง ineligible กลายเป็นคำสั่งใหม่เมื่อรายละเอียด recover ระหว่าง async continuation.
- Save ใหม่ disabled เมื่อ selected detail ไม่พร้อม/archived; มี active requirement และ explicit product-detail retry. Denied product detail อยู่ใน quarantine ข้าม favorable cache/remount จน explicit fresh valid retry. Blank selection ยังแสดง validation error ได้ตามเดิม.
- Historical saved terms และการเปิดดู draft ยังอยู่; ไม่ลบ/เปลี่ยนราคา order snapshots. Numeric drafts รอดผ่าน archive/restore. Original uncertain body/key สามารถ reconcile หลัง supplier หรือ product archive รวม remount; current permission/saved-terms read gates เดิมไม่ลดลง.

## Modified files

- `apps/web/src/features/products/supplier-term-eligibility.ts` — current identity eligibility/read.
- `supplier-term-recovery.ts` — แยก new canStart จาก original retry; check ก่อน freeze/send/queued HTTP.
- `supplier-catalog.tsx` — selected detail read, new-save guards, draft preservation และ recovery messages.
- `supplier-archived-term-recovery.test.tsx` — 17 new regressions.
- Existing tests `supplier-catalog.test.tsx`, `supplier-term-recovery.test.tsx`, `supplier-product-choice-read.test.tsx`, `supplier-choice-search.test.tsx` — เติม actual detail GET mock responses และรอ read-ready ก่อน user submit; assertions เดิมยังอยู่.
- `apps/web/src/i18n/operations.th.json`, `TODO.md`, lifecycle/readiness docs และรายงานนี้.

## Actual verification

| Check | ผล |
| --- | --- |
| New tests ก่อน implementation | **11 FAIL / 4 PASS**: archived identities ยังส่ง new POST; detail validation/retry ยังไม่มี |
| New suite หลังแก้และเพิ่ม fetching/paused coverage | **17 PASS** ภายใน related run |
| Initial related run | **32 FAIL / 85 PASS**; fixtures เดิมยังไม่มี product detail GET และ test คลิกขณะ read ยัง pending; อีกกรณีต้องรักษา blank-selection validation. แก้ fixture/timing และ UI validation behavior ไม่ลด assertions |
| Final related 7 files | **119 PASS** |
| `npm test` | **1,229 PASS / 69 files** |
| `npm run typecheck`, `npm run lint`, `npm run build` | **PASS**; existing >500kB bundle warning ยังอยู่ |
| Contract/bundle group และ generated-contract drift | **18 PASS**, drift **PASS** |
| `git diff --check` และ scoped source review | **PASS** |
| Go/PostgreSQL/race, signed-session/tenant/branch/receiving/ledger/rollback | **BLOCKED / ไม่ได้รันใน frontend checkpoint นี้** |

Commands จาก root:

```powershell
npm run test --workspace @stocksense/web -- --run src/features/products/supplier-archived-term-recovery.test.tsx src/features/products/supplier-term-recovery.test.tsx src/features/products/supplier-product-choice-read.test.tsx src/features/products/supplier-choice-search.test.tsx src/features/products/supplier-catalog.test.tsx src/features/products/supplier-choice-read.test.tsx src/features/products/supplier-terms-read.test.tsx
npm test
npm run typecheck
npm run lint
npm run build
node --test scripts/test_generate_contracts.mjs scripts/test_inventory_read_contract.mjs scripts/test_receipt_read_contract.mjs scripts/test_web_bundle.mjs
node scripts/generate-contracts.mjs --check
git diff --check
```

Raw focused/related/full/quality/contract logs และ source hashes อยู่ใน `.local/verify/session-b-supplier-archived-terms/`; baseline RED อยู่ `.local/verify/session-b-supplier-archived-terms-red.log`. `focused.log` เป็น 15 cases ก่อนเพิ่ม 2 fetching/paused cases; final 17 อยู่ใน related/full logs. การอ่าน migration ครั้งหนึ่งใช้ filename ผิดและล้มเหลว; ภายหลังค้นชื่อจริง `000015_runtime_receipt_privileges.up.sql` แล้วอ่านได้ ไม่ใช่ acceptance failure หรือ migration execution.

## P0/runtime role and Session A

Historical P0 source/SQL evidence อยู่ `session-b-database-security-2026-10-22.md`: privileged owner/bootstrap runtime fallback และ development startup check ที่ไม่บังคับ ทำให้ FORCE RLS ถูก bypass; restricted grants บน receipt lines ขาด SELECT/INSERT. Source fixes ใช้ intended non-owner `stocksense_runtime` NOSUPERUSER/NOBYPASSRLS, ตรวจ role ทุก environment, แยก migration credentials และ migration 15 ซ่อม SELECT/INSERT โดยไม่ให้ UPDATE/DELETE/TRUNCATE และไม่ลด FORCE RLS. **Actual current API runtime และ receiving acceptance ยังไม่ verified; ไม่ประกาศ P0 resolved.**

Isolated database URLs ยัง unset; Docker client มีแต่ Engine pipe ไม่พร้อมตาม prior read-only probe. Full uncached Go suite เคยถูก Application Control บล็อกที่ purchasing executable; race มี cgo/compiler gate. ไม่ retry blocked binary หรือเปลี่ยน policy. Session A report SHA256 recheck ยังเป็น `44E9EDD7CEFAF327797BDB59E0673568B03D0AA04CF001F2538E59155EFA61AD`.

Session A ต้องใช้ disposable restricted API/PostgreSQL กับ designated signed identities ตรวจ: new archived-pair replacement denial โดยไม่มี term/audit/outbox เพิ่ม; original committed key replay หลัง later archive ยังคงผลเดิม/เพียงหนึ่ง event; uncommitted key ยังต้องผ่าน active guard; current role/tenant/branch denial; concurrent archive/write locking; historical terms และ saved PO prices ไม่เปลี่ยน; forced failure rollback และ stock/ledger consistency. Product detail HTTP 401/403/malformed/pending ต้องห้าม new save แต่ไม่สร้าง key ใหม่เพื่อหลบ original uncertainty.

## Remaining / next task

P0 restricted-runtime receiving/branch/tenant/ledger/rollback, lifecycle migration/concurrency และ signed-session acceptance ยัง BLOCKED. Phase 3 ยัง IN_PROGRESS. ตรวจ submit-event versus async-validation recovery ของ category/barcode/unit และ product/supplier detail forms ต่อจาก defect ที่พบใน terms ก่อนเลือก feature ใหม่; existing-draft submit/approval/release/dispatch หลัง archive ยังต้อง settle policy/acceptance.
