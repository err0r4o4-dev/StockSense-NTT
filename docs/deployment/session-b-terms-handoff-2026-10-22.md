# Session B — Supplier terms read/write handoff

วันที่ 2026-10-22. **LOCAL FRONTEND VERIFIED; P0 NOT RESOLVED; Phase 3 IN_PROGRESS.** ไม่เปลี่ยนฐานข้อมูล, shared runtime, credentials หรือ Session A evidence ไม่ commit/push/deploy

## 1. P0 findings และ root causes

ผล A-001/A-002 ยังเปิดตาม `session-b-database-security-2026-10-22.md`: runtime เดิมใช้ owner fallback และ role guard เฉพาะ production; `goods_receipt_items` ขาด explicit restricted-role SELECT/INSERT และ superuser ซ่อน defect นี้

Source fixes และ isolated SQL evidence เดิมมีอยู่แล้ว แต่ milestone นี้ไม่ได้รัน SQL/Go/API acceptance ซ้ำ จึงไม่รับรอง runtime เดิมหรือปิด P0

ตรวจ gap อิสระใน supplier terms พบ defect จาก stale render: เปิด Edit หลัง current cache เปลี่ยน, ส่ง Save ระหว่าง malformed/pending/paused saved read, ล้าง attempt เมื่อ late response มาถึงขณะอ่านไม่ได้ และปล่อย read denial หลัง cache replacement/remount การซ่อนตารางเพียงอย่างเดียวยังทิ้ง edited heading/fields ให้มองเห็นหลัง 403

## 2. Fixes และไฟล์ที่แก้

- เพิ่ม `apps/web/src/features/products/supplier-terms-read.ts`: validate HTTP/raw cache ด้วย contract เดิม ตรวจ status/fetchStatus ณ เวลาที่ใช้งานจริง เก็บ denial generation ตาม tenant/supplier ข้าม remount และปลดเมื่อ explicit fresh retry สำเร็จพร้อม valid current idle cache/generation เดิม
- ปรับ `supplier-catalog.tsx`: Edit ต้องตรง current row; paging ใช้ current validated envelope; conceal editor เมื่อ saved read ใช้งานไม่ได้ โดยเก็บ controller/draft ไว้ ปุ่ม retry อ่าน saved terms อยู่ภายนอก editor และใช้ได้ขณะ attempt ยังล็อก
- ปรับ `supplier-term-recovery.ts`: ตรวจ saved-read readiness ก่อน send, mutation execution และ confirmation; late success ขณะอ่านไม่ได้เก็บ original attempt เพื่อ same-key retry หลัง recovery
- ขยาย `supplier-term-recovery.test.tsx` เพิ่ม 9 regressions รวม actual paused/pending reads, batched Edit/Submit, hidden edited snapshot, late response, 401/403 cache/remount และ failed retry
- อัปเดต `TODO.md`, `docs/workflows/catalog-lifecycle.md` และรายงานนี้

คง URL/query key/paging/page schema เดิม, raw numeric draft, immutable body/key, role checks และ explicit full-replacement semantics ไม่เพิ่ม expected-version/ABA guarantee ให้ supplier terms

## 3. Database runtime role และ grants

Source ที่เตรียมไว้ใช้ `stocksense_runtime`: non-owner, NOSUPERUSER, NOBYPASSRLS ไม่มี privileged membership/schema CREATE แยก owner/migration credential ออกจาก API ไม่มี owner fallback และตรวจ runtime role ทุก environment

Migration 15 ให้ `goods_receipt_items` SELECT/INSERT เท่านั้น; UPDATE/DELETE/TRUNCATE/REFERENCES/TRIGGER ถูก revoke; guarded down ปฏิเสธ SQLSTATE 55000; FORCE RLS คงเดิม Source นี้ไม่ได้เปลี่ยนใน milestone นี้ **Actual shared API credential/role ยัง UNVERIFIED**

## 4. Regression results

