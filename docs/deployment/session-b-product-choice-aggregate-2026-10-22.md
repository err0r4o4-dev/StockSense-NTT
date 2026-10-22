# Session B — Product choice aggregate recovery

วันที่ 2026-10-22. **LOCAL FRONTEND VERIFIED; P0 NOT RESOLVED; Phase 3 IN_PROGRESS.** ไม่เปลี่ยน database, credentials, shared runtime หรือหลักฐานของ Session A ไม่ commit/push/deploy

## 1. Findings และสาเหตุ

ตรวจ acceptance ของ product selector รอบก่อนพบว่าการตรวจแต่ละ page และ guard `lastPage.items` ยังไม่ครอบคลุม aggregate cache: `pages:null` และ `pageParams:null` ทำให้ infinite observer crash ก่อน validator; empty/mismatched/offset pages ยังยอมรับได้; selection event ที่ batched กับ foreign cache ใช้ rendered options เก่า; denial ที่อยู่เฉพาะ component หายหลัง remount

อีก defect คือ retry สำหรับอ่าน product อยู่ใน disabled fieldset ของ uncertain terms จึงกดไม่ได้ใน browser แม้ `fireEvent` ส่ง event ให้ได้ การทดสอบรอบนี้ใช้ `toBeEnabled` และ `userEvent.click` เพื่อยืนยันการใช้งานจริง

## 2. สิ่งที่แก้และไฟล์

- เพิ่ม `apps/web/src/features/validated-reference-select.tsx` สำหรับ consumers ที่เลือกใช้ page validator เท่านั้น ใช้ query ปกติตรวจ aggregate ก่อนนำไปใช้ โดยคง URL, query key และ `{pages,pageParams}` cache contract เดิม
- ตรวจ page envelope ไม่ว่างและมีขอบเขต, จำนวน pages/offsets ตรงกัน, offsets เริ่ม 0 เพิ่มทีละ 20, preceding pages มี 21-row lookahead และ page parser เดิมตรวจ tenant/UUID/persisted product fields/duplicates
- ตรวจ raw cache ปัจจุบันก่อน selection; snapshot ที่ invalid/foreign/pending/paused/denied ซ่อน labels และไม่ส่ง selection ไป form controller
- Denial อยู่ใน query cache ตาม resource/tenant ข้าม remount ต้อง explicit successful fresh retry ที่มี valid idle cache และ denial generation ตรงกันจึงปลดได้
- Failed later-page read คง earlier choices และ retry ที่ offset เดิม; query refresh ตรวจ pages ใหม่ตามลำดับและหยุดเมื่อไม่มี lookahead
- ปรับ `apps/web/src/features/reference-selects.tsx` ให้แยกเส้นทาง opted-in ออกก่อน infinite observer และรองรับการล็อก selection โดยไม่ล็อก read recovery
- ปรับ `apps/web/src/features/products/supplier-catalog.tsx` ให้ล็อก product selection/ตัวเลข/submit แยกกัน ขณะ retry อ่าน product ยังใช้ได้ ค่าและ original terms body/key คงเดิม
- ขยาย `apps/web/src/features/products/supplier-product-choice-read.test.tsx` รวม malformed aggregate, batched selection, sticky 401/403 remount, 20/21-row paging, actual paused read และ user-click read recovery พร้อม original-key replay
- อัปเดต `TODO.md`, `docs/workflows/catalog-lifecycle.md` และรายงานนี้

ไม่แก้ Go/SQL contracts, permissions, idempotency wrapper, stock, ledger, audit/outbox หรือ transaction boundaries. Generic selectors ที่ไม่ได้เลือกใช้ validator ยังคงใช้เส้นทางเดิม

## 3. ผลทดสอบที่รันจริง

