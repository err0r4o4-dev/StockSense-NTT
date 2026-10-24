# Session B — P0 Database Security Checkpoint

วันที่ 2026-10-22; baseline `2a2db16e4ff262ceb7e876431f0204b7a3ee3a7c`.

**สถานะ: IMPLEMENTED / SQL VERIFIED / P0 NOT RESOLVED.** แก้ source และตรวจ SQL บน PostgreSQL 16 แยกสำเร็จ แต่ Go startup/receiving/branch RBAC/race และ actual API runtime role ยังไม่ได้รับรอง ไม่เปลี่ยนฐานข้อมูล บริการ fixtures หรือหลักฐานของ Session A ไม่แก้ private `.env` ไม่ commit/push/deploy

## 1. P0 findings และสาเหตุ

อ้างอิง `.local/verify/session-a/REPORT.th.md` ซึ่งตรวจ runtime เดิมจาก snapshot ของ Session A; ผลเดิมยังคงอยู่ ไม่มีการเขียนทับ

- **A-001 HIGH:** `docker-compose.yml` ให้ API ใช้ owner/bootstrap URL เป็น fallback และ `server.New` เรียก `ValidateRuntimeRole` เฉพาะ production จึงยอมให้ development API ใช้ superuser/BYPASSRLS ข้าม FORCE RLS ได้ Session A พิสูจน์ด้วย READ ONLY ว่าไม่มี tenant context แต่เห็น products 3 tenants ผลนี้เป็น DB isolation defect ไม่ใช่หลักฐาน anonymous HTTP exploit
- **A-002 HIGH:** migration 12 สร้าง `goods_receipt_items` แต่ role provisioning/grant list ไม่เพิ่ม SELECT/INSERT การใช้ superuser ซ่อน defect ที่ทำให้ receipt history และ purchase/transfer receiving ของ restricted role ใช้งานไม่ได้
- Reproduction ของ Session B ก่อนแก้: restricted receipt read ล้มเหลวที่ safety assertion หลัง SQL call; configuration unit tests ใหม่ล้มเหลว 2 กรณี และ Compose regression ล้มเหลว 1 กรณี หลักฐาน baseline อยู่ใน `.local/verify/session-b-security/` และ final pinned comparison ด้านล่าง

## 2. Security fixes

- API ตรวจ role ทุก environment เมื่อมี database pool ก่อนสร้าง session store/router รวมถึง API และ Lambda entrypoints เดิม ไม่มี opt-out สำหรับ development
- ตรวจทั้ง `current_user` และ `session_user`, superuser/BYPASSRLS, CREATEDB/CREATEROLE/REPLICATION, public schema CREATE, ownership และ membership ใน privileged/owner roles รวม NOINHERIT ซึ่งยัง SET ROLE ได้ การใช้ privileged login แล้ว SET ROLE ไป restricted role ถูกปฏิเสธ
- Compose บังคับ runtime `DATABASE_URL` และแยก `MIGRATION_DATABASE_URL` โดยไม่มี owner fallback; ไม่ส่ง migration secret เข้า API ส่วน `cmd/migrate` ยังคงอ่าน `DATABASE_URL` ใน process แยกที่ Compose map จาก migration setting
- helper สำหรับ config ใหม่สร้าง runtime password แยกจาก owner และใช้ `stocksense_runtime` สำหรับ native API หาก root config เก่าขาด runtime password จะไม่คัดลอก owner credential ไป native API; existing files ถูก preserve
- role script เพิ่ม SELECT/INSERT บน receipt lines, ปฏิเสธ UPDATE/DELETE/TRUNCATE/REFERENCES/TRIGGER, รับ password ผ่าน environment และ default migration role เป็น owner ที่เชื่อมต่อจริง
- migration **15** ซ่อม role ที่ provision แล้วแบบ forward-only; ถ้ายังไม่มี role ให้ role script provision หลัง migration ตามปกติ ไม่แก้ migration เก่า และไม่เปลี่ยน RLS/policies/FKs
- down migration 15 ปฏิเสธด้วย SQLSTATE **55000** เพื่อไม่คืน broken grants; ไม่ทดลอง downgrade กับ shared DB และไม่ force migration version/dirty state
- เพิ่ม Go regressions สำหรับ startup role guard และขยาย restricted-role workflow ไปถึง purchase/transfer receiving, receipt history, same-key replay, branch/tenant denial, over-receipt rollback และ ledger reconciliation ตัว tests ยัง BLOCKED ด้าน execution
- BFF fixture source/CI ใช้ `STOCKSENSE_E2E_RUNTIME_DATABASE_URL` แยก owner setup URL พร้อม provision role ใน job-only database; เป็น source preparation ยังไม่ได้รัน CI หรือ fixture ปัจจุบัน

## 3. Runtime role และ grants

