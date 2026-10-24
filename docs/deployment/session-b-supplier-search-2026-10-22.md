# Session B — Supplier Directory Search

วันที่ 2026-10-22; baseline `310fbbd4c67a14ce66c124bd316331a00b386ea7` พร้อมงานก่อนหน้าที่ยังไม่ commit. **IMPLEMENTED / SQL AND FRONTEND VERIFIED; FULL API ACCEPTANCE BLOCKED. Phase 3 IN_PROGRESS; P0 NOT RESOLVED.**

## ขอบเขตที่เพิ่ม

API `/suppliers` เดิมไม่อ่าน search parameter จึงเพิ่ม handler helper สำหรับ optional `search` ที่ค้นชื่อบน PostgreSQL ก่อน limit/offset เรียง `name,id` เช่นเดิม ใช้ parameterized `strpos(lower(name),lower($2))` เพื่อค้น substring แบบ literal ไม่สนตัวพิมพ์ตาม database lowercase rules `%`, `_`, backslash และ quote ไม่มี wildcard/SQL syntax effects

ตรวจ query ด้วย `url.ParseQuery`: search ได้ค่าเดียว, trim Unicode whitespace, ไม่เกิน 200 Unicode codepoints, ปฏิเสธ invalid UTF-8/NUL/malformed encoding ด้วย 422; ไม่ส่ง raw input ใน error ไม่มี search/empty/whitespace-only หมายถึงรายการทั้งหมดในองค์กรที่ได้รับอนุญาต

Catalog Directory มี search/clear, ส่งเฉพาะเมื่อ submit, reset หน้าแรกเมื่อเปลี่ยนคำค้น, คงคำค้นระหว่าง pagination/refresh/locale และ reset เมื่อเปลี่ยน tenant แต่ละ search เป็น query key แยกพร้อม cancellation/tenant-row validation/error concealment เดิม ไม่มี placeholder rows หรือ client-only filtering ผู้ใช้ viewer อ่านได้ตาม read permission เดิม คง paginated supplier selectors เดิม

ใช้ `session.list` ภายใต้ route transaction/membership/tenant context เดิม ไม่แก้ grants, RLS, business mutations, same-key retries, audit/outbox หรือ stock ไม่ต้องมี migration สำหรับ read-only query นี้

OpenAPI source Suppliers operation ระบุ semantics/bounds/paging/error และ Supplier schema อย่างชัดเจน generator ใช้ operation จาก source โดยไม่เขียนทับเป็น generic unfiltered list พร้อม regenerate Swagger JSON/YAML

## ผลตรวจที่รันจริง

| Check / คำสั่ง | ผลและขอบเขต |
| --- | --- |
| New directory tests ก่อนแก้ | RED: ไม่มี search control; `.local/session-b-supplier-search/web-red.log` |
| Baseline SQL query เดิม | RED: case-insensitive search ไม่กรอง เพราะ query ไม่รับ term; `.local/session-b-supplier-search/sql-red.json` ยืนยัน cleanup สำเร็จ |
| `npm run test --workspace @stocksense/web -- src/features/products/catalog-directory.test.tsx --reporter=dot` | PASS 26 รวม 5 supplier-search regressions |
| `npm test` | PASS 780 tests / 49 files; `.local/session-b-supplier-search/web-full.log` |
| `npm run typecheck`, `npm run lint` | PASS exit 0 |
| `node scripts/generate-contracts.mjs --check` | PASS artifacts current |
| `node --test scripts/test_generate_contracts.mjs scripts/test_inventory_read_contract.mjs scripts/test_receipt_read_contract.mjs scripts/test_web_bundle.mjs` | PASS 17; `contracts.log` |
| `go -C services/api build ./...`, `go -C services/api vet ./...` with project-local GOCACHE | PASS exit 0; ไม่ใช่ executed Go tests |
| `& services/ai-worker/.venv/Scripts/python.exe -m unittest scripts.test_environment scripts.test_verify_local` | PASS 48; `python.log` |
| `verify_local.py web-ui` สำหรับ directory/create/edit | PASS build และ 8 Chromium cases ที่ 1280/390px พร้อม cleanup; intercepted API เท่านั้น |
| Supplier SQL verifier | PASS 34 checks รวม migration/provisioning และ 15 supplier checks บน restricted PostgreSQL login; `sql-final.json`, `owned_container_stopped=true` |
| Go parser/full handler/read-role/branch/revocation/race regressions | BLOCKED Smart App Control; เพิ่ม source tests แล้วแต่ไม่ execute หรือเปลี่ยน execution environment เพื่อหลบ policy |
| Signed Cognito sessions, shared restricted runtime/P0 rollout | BLOCKED / NOT EXECUTED; ต้อง designated identities และ coordinated replacement |

