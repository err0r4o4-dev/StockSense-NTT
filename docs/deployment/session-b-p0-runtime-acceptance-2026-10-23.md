# Session B — P0 Restricted Runtime Acceptance: environment checkpoint

วันที่ 23 ตุลาคม 2026 (Asia/Bangkok). **Security P0: OPEN**. ไม่มี business feature ใหม่ ไม่มี commit/push/deployment และไม่แก้ shared runtime, `.env` หรือหลักฐานของ Session A

## 1. Source และหลักฐาน

- Source HEAD: `8ea1860a060d3ca69975f2ddf2faabae4afeb6b0`. ตอนเริ่มมี user-owned `TODO.md` change; เก็บไว้ทั้งหมด
- Runtime/security source 140 ไฟล์มี SHA-256 ใน `.local/verify/session-b-p0-runtime-20261023/source-manifest.json` (ไม่รวม secret files)
- หลักฐานรอบนี้: `.local/verify/session-b-p0-runtime-20261023/` ได้แก่ `preflight.json`, `configuration-presence.json`, `fresh-sql.json`, `upgrade-sql.json`, `python-regressions.log`, `contracts.log`, `cleanup.json` และ `source-manifest.json`
- SQL migrations มีรายชื่อ/hash ในแต่ละ report. รายงานเก่า 218/218 เป็น historical native SQL evidence; รอบนี้รันเฉพาะ P0 fresh/upgrade ใหม่ **146/146** ไม่ได้นับ search/category รอบเก่าซ้ำ

## 2. Environment ปัจจุบัน

| Check | ผลจริง |
|---|---|
| Docker Engine | **PASS** — Server 29.8.2, Docker Desktop 4.94.0, linux/amd64, context `desktop-linux`; ตรวจใหม่ ไม่ใช้ absent-pipe verdict เดิม |
| Docker Compose | **PASS** — v5.5.1; ไม่รัน Compose up/down กับ shared project |
| Windows Go metadata | **PASS** — go1.27.2 windows/amd64; `CGO_ENABLED=0`, default CC=gcc. เป็น metadata ไม่ใช่ test execution |
| Windows Application Control | **BLOCKED** — Smart App Control state=1; 3077 denial ของ `migrate.exe` วันที่ 22 ต.ค. 23:36:45 และ `purchasing.test.exe` 22:14:46; policy `{0283ac0f-fff1-49ae-ada1-8a933130cad6}`. ไม่ retry executable |
| Isolated PostgreSQL | **PASS SQL ONLY** — existing `postgres:16-alpine` image; สร้าง disposable container ใหม่ต่อรอบ ใช้ tmpfs, `--network none`, ไม่มี published port/shared volume, random credentials, ไม่ pull image. Native installed binary version 16.15 ยังอ่านได้ |
| Alternate Go environment approval | **BLOCKED** — ไม่พบ named approval ในเอกสาร/คำสั่งที่ตรวจ. Docker/WSL availability ไม่ยืนยันอนุญาตให้ย้าย Go workload ที่ถูก host block ไป execute |

Read-only WSL inventory พบ Docker distribution กำลังรัน และ Studio-Gateway/Studio-Acceptance/Ubuntu หยุดอยู่; ไม่ได้ launch distribution ใด. Existing Linux Go image เป็น candidate เท่านั้น ยังไม่ exec หรือรับรอง compiler/race/dependency readiness

Shared API image metadata ไม่มี `org.opencontainers.image.revision`; จึงไม่ใช้ image เก่าแทน current-source runtime acceptance. Metadata inspection รวมสอง images ครั้งแรกมี template error เพราะ Go image ไม่มี Labels map; แก้ read-only query แล้วบันทึก `image-metadata.json` สำเร็จโดยไม่อ่าน secret environment หรือ execute image. ไม่ใช่ผลล้มเหลวของ API/test

## 3. Runtime role และ credentials

SQL-only checks รันจริงผ่านด้วย restricted login `stocksense_runtime`, guard ปฏิเสธ owner/privileged session รวม `SET ROLE` concealment, privilege flags, privileged membership, schema CREATE และ table ownership. Receipt FORCE RLS, own/missing/foreign tenant behavior, SELECT/INSERT, forbidden mutation grants และ composite tenant FKs ผ่าน. SQL ledger/audit/outbox forced rollback และ committed ledger reconciliation ผ่าน

ตรวจ `.env`, `.env.test`, `services/api/.env.local` แบบ presence/boolean เท่านั้น: ไม่มี `DATABASE_URL` ที่ username เป็น `stocksense_runtime`, ไม่มี usable separate runtime URL ในไฟล์ทดสอบ; root URLs ยังเท่ากัน และไม่มี `POSTGRES_RUNTIME_PASSWORD`. รายงานไม่เก็บ URL/password จริง. นี่เป็น configuration readiness finding ไม่ใช่การ query role ของ shared API. ไม่โหลด config เหล่านี้เข้าสู่ SQL fixture ไม่แก้ `.env` และไม่ใช้ shared session/token