| Check ที่รันจริง | ผล |
|---|---|
| Initial handoff RED | 8 failed / 15 passed; stale Edit/POST/confirmation และ lost denial เกิดจริง |
| Edited snapshot concealment RED | 1 failed / 23 passed; heading เก่ายังมองเห็นหลัง denial |
| Related supplier suites | PASS 87 tests / 5 files |
| Full `npm test` | PASS 1115 tests / 62 files |
| Typecheck / lint | PASS exit 0 ทั้งคู่ |
| Build | PASS exit 0; Vite chunk >500kB warning เดิมยังอยู่ (entry 662.80kB) |
| Contract drift | PASS artifacts current |
| Contract/inventory/receipt/bundle หลัง build | PASS 18/18; SQL/route source checks เป็น wiring checks เท่านั้น |
| Main-agent scoped source review / diff check | ตรวจ cache/status/generation, original-attempt recovery และ UI locks; diff check exit 0 |
| Go test/startup/receiving/branch/race | BLOCKED Smart App Control ตาม gate เดิม ไม่ retry/bypass |
| Repository Python/Python-supervised browser | BLOCKED Windows Application Control ตาม gate เดิม ไม่ใช้ interpreter ทดแทน |
| Restricted API/PostgreSQL/signed-session acceptance | BLOCKED approved execution/isolated identities/runtime; ไม่ได้รันใน milestone นี้ |
| Docker SQL preflight หลัง web checks | BLOCKED: CLI 29.8.2 เรียกได้ แต่ dockerDesktopLinuxEngine pipe ไม่พบ (exit 1); ไม่ start/restart Docker หรือ services |

คำสั่งจาก root:

```powershell
npm run test --workspace @stocksense/web -- src/features/products/supplier-term-recovery.test.tsx
npm run test --workspace @stocksense/web -- src/features/products/supplier-term-recovery.test.tsx src/features/products/supplier-terms-read.test.tsx src/features/products/supplier-product-choice-read.test.tsx src/features/products/supplier-catalog.test.tsx src/features/products/supplier-choice-search.test.tsx
npm test
npm run typecheck
npm run lint
npm run build
node scripts/generate-contracts.mjs --check
node --test scripts/test_generate_contracts.mjs scripts/test_inventory_read_contract.mjs scripts/test_receipt_read_contract.mjs scripts/test_web_bundle.mjs
git diff --check
```

Evidence: `.local/session-b-terms-handoff/` มี RED/green/full logs, quality/build/contracts logs, source hashes, checks และ Session A integrity record ไม่เขียนทับผล failed ให้กลายเป็น PASS

## 5. Findings สำหรับ Session A

Report SHA-256 ยังตรงเดิม `44E9EDD7CEFAF327797BDB59E0673568B03D0AA04CF001F2538E59155EFA61AD` ไม่เขียนหลักฐาน/DB/runtime ของ Session A

ก่อนปิด P0 ต้องตรวจ actual API runtime credential และ startup guard ผ่าน signed sessions บน isolated DB: authorized receiving/history, no-context/cross-tenant denial, branch restrictions, same-key single audit/outbox, ledger consistency และ forced rollback รวม Go migration runner/race ตาม handoff P0 เดิม

Milestone นี้ให้รับรอง saved read denial ขณะเปิด Edit/Save/late response, explicit retry หลัง remount และ original terms body/key ผ่าน browser/API จริง jsdom tests ไม่แทน application authorization, persistence หรือ atomicity acceptance

Read-only credential/role source follow-up ตรวจ Compose, API/Lambda entrypoints, runtime-role SQL/provisioning และ CI wiring: ยังคงแยก owner/runtime และ guard ทุก real database connection ไม่ได้พบหลักฐานใหม่ที่ปิด A-001/A-002 ได้ การ preflight Docker ล่าสุดเชื่อม Engine ไม่สำเร็จ (`dockerDesktopLinuxEngine` pipe ไม่มี) จึงรัน isolated SQL ใหม่ไม่ได้ รายละเอียด `.local/session-b-terms-handoff/docker-preflight.json` ไม่สรุปว่าบริการ Session A หยุดหรือระบุผู้เปลี่ยนสภาพแวดล้อม ไม่เริ่ม/restart runtime แทนผู้ใช้

## 6. Phase 3 ที่เหลือ

Directory pagination, product/supplier search และ category filtering มี implementation/local evidence แล้ว ยังต้องรับรอง signed-session/Go/PostgreSQL ตามแต่ละ gate ไม่สร้างซ้ำ

Archive/restore/status filtering ยังไม่ implement ต้องมี authoritative archive/version/contracts, downstream active/history/in-flight rules และ migration/concurrency acceptance ตาม `docs/workflows/catalog-archive-readiness.md` P0/Phase 3 ยังไม่เสร็จ

## 7. Milestone ถัดไป

ลำดับแรกยังเป็น restricted-runtime P0 acceptance เมื่อมี approved execution/isolated identities; ระหว่างนี้ตรวจ remaining catalog integration gaps โดยยืนยัน defect ก่อนแก้ ไม่เริ่ม archive-only UI ที่ไม่มี authoritative backend และไม่เปลี่ยน shared runtime เพื่อหลบ acceptance gate