Browser command ที่รันจริง:

```powershell
& services/ai-worker/.venv/Scripts/python.exe scripts/verify_local.py web-ui --spec catalog-directory.spec.ts --spec catalog-create.spec.ts --spec catalog-edit.spec.ts --timeout 60 --build-timeout 60 --ready-timeout 15
```

หลักฐาน final browser/build: `.local/verify/20261022T133155-738910c6/` รวม `evidence.json`, `playwright.stdout.log` และ `supplier-search.png` desktop/mobile ตรวจ screenshot มือถือแล้ว ไม่มี page overflow, controls อ่านและกดได้ ตารางเลื่อนแนวนอนได้ build มี Vite chunk warning >500 kB ไม่ใช่ runtime performance acceptance

SQL command ที่รันจริง (sandbox อนุมัติ installed Docker CLI/Engine; ใช้ existing image, ไม่ pull):

```powershell
& services/ai-worker/.venv/Scripts/python.exe scripts/verify_database_security.py --check catalog-search --output .local/session-b-supplier-search/sql-final.json
```

verifier ดึง static production SQL จริงจาก `supplier_directory.go` แล้ว PREPARE/EXECUTE บน DB แยก ไม่เขียน SQL จำลองที่อาจต่างจาก production เก็บ source/SQL hashes ใช้ fixture สอง tenant, ชื่อซ้ำ, ภาษาไทย, wildcard literals/quote, no-context/foreign-context และตรวจไม่เปลี่ยน stock/ledger/audit/outbox ทุก container ของงานนี้ยืนยันหยุดแล้ว ไม่มี network/host port/shared volume ระหว่างเตรียม fixture พบ Windows text encoding และ required lead_time_days จึงแก้ verifier/fixture ก่อนนับ RED ของ feature; ข้อผิดพลาด fixture ไม่ใช่ application defects

## ไฟล์และ handoff

Independent read-only code review ตรวจ supplier API/parser/query, directory data flow, contracts/generator และ SQL verifier แล้ว **ไม่พบ findings**; ไม่รันทดสอบเพิ่มและไม่รับรอง Go runtime ที่ยัง BLOCKED

- Backend: `services/api/internal/application/supplier_directory.{go,test.go}`, `catalog.go` เฉพาะ GET suppliers
- Frontend: `catalog-directory.{tsx,css,test.tsx}`, `common.th.json`, `catalog-directory.spec.ts`
- Contracts/evidence: `packages/contracts/openapi.json`, generated Swagger JSON/YAML, `scripts/generate-contracts.mjs`, `scripts/test_generate_contracts.mjs`, `scripts/verify_database_security.py`, lifecycle register และ TODO

Session A ตรวจ source/SQL hashes และรัน verifier ซ้ำไป output directory ของตนได้ โดย script ไม่รับ existing DB URL เมื่อ approved Go execution พร้อม ให้รัน `TestSupplierSearchRejectsAmbiguousOrInvalidInput`, `TestSupplierDirectorySearchPagesLiteralNamesAndTenantScope`, `TestSupplierSearchPreservesReadRolesBranchScopeAndDeniesForeignOrganization` บน migrated isolated database และ signed-provider/restricted-runtime acceptance แยก ต้องยืนยัน read roles/branch-restricted organization-wide catalog semantics, membership revocation, cross-tenant denial และ request validation ที่ handler จริง ผล SQL/interception ไม่รับรองเรื่องเหล่านี้

ไม่แก้ Session A database/services/evidence/fixtures, private `.env`, host policy ไม่มี commit/push/deploy AWS เป้าหมาย Phase 0–16 ยังไม่ครบ งานถัดไปที่เลือก: Product Category Filtering บน API/Directory ตาม category state ที่มีอยู่ โดยคง status filtering/archive/restore รอ lifecycle/downstream rules ที่ชัดเจน