มี Cognito settings ใน development config แต่ไม่มี designated authorized test identities ที่ส่งมอบให้รอบนี้; ตรวจไม่พบ configured identity key ในไฟล์ที่ตรวจ. ไม่สรุปว่าไม่มีบัญชีใดในระบบ และไม่ดึง session ผู้ใช้มาใช้

## 4. Migration และ regression

| Check | Verdict |
|---|---|
| Fresh SQL migrations 1–16 + restricted security checks | **PASS 73/73**, exit 0, owned container stopped |
| Populated SQL migration14 + existing runtime missing grants → migrations15/16 | **PASS 73/73**, exit 0, owned container stopped |
| Actual Go migration runner / `schema_migrations.version,dirty` | **BLOCKED / NOT RUN** — SQL apply ไม่สร้าง/รับรอง runner state |
| Python environment/verifier/process regressions | **PASS 58**, exit 0 |
| Contract generator + receipt/inventory read source wiring | **PASS 15**, exit 0; source wiring ไม่ใช่ HTTP/RBAC acceptance |
| Generated OpenAPI drift | **PASS**, `OpenAPI generated artifacts are current` |
| Go unit/integration/race, actual API startup and signed HTTP | **BLOCKED / NOT RUN**; ไม่ retry known host denial หรือ drop race |

Current source มี migration16 จึงใช้ทั้งหมด 1–16 ใน SQL checks โดยไม่ downgrade repository. Migration15 ถูกตรวจทั้ง fresh และ legacy upgrade; forward-only down refusal ผ่าน. ยังต้องรัน real runner ถึง15และ16บนฐานใหม่ตามขั้นตอนด้านล่าง

คำสั่งที่ execute จริง (Docker CLI ต้องเข้าถึงได้ตาม sandbox approval; ไม่มี secret argv):

```powershell
$dockerPath = Join-Path $env:LOCALAPPDATA 'Programs\DockerDesktop\resources\bin\docker.exe'
& $dockerPath version --format '{{json .}}'
& $dockerPath compose version
go version
go env GOOS GOARCH CGO_ENABLED CC
& services/ai-worker/.venv/Scripts/python.exe scripts/verify_database_security.py --backend docker --docker $dockerPath --scenario fresh --check all --output .local/verify/session-b-p0-runtime-20261023/fresh-sql.json
& services/ai-worker/.venv/Scripts/python.exe scripts/verify_database_security.py --backend docker --docker $dockerPath --scenario upgrade --check all --output .local/verify/session-b-p0-runtime-20261023/upgrade-sql.json
& services/ai-worker/.venv/Scripts/python.exe -m unittest scripts.test_environment scripts.test_verify_local scripts.test_verify_database_security scripts.test_native_verification_database -v
node --test scripts/test_generate_contracts.mjs scripts/test_receipt_read_contract.mjs scripts/test_inventory_read_contract.mjs
node scripts/generate-contracts.mjs --check
& .local/tools/postgresql/pgsql/bin/postgres.exe --version
git diff --check
```

Cleanup: shared StockSense container names/IDs คงเดิม; ไม่มี security-verifier container เหลือ. Session A report SHA-256 คงเดิม `44E9EDD7CEFAF327797BDB59E0673568B03D0AA04CF001F2538E59155EFA61AD`

## 5. Approval และ prerequisites ที่ขาด

ข้อกำหนดมาจาก [Windows execution-policy review](windows-application-control-review-2026-10-20.md): “No administrator-approved alternate execution environment was verified” และ “The administrator/project owner can explicitly designate an existing development environment”. งานนี้ยังไม่ได้รับ named designation; ไม่ถือว่า Docker availability เป็นการอนุมัติสลับ execution path

ต้องการ user/project-owner หรือ administrator ระบุ environment ที่อนุมัติ เช่น Docker Desktop `desktop-linux` สำหรับ **Linux Go compilation, generated unit/integration/race binaries และ API process** ของ StockSense โดยคง security policy เดิม ไม่ใช้ privileged containers/host networking และไม่แตะ shared service/data. ระบุ source access scope, Go version (module >=1.24; repository Dockerfile ใช้1.27), native C compiler/CGO สำหรับ race, permitted dependency fetching หรือ prepared offline modules/toolchain. หากไม่อนุมัติ Docker ให้ระบุอีก environment ที่พร้อมใช้งาน. Sandbox approval สำหรับ read-only inventory/SQL ไม่ใช่การอนุมัติ Go workload นี้

อีก prerequisite คือ designated legitimately issued Cognito test identities/token access ผ่าน private channel สำหรับ tenant/role/branch matrix. ต้องแยกออกจาก user-owned browser sessions. การมี issuer/client/domain อย่างเดียวไม่พอ

## 6. Session A independent reproduction หลัง approval