| ส่วน | Credentials / สิทธิ์ |
|---|---|
| Migration / provisioning | Owner connection ใน process แยก ไม่อยู่ใน API environment |
| API role ที่เตรียม | `stocksense_runtime`: LOGIN, NOINHERIT, NOSUPERUSER, NOBYPASSRLS, NOCREATEDB, NOCREATEROLE, NOREPLICATION; ต้องไม่มี ownership/schema CREATE/privileged membership |
| `goods_receipt_items` | SELECT, INSERT เท่านั้น; tenant FORCE RLS และ composite FKs เดิม |
| Ledger / audit / outbox / approvals | SELECT/INSERT ตามเดิม; UPDATE/DELETE ยังถูกปฏิเสธ |
| Future tables | ไม่มี blanket/default table grants; explicit grant list ยังเป็นเจ้าของสิทธิ์ |
| Shared API ที่กำลังรัน | **UNVERIFIED / ยังไม่ได้เปลี่ยน**; ผล A-001 เดิมยังไม่ถูกปิดด้วย source fix |

Role provisioning เป็น maintenance step หลัง migrate และก่อน API startup ดู `docs/deployment/environment.md` ห้าม restart shared stack หรือเปลี่ยน password/URL ของ Session A โดยไม่มี coordination การใช้ owner URL เดิมกับ API source ใหม่จะ fail closed จน provision/configure restricted login ถูกต้อง

## 4. ผล regression และขอบเขตหลักฐาน

| Check ที่รันจริง | ผล |
|---|---|
| Final pinned A-002 post-patch validation | **PASS 8 checks**, assessment complete, findings=[], gaps=[], human_review_required=true; ขอบเขต SQL/offline เท่านั้น |
| Fresh schema SQL 1–15 + role provisioning หลัง migrations | **PASS 72 checks** |
| Populated migration-14 schema + legacy role ไม่มี receipt grants + migration 15 | **PASS 72 checks**; fixtures มีอยู่ก่อน forward repair |
| Restricted login receipt SELECT/INSERT | PASS ทั้ง fresh/upgrade; baseline safety assertions FAIL ตาม defect จริง |
| Missing context, own tenant, foreign receipt/read/write, composite FK | PASS; no context เห็น 0, own tenant เห็น 1; denied write 42501, foreign FK 23503 |
| SQL startup guard | PASS: accepts restricted login; rejects owner, concealed privileged session, bypass/superuser/create-role/create-db, privileged NOINHERIT membership, schema CREATE และ table ownership |
| Append-only grants, SQL rollback และ ledger consistency | PASS; forced 22012 rollback balance/movement/audit/outbox ครบ และ committed SQL fixture ledger ตรงกับ balance |
| Environment + verification runner Python tests | **PASS 40** (`13` environment + `27` runner) |
| Infra tests / TypeScript build | **PASS 17 / exit 0** |
| OpenAPI generated artifacts / receipt source wiring | **PASS current / 3 checks** |
| Go build / vet | **PASS exit 0** ทั้งสองคำสั่ง; ไม่ใช่ Go test execution |
| Go test/race/startup/receiving/branch orchestration | **BLOCKED** Smart App Control; อ่าน policy state=1, ไม่ลองรัน generated tests หรือใช้ environment อื่นหลบ policy |
| Actual `cmd/migrate` runner/version/dirty-state upgrade | **BLOCKED / NOT EXECUTED**; ตรวจ SQL โดย explicit BEGIN/COMMIT เท่านั้น ไม่เทียบเท่า Go migrate runner |
| Signed Cognito API/RBAC และ shared-runtime rollout | **BLOCKED / NOT EXECUTED** ต้องมี approved execution, designated identities และ coordinated replacement |
| Remote CI / browser fixture | **NOT EXECUTED** |

คำสั่งที่รันจริงจาก root (Go commands ใช้ cwd `services/api`, `GOCACHE=D:\!Project\StockSense-NTT\.local\go-build`):

```powershell
go build ./...
go vet ./...
& services/ai-worker/.venv/Scripts/python.exe -m unittest scripts.test_environment scripts.test_verify_local
npm run test --workspace @stocksense/infra
npm run build --workspace @stocksense/infra
node scripts/generate-contracts.mjs --check
node --test scripts/test_receipt_read_contract.mjs
```

Logs/exit codes: `.local/verify/session-b-security/checks.json`, `*.stdout.log`, `*.stderr.log`, `execution-policy.json`.

Final baseline/patch evidence:

