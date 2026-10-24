# Session B — Catalog Archive/Restore และ P0 Checkpoint

วันที่ 2026-10-22; Session A report hash ที่ตรวจซ้ำคือ `44E9EDD7CEFAF327797BDB59E0673568B03D0AA04CF001F2538E59155EFA61AD`.

สถานะ milestone นี้คือ **IMPLEMENTED LOCALLY / P0 และ runtime acceptance ยัง BLOCKED**. ไม่เปลี่ยนฐานข้อมูล บริการ fixture, shared runtime, secrets หรือหลักฐานของ Session A และไม่ได้ commit/push/deploy.

## 1. P0 findings และ root causes

- **A-001 HIGH:** API path เดิมสามารถรับ owner/bootstrap PostgreSQL URL เป็น fallback และตรวจ runtime role เฉพาะ production จึงเปิดทางให้ superuser/BYPASSRLS ข้าม FORCE RLS ได้ใน development/shared configuration.
- **A-002 HIGH:** `goods_receipt_items` ถูกสร้างใน migration 12 แต่ role provisioning ไม่มี `SELECT, INSERT` อย่างชัดเจน; superuser ทำให้ defect นี้ถูกซ่อน.
- Root cause ยังไม่ถือว่าถูกปิดใน shared runtime เพราะยังไม่มีการยืนยันด้วย restricted API credential, Cognito identity และฐาน PostgreSQL ที่แยกสำหรับ Session B.

## 2. Security fixes implemented

Source fixes ที่มีอยู่และยังคงอยู่:

- API/Lambda startup ตรวจ `current_user` และ `session_user` ทุก environment และ reject superuser, `BYPASSRLS`, privileged membership, ownership หรือ schema `CREATE`.
- Compose/config แยก `DATABASE_URL` ของ API (`stocksense_runtime`) จาก `MIGRATION_DATABASE_URL`; migration secret ไม่ถูกส่งเข้า API และไม่มี owner fallback.
- `infra/local/runtime-role.sql` กำหนด `LOGIN, NOINHERIT, NOSUPERUSER, NOBYPASSRLS, NOCREATEDB, NOCREATEROLE, NOREPLICATION` และให้ `goods_receipt_items` เฉพาะ `SELECT, INSERT`; `UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER` ถูก revoke.
- Migration 15 เป็น forward-only repair สำหรับ role ที่ provision แล้ว; FORCE RLS และ tenant policies เดิมไม่ถูกปิดหรือผ่อน.
- เพิ่ม migration 16 สำหรับ lifecycle โดยไม่แก้ RLS: archive เป็น soft state, restore รักษา UUID/unique identity, down migration ปฏิเสธการลบ lifecycle evidence ด้วย SQLSTATE 55000.

## 3. Database runtime role และ grants

Runtime ที่ตั้งใจใช้คือ `stocksense_runtime` แบบ non-owner/NOSUPERUSER/NOBYPASSRLS. Migration/provisioning ใช้ owner credential ใน process แยก. `goods_receipt_items` มี `SELECT, INSERT` เท่านั้นตาม role script และ migration 15. **Actual shared API runtime role ยัง UNVERIFIED**; ห้ามนำ source evidence นี้ไปปิด A-001/A-002 บน Session A.

## 4. Catalog lifecycle ที่ implement

- `000016_catalog_lifecycle.up.sql` เพิ่ม `archived_at`, `lifecycle_version` และ status indexes ให้ products/suppliers; down migration ปฏิเสธ rollback เมื่อมี transition evidence.
- เพิ่ม `POST /products/{id}/archive|restore` และ supplier equivalents. ทุก transition ต้องมี `expected_version`, lock row, increment version ครั้งเดียว, reject stale/duplicate target และผ่าน actor/body/role/branch-scoped idempotency, audit, outbox transaction wrapper เดิม.
- Directory รองรับ `status=active|archived|all` โดย default เป็น active และกรองก่อน pagination/search/category. Detail และ historical reads ยังอ่าน archived identity ได้.
- Active guards ครอบคลุม identity/metadata/terms edits, purchase create/revise, transfer/replenishment creation, forecast creation และ simulation product eligibility; planning ตัด archived product/supplier sources. Existing submit/approve/release/dispatch ยังใช้กติกาเดิมและต้องกำหนด acceptance หลัง archive ให้ชัดเจน. Stock/ledger/receipt/history reads และ sales import ยังคงใช้ archived UUID ได้; sales SKU index เลือก `status=all`.
- Frontend แสดง status และ archive/restore recovery action พร้อม current authority/read-readiness checks, expected version, immutable same-key retry, denial quarantine และ response identity/version validation. Retry เก็บ action/subject/body/key เดิมแม้ row ปัจจุบันเปลี่ยนสถานะ; late response หลังเปลี่ยน actor หรืออ่าน directory ไม่ได้จะไม่ล้าง attempt.
- แก้ cached role เปลี่ยนเป็น viewer แล้วปุ่มไม่หาย และ explicit access refresh ตัดชื่อ/id ของ membership ออกจาก shared `/me` snapshot; regression RED 2 failed / 8 passed แล้ว GREEN 10 passed. Directory ไม่แสดง row ที่ผิด status รวมถึง raw shared-cache replacement.
- ปรับ SQL verifier ให้ bind `status='active'` ก่อน limit/offset ตาม production SQL ปัจจุบัน; offline regression RED 2 failed แล้ว GREEN 2 passed. ผลนี้ไม่ใช่ SQL execution.

