# Session B — Archived Product Metadata Recovery

วันที่ 2026-10-22; **COMPLETED_LOCAL เฉพาะ frontend**. P0 และ Phase 3 ยังไม่ผ่าน runtime acceptance.

## Findings และการแก้ไข

Category assignment และ barcode/unit creation ยังยอมเริ่มคำสั่งใหม่หลัง archive ใน UI แม้ backend มี active guard แล้ว. Parent อาจส่ง active product row จาก list ที่เก่ากว่า detail จึงใช้ prop เพียงอย่างเดียวไม่ได้.

- ใช้ validated live `product` detail cache สำหรับ active eligibility ของคำสั่งใหม่ แยกจาก historical read readiness และ current permission.
- ตรวจที่ submit ก่อนสร้าง attempt และที่ queued mutation ก่อนส่ง HTTP; metadata creation ตรวจที่ send อีกชั้นด้วย.
- ล็อก input/save หลัง archive โดยรักษา unsent draft ผ่าน restore. ไม่เปลี่ยน stock, quantities หรือ pricing.
- Original uncertain category/barcode/unit attempt ยัง retry ด้วย body/key เดิมได้หลัง archive และ remount; read/role/denial gates เดิมยังใช้. Category replay ใช้ lifecycle-version cache protection เดิม.
- ไม่มี backend/contract/migration changes ใน checkpoint นี้.

## Modified files

- `apps/web/src/features/products/product-metadata.tsx` — live detail start eligibility ส่งให้ nested commands.
- `product-category-assignment.tsx` — แยก canStart/canSubmit และ disable new controls.
- `product-metadata-creation.tsx` — active checks สำหรับ new attempt และ queued send; original retry ใช้ readiness เดิม.
- `catalog-archived-metadata-recovery.test.tsx` — 15 integration-style UI regressions โดย mock HTTP boundary เท่านั้น.
- `TODO.md`, `docs/workflows/catalog-archive-readiness.md`, รายงานนี้ — ขอบเขตหลักฐาน/งานคงเหลือ.

## ผลทดสอบและคำสั่ง

รันจาก repository root:

| Command / check | ผลจริง |
| --- | --- |
| `npm run test --workspace @stocksense/web -- --run src/features/products/catalog-archived-metadata-recovery.test.tsx` ก่อนแก้ | **13 FAIL / 2 PASS**; new commands ส่ง HTTP หลัง archive และ save controls ยัง enabled |
| คำสั่งเดียวกันหลังแก้ | **15 PASS** |
| เพิ่ม `product-metadata-creation.test.tsx product-category-assignment.test.tsx product-metadata-read.test.tsx product-metadata-selection.test.tsx` ภายใต้ directory เดียวกัน | **130 PASS / 5 files** |
| `npm test` | **1,212 PASS / 68 files** |
| `npm run typecheck`, `npm run lint`, `npm run build` | **PASS**; build มี existing chunk >500kB warning |
| `node --test scripts/test_generate_contracts.mjs scripts/test_inventory_read_contract.mjs scripts/test_receipt_read_contract.mjs scripts/test_web_bundle.mjs` | **18 PASS** |
| `node scripts/generate-contracts.mjs --check` | **PASS** |
| `git diff --check` | **PASS** |
| Restricted Go/API/PostgreSQL / signed-session / receiving / branch / ledger / rollback | **BLOCKED / ไม่ได้รันใน frontend checkpoint นี้** |

Raw focused/full/typecheck/lint/build/contract logs และ source hashes: `.local/verify/session-b-archived-metadata/`. RED log: `.local/verify/session-b-archived-metadata-red.log`. ไม่แก้หลักฐาน milestones ก่อนหรือ Session A.

## P0 และ Session A handoff

Root causes A-001/A-002 และ source/SQL fixes อยู่ที่ `session-b-database-security-2026-10-22.md`: owner/bootstrap fallback และ development startup guard ที่ไม่บังคับ ทำให้ privileged runtime ถูกยอมรับ; receipt lines ขาด runtime grants. Source ตั้งใจใช้ non-owner `stocksense_runtime` NOSUPERUSER/NOBYPASSRLS พร้อม credential separation, startup role checks ทุก environment และ migration 15 ให้ SELECT/INSERT บน `goods_receipt_items`; FORCE RLS ไม่เปลี่ยน. **Actual API runtime acceptance ยัง UNVERIFIED/P0 OPEN**.

Recheck: isolated test/runtime URL variables ยัง unset; Session A report SHA256 ยังคง `44E9EDD7CEFAF327797BDB59E0673568B03D0AA04CF001F2538E59155EFA61AD`. ตามหลักฐานก่อนหน้า Docker client ติดตั้งแล้วแต่ Engine pipe ไม่พร้อม; full uncached Go suite ถูก Application Control บล็อกที่ purchasing executable และ race มี compiler/cgo gate. ไม่รัน executable ที่ถูกบล็อกซ้ำหรือ start shared Engine.

Session A ต้องทดสอบบน restricted isolated API: (1) archive แล้ว new metadata command ถูกปฏิเสธโดยไม่มี resource/audit/outbox เพิ่ม (2) original committed key หลัง response uncertainty และ later archive replay ได้ผลเดิมเพียงครั้งเดียว (3) key ที่ยังไม่ commit ต้องผ่าน server active guard (4) changed role/tenant/branch ถูกปฏิเสธ (5) historical reads และ stock/order snapshots คงเดิม (6) rollback และ ledger consistency ผ่านจริง. UI tests ไม่แทนหลักฐานเหล่านี้.

## Remaining work / next milestone

Supplier-term UI ยังต้องตรวจ active supplier/product แบบ live สำหรับคำสั่งใหม่ โดยรักษา original retry และ historical terms. Existing document submit/approve/release/dispatch หลัง archive ยังต้อง settle policy/acceptance; P0 restricted-runtime receiving/tenant/branch/ledger/rollback และ lifecycle migration/concurrency acceptance ยัง BLOCKED. ไม่ประกาศ Phase 3 completed.