- Plan: `.local/verify/session-b-security/ppv-final/plan.json`
- Patch SHA-256: `4809a4f293253845c22f531c8fc08076da34a8fc48f13a55303754d54f72b768` (18 source/config/test files; docs/TODO แยกจาก executable patch)
- Result/report: `.local/verify/session-b-security/ppv-final/results/result.json`, `report.md`
- Per-invocation SQL checks/cleanup/migration hashes: `results/scratch/*/sql.json`; raw output/helper copies อยู่ใน evidence tree เดียวกัน
- Baseline receipt-read และ migration-14 receiving-insert assertions ล้มเหลวหลัง `PPV_REACHED`; patched assertions ผ่าน benign output เท่ากัน และ adjacent security/regressions ผ่านทั้งสอง revision
- ใช้ detached worktrees ชั่วคราว ไม่สร้าง branch/commit ทุก database เป็น container ชื่อสุ่ม label `stocksense.verification.owner=session-b-security`, image `sha256:deb28ee471183cb0c303113dac9b2433c51eeeeb678def7af9a9ec5820367815`, `--pull=never --network none --tmpfs` ไม่มี host port/shared volume ทุก invocation ยืนยันหยุด container ของตนแล้ว
- assessment complete รับรองเฉพาะ supplied SQL/offline checks ไม่รับรอง exhaustive security, Go execution, API role rollout หรือ Phase 3 completion; human review ยังจำเป็น

## 5. Handoff ให้ Session A

ตรวจ source patch/helper/assertions และ hashes ก่อนยอมรับผล; หลักฐานชุดนี้เป็นของ Session B แยกจาก Session A ทั้งหมด

รัน SQL suite ซ้ำบน isolated Docker โดยใช้ installed image เท่านั้น (ไม่โหลด `.env`):

```powershell
& services/ai-worker/.venv/Scripts/python.exe scripts/verify_database_security.py --output .local/verify/session-b-security/recheck-fresh.json
& services/ai-worker/.venv/Scripts/python.exe scripts/verify_database_security.py --scenario upgrade --output .local/verify/session-b-security/recheck-upgrade.json
```

หาก Docker CLI ไม่อยู่ใน PATH ใช้ `--docker <installed-docker.exe>`; sandbox อาจต้องอนุมัติ access Docker CLI/Engine ตามเดิม ห้ามเปลี่ยน security policy เพื่อรัน และห้ามชี้ script ไป shared DB (script ไม่มี connection URL option)

เมื่อมี approved Go execution และ isolated test DB ที่ migrate แล้ว ให้ใช้ owner URL เฉพาะ `STOCKSENSE_TEST_DATABASE_URL` เพื่อสร้าง disposable roles/fixtures และรัน:

```powershell
# cwd services/api; only on the approved execution host, never as a policy workaround
go test ./internal/platform/server -run 'TestStartupRejectsMigrationRoleInEveryEnvironment|TestRuntimeValidationRejectsPrivilegeEscalationPaths' -count=1
go test ./internal/application -run 'TestRuntimeRoleCompletesOperationalWorkflow|Test.*Receipt.*|TestDamaged.*' -count=1
go test -race ./... -count=1
```

ตรวจ actual Go migration runner บนฐาน disposable ใหม่และฐาน populated-14 แยก แล้วตรวจ migration15 dirty=false; อย่าอาศัย SQL application evidence แทน runner evidence

ก่อนปิด A-001 ต้องมี coordinated API image replacement ที่ระบุ source revision และ private restricted URL ที่ provision แล้ว ตรวจผ่าน **actual API credential** ว่า current/session role ไม่ privileged/non-owner, no tenant context เห็น 0 พร้อม positive own-tenant query จากนั้นรับรอง purchase/transfer receiving/history, admin/non-admin, tenant/branch denial ไม่มี writes, same-key replay/audit/outbox, ledger และ rollback ผ่าน API จริงกับ designated identities ห้าม reuse/decrypt user cookies/tokens เพื่อสร้างผลรับรอง

## 6. งาน Phase 3 ที่ยังเหลือ

Milestone 1/2 catalog create/edit recovery คงเดิม ไม่มีการสร้างซ้ำ Phase 3 ยัง IN_PROGRESS: main directory pagination, supplier server search, category/status filters, archive/restore พร้อม backend contracts/downstream rules และ signed-session/PostgreSQL/concurrency acceptance ยังไม่เสร็จ

## 7. Milestone ถัดไป

**P0 restricted-runtime acceptance และ coordinated rollout** ก่อนเริ่ม feature ใหม่ หากรับรอง P0 ครบแล้วให้ทำ **Catalog Directory Pagination** ด้วย stable list API เดิม ไม่เพิ่ม browser-only archive flag และไม่ลด idempotency/RBAC/tenant/transaction guarantees

ไฟล์ที่เปลี่ยน: source/config/test 18 ไฟล์ตาม `ppv-final/plan.json`; เพิ่มเอกสาร checkpoint นี้และปรับ `TODO.md`, `docs/deployment/{environment,local,ci}.md`, `docs/workflows/catalog-lifecycle.md` ให้บอก gate ปัจจุบัน ไม่แก้ Session A evidence หรือ private secrets