## 5. Regression/test results

ผ่านจริง:

- `npm test`: **1,187 passed / 66 files**.
- Focused directory/lifecycle/import tests: **65 passed / 3 files**.
- `npm run lint`, `npm run typecheck`, `npm run build`: **PASS**.
- `node --test scripts/test_generate_contracts.mjs scripts/test_inventory_read_contract.mjs scripts/test_receipt_read_contract.mjs scripts/test_web_bundle.mjs`: **18 passed**.
- `node scripts/generate-contracts.mjs --check`, `git diff --check`: **PASS**.
- `go build ./...`, `go vet ./...`: **PASS**.
- Focused Go catalog/parser/authentication checks: **6 PASS / 3 SKIP** (สอง application lifecycle integration cases และหนึ่ง migration down-guard case).
- การรัน uncached `go test ./... -count=1 -v` ก่อนหน้าใน milestone นี้รันได้บางส่วน แต่จบ **BLOCKED** เมื่อ Application Control บล็อก `internal/modules/purchasing/purchasing.test.exe`; integration cases ส่วนใหญ่ SKIP เพราะ `STOCKSENSE_TEST_DATABASE_URL` ไม่ตั้งค่า. ไม่ retry executable ที่ถูกบล็อก.
- `go test -race ./...`: **BLOCKED**; ปิด cgo แล้ว Go ปฏิเสธ `-race`, เปิด cgo แล้วไม่มี `gcc` และ package execution ยังติด Application Control.
- Python environment/verification/SQL-parameter unit tests: **50 passed**.

ยัง BLOCKED/SKIPPED และห้ามอ้าง PASS:

- archive/restore full-handler PostgreSQL tests, migration 16 rollback guard, restricted role/RLS, authenticated receiving, cross-tenant/branch denial, concurrency, audit/outbox atomicity, stock ledger rollback และ signed Cognito API checks: ไม่มี `STOCKSENSE_TEST_DATABASE_URL`/runtime identity.
- isolated SQL verifier และ browser/supervisor acceptance: `docker` ไม่อยู่ใน PATH; installed client ที่ `%LOCALAPPDATA%/Programs/DockerDesktop/resources/bin/docker.exe` ต้องอ่านนอก filesystem sandbox และตรวจแบบ read-only แล้วพบ `dockerDesktopLinuxEngine` pipe ไม่มีอยู่. ไม่เริ่ม/restart Engine หรือ shared services. Test/runtime database URLs ไม่ตั้งค่า; ไม่เปลี่ยน policy และไม่ใช้ Session A database.

คำสั่งที่รันผ่านจริงจาก root (Go ใช้ cwd `services/api`, project-local `GOCACHE`):

```powershell
npm test
npm run test --workspace @stocksense/web -- --run src/features/products/catalog-directory.test.tsx src/features/products/catalog-lifecycle-recovery.test.tsx src/features/imports/product-references.test.ts
npm run lint
npm run typecheck
npm run build
node --test scripts/test_generate_contracts.mjs scripts/test_inventory_read_contract.mjs scripts/test_receipt_read_contract.mjs scripts/test_web_bundle.mjs
node scripts/generate-contracts.mjs --check
& services/ai-worker/.venv/Scripts/python.exe -m unittest scripts.test_environment scripts.test_verify_local scripts.test_verify_database_security
# cwd services/api
$env:GOCACHE='D:\!Project\StockSense-NTT\.local\go-build'
go test ./internal/application ./internal/platform/database -run 'TestCatalogLifecycle|TestCatalogStatus|TestProductCategoryFilterRejects|TestSupplierSearchRejects|TestSupplierDirectoryStatus' -count=1 -v
go build ./...
go vet ./...
```

Logs รอบสุดท้ายอยู่ใน `.local/verify/session-b-catalog-lifecycle-final/`: web-tests, contracts, go-focused, lint, typecheck และ build. Python 50 tests มีผลใน tool execution ของ milestone นี้; ไม่อ้างว่ามี raw Python log ใน directory ดังกล่าว. Build ผ่านพร้อมคำเตือน chunk >500kB ที่ยังมีอยู่. Manifest `source-sha256.json` ผูกไฟล์ executable/migration/contract สำคัญกับ snapshot นี้; ผล historical security SQL 72 checks ต่อ scenario อยู่ใน checkpoint P0 เดิมและไม่ได้รันซ้ำรอบนี้.