| Check | ผล |
|---|---|
| Initial aggregate RED | **9 failed / 5 passed**, รวม TypeError จาก null aggregate |
| Fieldset user-click RED | **1 failed / 16 passed**, read retry ถูก disable จริง |
| Product-choice cases หลังแก้ | **17 cases PASS** ใน related/full runs |
| Related product/reference/supplier | **PASS 75 tests / 5 files**; related 67 / 4 files ผ่านหลังแก้ fieldset |
| Full web รอบสุดท้าย | **PASS 1106 tests / 62 files** |
| Typecheck | **PASS exit 0** |
| ESLint รอบแรก | **FAIL** 1 hook-dependency warning; แก้ stable memoization แล้ว |
| ESLint รอบสุดท้าย | **PASS exit 0**, max-warnings=0 |
| Production build หลัง final typecheck | **PASS exit 0**; Vite >500kB warning เดิมยังอยู่ |
| Generated-contract drift | **PASS**, artifacts current |
| Contract/inventory/receipt/bundle หลัง build | **PASS 18/18** |
| Scoped review / `git diff --check` | Main agent ตรวจ source/tests/control locks/cache boundaries; **PASS exit 0**, Git CRLF notices เท่านั้น |
| Go tests/startup/receiving/branch RBAC/race | **BLOCKED** Smart App Control ตาม gate เดิม ไม่ retry/bypass |
| Repository Python/Python-supervised browser | **BLOCKED** Windows Application Control ตาม gate เดิม ไม่เปลี่ยน interpreter |
| Signed-session/restricted API/PostgreSQL acceptance | **BLOCKED** approved execution/isolated identities/runtime ยังจำเป็น |

Commands จาก root:

```powershell
npm run test --workspace @stocksense/web -- src/features/products/supplier-product-choice-read.test.tsx
npm run test --workspace @stocksense/web -- src/features/products/supplier-product-choice-read.test.tsx src/features/reference-selects.test.tsx src/features/products/supplier-term-recovery.test.tsx src/features/products/supplier-catalog.test.tsx src/features/products/supplier-choice-search.test.tsx
npm test
npm run typecheck
npm run lint
npm run build
node scripts/generate-contracts.mjs --check
node --test scripts/test_generate_contracts.mjs scripts/test_inventory_read_contract.mjs scripts/test_receipt_read_contract.mjs scripts/test_web_bundle.mjs
git diff --check
```

Evidence: `.local/session-b-product-choice-aggregate/` เก็บ `web-red.log`, `web-fieldset-red.log`, `web-related.log`, `web-related-green.log`, `web-full-final.log`, `typecheck-final.log`, `lint-final.log`, `build.log`, `contract-drift.log`, `contracts.log`, source hashes และ Git/diff/integrity records. Initial/intermediate failures คงไว้ ไม่เขียนทับเป็น PASS

## 4. P0 runtime role และ grants

P0 root causes เดิม: A-001 owner credential fallback และ role guard เฉพาะ production; A-002 receipt lines ไม่อยู่ใน explicit runtime grant list. Source fixes/historical isolated SQL evidence ดู `docs/deployment/session-b-database-security-2026-10-22.md`

Intended `stocksense_runtime` เป็น non-owner/NOSUPERUSER/NOBYPASSRLS ไม่มี privileged memberships/schema CREATE, migration credentials แยก process ไม่มี owner fallback, migration 15 ซ่อม `goods_receipt_items` ให้ SELECT/INSERT เท่านั้น และ FORCE RLS คงเดิม. **Actual shared API runtime role ยัง UNVERIFIED** ไม่รัน SQL suite ซ้ำใน milestone นี้

## 5. Findings สำหรับ Session A

Session A report SHA-256 ตรงเดิม `44E9EDD7CEFAF327797BDB59E0673568B03D0AA04CF001F2538E59155EFA61AD`. ไม่แก้หลักฐาน DB หรือบริการของ Session A

ก่อนปิด P0 ต้อง independently รับรอง actual restricted API credential, authorized receiving, no-context/cross-tenant denial, branch restrictions, stock-ledger consistency/rollback และ original-key single audit/outbox บน isolated runtime กับ designated signed identities. Historical SQL PASS และ jsdom tests ไม่แทน application/API acceptance

สำหรับ milestone นี้ให้ตรวจ product selection/paging/paused/denied recovery และ original terms attempt ด้วย signed session จริง ปุ่ม read retry ต้องกดได้ขณะ write controls ยังล็อก

## 6. งานที่เหลือและ milestone ถัดไป

Phase 3 archive/restore/status ยังขาด authoritative state/version/contracts, downstream rules และ Go/PostgreSQL concurrency acceptance ตาม `docs/workflows/catalog-archive-readiness.md`. P0 และ Phase 3 ยังเปิด

งานถัดไปควรตรวจ remaining terms read/write handoff: การใช้ validated saved row เป็น edit snapshot และ live read readiness ก่อนเริ่ม/ยืนยัน terms write โดยรักษา original-key reconciliation. เป็นการตรวจ gap ถัดไป ยังไม่อ้างว่าพบ defect หรือผ่าน acceptance แล้ว