1. ตรวจ HEAD และ source manifest ให้ตรง. ใช้ project/network/container/data directory ใหม่ของผู้ตรวจ พร้อม source snapshot ที่ไม่รวม `.env`, Session A evidence หรือ private datadirs. บันทึก image digest/toolchain/version และ isolation scope
2. สร้าง PostgreSQL16 แยกใหม่, owner และ runtime passwords แบบสุ่มไม่ซ้ำ; ส่ง credentials เฉพาะ consuming process environment/private secret file. API ได้เฉพาะ runtime credential; owner ใช้ migrate/fixtures เท่านั้น
3. Stage migration1–15 ไป owned temporary migration directory แล้วรัน **actual** `go run ./cmd/migrate` ด้วย owner `DATABASE_URL`/`MIGRATIONS_PATH`; ตรวจ `schema_migrations=15,dirty=false`. Provision `infra/local/runtime-role.sql`; ตรวจ receipt SELECT/INSERT, destructive grants denied, FORCE RLS และ role flags. จากนั้น stage current1–16 และรัน runner ถึง16ก่อน current application tests. ทำทั้ง fresh และ populated14 upgrade; ไม่ force version/dirty หรือ downgrade security repair
4. ตรวจโดย actual runtime connection: `SELECT session_user,current_user`; ทั้งสองต้องเป็น `stocksense_runtime`. ตรวจ `rolsuper=false`, `rolbypassrls=false`, `rolcreatedb=false`, `rolcreaterole=false`, `rolreplication=false`, runtime ไม่ใช่ database/schema/table owner และไม่มี privileged membership/schema CREATE
5. เริ่ม current-source API ด้วย runtime URL เท่านั้น. `/readyz` ต้อง200และ auth configured; owner/privileged credential ต้องถูก startup guard ปฏิเสธในทุก environment. Missing/malformed database configuration ต้อง fail closed และไม่มี migration/owner fallback. ห้ามให้ nil-pool/injected subject กลายเป็น production authentication path
6. เมื่อ approved toolchain/isolated owner URL พร้อม รันจาก repository root โดยเก็บเต็ม log/JSON, outer timeout และ test counts/skips:

```text
go -C services/api test -race ./internal/platform/server -run 'TestStartupRejectsMigrationRoleInEveryEnvironment|TestRuntimeValidationRejectsPrivilegeEscalationPaths' -count=1 -timeout=120s -v
go -C services/api test -race ./internal/platform/database -count=1 -timeout=180s -v
go -C services/api test -race ./internal/application -run 'TestRuntimeRoleCompletesOperationalWorkflow|TestDamaged|TestAllRejected|TestReceiptsListEndpoint|TestReceiptReadsDenyBranchScopedMemberships|TestRoleAndBranchAuthorizationRejectsMutation|TestTransferBranchRestrictionsApplyToEveryRoleAndMutation|TestPostgresConcurrentStockMutation' -count=1 -timeout=180s -v
go -C services/api test -race ./... -count=1 -timeout=240s -v
```

คำสั่งส่วนนี้ **NOT EXECUTED**. `STOCKSENSE_TEST_DATABASE_URL` ต้องเป็น isolated owner fixture database; ไม่ตั้ง inherited shared URL. บันทึกทุก SKIP และอย่านับ PostgreSQL-required skips เป็น PASS. Existing runtime workflow test ใช้ admin session + `SET ROLE` และ injected test subject: มีประโยชน์ด้าน handler regression แต่ไม่พิสูจน์ actual restricted LOGIN/server startup หรือ Cognito authentication จึงต้องตรวจข้อ4/5/7เพิ่ม

7. ใช้ authorized signed test identities เรียก real protected Go HTTP stack: tenant A/B, organization admin และ non-admin/branch-scoped roles. ตรวจ goods receipts read/insert, authorized purchase/transfer receiving, over-receipt/unauthorized branch/foreign-tenant denial และ no-existence-disclosure ตาม contract. ห้าม fake identity headers, disable JWT/RLS หรือยืม user session
8. ส่ง receive body/key เดิมซ้ำ ตรวจ resource/receipt/movements/stock และ **audit/outbox อย่างละหนึ่ง event**; key เดิมกับ body เปลี่ยนต้อง conflict. Inject transaction failure ใน isolated test harness แล้วตรวจ balances, receipts, ledger, audit และ outbox rollback ทั้งชุด. Reconcile `balances = sum(movements)` และ reservations/in-transit/accepted-rejected quantities หลังทุกเส้นทาง
9. Session A ตรวจอิสระและลงผลเองก่อนปิด P0. Checkpoint นี้ไม่เปลี่ยน shared runtime; restricted credential rollout ต้องได้รับการประสานแยกต่างหาก

## Verdict

- Restricted API Runtime: **BLOCKED**
- Receiving Acceptance: **BLOCKED**
- Tenant Isolation: **BLOCKED สำหรับ real authenticated HTTP**; **PASS เฉพาะ SQL checks**
- Security P0: **OPEN**

หยุดที่ environment/evidence checkpoint ตามคำสั่ง ไม่เริ่ม feature หรืองานถัดไปอัตโนมัติ
