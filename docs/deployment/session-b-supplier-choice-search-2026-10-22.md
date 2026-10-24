# Session B — Supplier Catalog choice search

วันที่ 2026-10-22; **IMPLEMENTED / LOCAL FRONTEND VERIFIED**. P0 และ Phase 3 ยังไม่เสร็จ ไม่มีการเปลี่ยน Session A runtime/database/evidence หรือ private `.env` และไม่มี commit/push/deploy

## งานที่เพิ่ม

- เชื่อมค้นหาชื่อผู้จำหน่ายกับ `GET /suppliers?search=...` เดิมใน Supplier Catalog chooser โดยคง pagination เดิม ไม่กรองเฉพาะข้อมูลใน cache
- ส่งคำค้นหาเมื่อกดค้นหาเท่านั้น; trim, จำกัด 200 Unicode code points และ URL-encode สัญลักษณ์ตาม literal server search เดิม
- แยก query ตาม tenant/คำค้นหา และเริ่มหน้าแรกเมื่อเปลี่ยนหรือล้างคำค้นหา; searched-choice queries ไม่เก็บหน้าที่ไม่มี observer เพื่อไม่คืน pagination เก่าเมื่อกลับคำเดิม
- เก็บ snapshot ของผู้จำหน่ายที่เลือกเป็น saved option เมื่ออยู่นอกผลค้นหา รักษา supplier ID, ร่าง supplier details/terms และ immutable attempt/body/key; ผู้ใช้ยังล้าง selection ได้ชัดเจน
- ยกเลิก read ที่ถูกแทนที่ เปลี่ยน tenant แล้วล้าง search/selection และสลับภาษาโดยไม่เปลี่ยนคำค้นหา
- หลัง 401/403 ซ่อนชื่อใน choices รวม saved option และปิดเลือกจน explicit retry สำเร็จ การเปลี่ยนคำค้นหาไม่ล้าง quarantine นี้

## ไฟล์ใน milestone นี้

- `apps/web/src/features/reference-selects.tsx`
- `apps/web/src/features/products/supplier-catalog.tsx` (ส่วน chooser search)
- `apps/web/src/features/products/supplier-choice-search.test.tsx`
- `apps/web/src/i18n/common.th.json`
- `TODO.md`, `docs/workflows/catalog-lifecycle.md`, รายงานนี้

ไฟล์บางส่วนมีงานจาก milestone ก่อนหน้าอยู่แล้ว ไม่ได้แทนที่หรือล้างงานเหล่านั้น Generic reference schema ตรวจ display shape เท่านั้น ไม่ได้รับรอง UUID/tenant authorization; Go/RLS ยังคงเป็นผู้บังคับสิทธิ์

## ผลตรวจจริง

หลักฐาน: `.local/session-b-supplier-choice-search/` และ `source-hashes.json`

| Check | ผล |
| --- | --- |
| New regressions ก่อน implementation | RED 8 เคส เพราะยังไม่มี search controls |
| Focused chooser/reference/catalog/terms regressions | PASS 73 |
| `npm test` | PASS 846 / 52 files (`web-full-rerun.log`) |
| `npm run typecheck` / `npm run lint` / `npm run build` | PASS; Vite ยังแจ้ง chunk >500 kB เดิม |
| `node scripts/generate-contracts.mjs --check` | PASS current |
| `node --test scripts/test_generate_contracts.mjs scripts/test_inventory_read_contract.mjs scripts/test_receipt_read_contract.mjs scripts/test_web_bundle.mjs` | PASS 18; receipt checks เป็น source wiring ไม่ใช่ authenticated API acceptance |
| Independent review | ไม่พบ defect ในขอบเขต static chooser search; reviewer ไม่ได้รันทดสอบหรือรับรอง backend |
| Browser/Python regression | BLOCKED จาก Windows Application Control ของ repository Python supervisor; ไม่ลองซ้ำหรือสลับ interpreter เพื่อหลบ policy |
| Go runtime/race/signed-session acceptance | BLOCKED จาก Smart App Control/approved execution และ designated identities; ไม่มี Go/backend changes ใน milestone นี้ |

การรัน full suite ครั้งแรก timeout ที่ tool deadline 20 วินาที (`web-full.log`); ไม่นับเป็น PASS รันใหม่ด้วย deadline 60 วินาทีสำเร็จ 846 เคสใน 22.77 วินาที ไม่มี assertion failures ใน final suite

## ส่งต่อ Session A

ตรวจ source hashes แล้วรันคำสั่งข้างต้นซ้ำใน approved environment ใช้ signed identity และฐานข้อมูลแยกที่เชื่อมด้วย restricted role: ค้นหา Unicode/สัญลักษณ์, load more, เลือก supplier ที่อยู่นอกผลค้นหา, ร่าง details/terms, retry ด้วย body/key เดิม, 401/403 และ tenant switch ตรวจ ledger/audit/outbox ด้วย Go acceptance เดิมตาม P0 handoff ไม่ใช้ interception หรือ web tests เป็นหลักฐานแทน

P0 handoff: `docs/deployment/session-b-database-security-2026-10-22.md`; หลักฐานเดิม SQL fresh/upgrade 72 checks ต่อ scenario และ pinned comparison 8 checks ยังไม่ปิด actual restricted-runtime/receiving/branch/race acceptance

## งานถัดไป

ตรวจ catalog detail read boundary ซึ่งยังเชื่อ typed response และอาจแสดง cached detail ร่วมกับ read error ก่อนพิจารณา lifecycle ถัดไป Archive/restore/status filtering ยังต้องออกแบบ backend/downstream rules และฐานข้อมูลแยกเพื่อรับรอง; ไม่เพิ่ม browser-only archive state