## 6. Findings สำหรับ Session A

Session A ควรตรวจ source และ migration hashes แยกจาก runtime evidence, provision `stocksense_runtime` ใน disposable database หลัง migration 15/16, ตรวจ `current_user/session_user`, FORCE RLS, grants และ audit/outbox ผ่าน actual restricted login. จากนั้นรัน lifecycle matrix: own-tenant archive/restore, stale/concurrent version, same-key replay after later transition, viewer/foreign denial, archived detail/list/search/status, historical import, new-write active guards, receiving/ledger/rollback. ห้ามใช้ owner connection เป็น API runtime และห้ามแตะ fixture/evidence ของ Session A.

หลัง approved Docker Engine พร้อม สามารถรัน SQL-only security scenarios จาก root โดยระบุ installed client ผ่าน `--docker` หากจำเป็น; script สร้างเฉพาะ disposable container ไม่มี shared volume/host port และไม่รับ URL ของฐานเดิม:

```powershell
& services/ai-worker/.venv/Scripts/python.exe scripts/verify_database_security.py --scenario fresh --output .local/verify/session-b-catalog-lifecycle-final/sql-fresh.json
& services/ai-worker/.venv/Scripts/python.exe scripts/verify_database_security.py --scenario upgrade --output .local/verify/session-b-catalog-lifecycle-final/sql-upgrade.json
& services/ai-worker/.venv/Scripts/python.exe scripts/verify_database_security.py --check catalog-category --output .local/verify/session-b-catalog-lifecycle-final/sql-category.json
& services/ai-worker/.venv/Scripts/python.exe scripts/verify_database_security.py --check catalog-search --output .local/verify/session-b-catalog-lifecycle-final/sql-search.json
```

คำสั่งเหล่านี้ **ยังไม่ได้ execute SQL ในรอบนี้**. บน approved Go host ให้ตั้ง explicit isolated `STOCKSENSE_TEST_DATABASE_URL` ผ่านช่องทาง private แล้วรัน focused command ข้างต้นเพื่อให้ 3 SKIP cases execute จริง รวมถึง startup/runtime-role/receiving tests ตาม P0 checkpoint และ full `go test -race ./... -count=1`. SQL helper ไม่ทดแทน actual migration runner/version/dirty-state หรือ signed Cognito HTTP/RBAC acceptance.

## 7. Remaining Phase 3 และ next milestone

เหลือการยืนยัน runtime ของ catalog create/edit/search/filter/pagination/archive/restore, migration 16 และ downstream acceptance; Phase 3 ยัง **IN_PROGRESS**. ต้องกำหนดและทดสอบ existing draft submit/approval/release/dispatch หลัง archive โดยแยกจาก already-released/in-transit receiving และ reserved confirm/cancel. งานถัดไปคือ **P0 restricted-runtime acceptance** บน isolated PostgreSQL พร้อม designated signed identities; งาน source ที่ทำต่อได้คือ downstream lifecycle policy/acceptance matrix โดยไม่ประกาศ P0 หรือ Phase 3 completed.

## ไฟล์ของ milestone

- Backend/migration: `services/api/internal/application/{catalog.go,catalog_lifecycle.go,catalog_lifecycle_test.go,product_directory.go,product_directory_test.go,supplier_directory.go,supplier_directory_test.go,catalog_metadata.go,product_management.go,supplier_management.go,supplier_catalog.go,purchasing.go,transfers.go,replenishment.go,intelligence.go,planning.go,simulation.go}`, `services/api/internal/platform/database/catalog_lifecycle_migration_test.go`, migrations `000016_catalog_lifecycle.{up,down}.sql`.
- Frontend: `apps/web/src/features/products/{catalog-directory.tsx,catalog-directory.test.tsx,catalog-lifecycle-recovery.tsx,catalog-lifecycle-recovery.test.tsx,product-maintenance.tsx,supplier-details.tsx}`, historical SKU references/test ใน `features/imports`, และ `apps/web/src/i18n/operations.th.json`. มีการแก้เดิมของ milestones อื่นปะปนอยู่ใน working tree; ไม่ถือว่าทุก diff ในไฟล์เหล่านี้เป็นงานรอบนี้.
- Contracts/verifier: `packages/contracts/openapi.json`, `scripts/{generate-contracts.mjs,test_generate_contracts.mjs,verify_database_security.py,test_verify_database_security.py}`, `docs/swagger.{json,yaml}`.
- Tracking/evidence: `TODO.md`, `docs/workflows/{catalog-lifecycle.md,catalog-archive-readiness.md}` และรายงานนี้. Source P0 role/startup/config/migration 15 ที่ตรวจอ้างอิงอยู่ใน checkpoint เดิม; รอบนี้คงไว้และไม่แก้ shared runtime.
