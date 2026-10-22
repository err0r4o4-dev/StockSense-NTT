# Session B — Native Isolated P0 SQL Recheck

วันที่ 2026-10-22; **SQL VERIFIED / P0 NOT RESOLVED**. Native PostgreSQL startup ที่เคย blocked ตอน environment setup รันได้ใน disposable cluster ใหม่. Docker Engine ไม่ได้ใช้หรือ start. ไม่เชื่อมต่อ Session A/shared DB, ไม่เปลี่ยน `.env`, runtime services, secrets หรือ host policy.

## 1. P0 findings / root causes

- **A-001 HIGH:** runtime owner/bootstrap URL fallback กับ startup role check เฉพาะ production ทำให้ development API ใช้ superuser/BYPASSRLS ได้. FORCE RLS ไม่บังคับกับ superuser/BYPASSRLS.
- **A-002 HIGH:** migration 12 เพิ่ม `goods_receipt_items` แต่ runtime grants เดิมไม่เพิ่ม SELECT/INSERT; privileged connection ปิดบัง missing permissions.
- Source fixes เดิมและ formal SQL baseline/patch evidence: `docs/deployment/session-b-database-security-2026-10-22.md`. Checkpoint นี้ไม่แก้ backend/security source ซ้ำ.

## 2. Security fixes และ runtime grants ที่ยืนยัน

Intended runtime คือ non-owner `stocksense_runtime` แบบ LOGIN, NOINHERIT, NOSUPERUSER, NOBYPASSRLS, NOCREATEDB, NOCREATEROLE, NOREPLICATION. Migration owner/password แยกกัน; API ไม่ได้ migration secret. Runtime provisioning script ใช้ password ผ่าน child process environment. Native fixture สร้าง random passwords ใหม่ทั้งหมดโดยไม่เขียน secret argv/logs และไม่ load existing environment files.

SQL ตรวจผ่านจริง: `current_user=session_user=stocksense_runtime`, no privilege escalation flags; startup guard SQL เดิมยอม restricted login และปฏิเสธ owner, concealed privileged session, BYPASSRLS/CREATEROLE/CREATEDB/SUPERUSER, privileged NOINHERIT membership, schema CREATE และ table ownership.

Receipt lines มี SELECT/INSERT และไม่มี UPDATE/DELETE/TRUNCATE/REFERENCES/TRIGGER. FORCE RLS คงเปิด; missing tenant เห็น 0 products, own tenant อ่าน receipt ของตนได้โดยไม่เห็น foreign tenant. Cross-tenant insert ถูก 42501; foreign receipt FK ถูก 23503. Authorized SQL insert ทำงานใน rolled-back transaction. Ledger UPDATE และ receipt DELETE ถูก 42501.

จำลอง legacy missing grants บนฐาน disposable เดียวกันแล้ว SELECT ถูกปฏิเสธ; apply forward migration 15 ซ่อม grants ผ่าน และ down ถูกปฏิเสธ 55000. ไม่มีการลด RLS/authorization เพื่อให้ผ่าน.

## 3. Actual verification results

| Run/check | ผลจริง |
| --- | --- |
| Native `postgres --version` | **PASS**, PostgreSQL 16.15 |
| Startup-only probe `f014e8ab298f4c439342609a48d02a16` | **PASS_STARTUP_ONLY**; initdb/start/SQL/fast shutdown ผ่าน |
| First security run `4c1060e3543f48feac13a3b43887e40e` | **17 SQL PASS / 0 SQL FAIL**; migrations SQL 1–16 และ provisioning ผ่าน; Go migration **BLOCKED** |
| Expanded SQL-only run `d617123adb3c4bfcbe6d8c439e2242f5` | **42 SQL PASS / 0 SQL FAIL**, exit 0; includes fixture setup/removal assertions; ไม่ใช่ 42 independent API acceptance criteria |
| Actual `go -C services/api run ./cmd/migrate` | **BLOCKED**: `An Application Control policy has blocked this file` บน generated `migrate.exe`; exit 1. ไม่ retry และไม่รัน Go tests ต่อ |
| SQL migrations | **PASS** 1–16, source file hashes อยู่ report; SQL apply ไม่สร้าง/รับรอง golang-migrate version/dirty state |
| Rollback + ledger | **PASS**: forced 22012 หลัง balance/movement/audit/outbox writes; ผล `1000|1000|0|0` หลัง rollback |
| Cleanup | **PASS** ทั้งสาม owned clusters fast shutdown exit 0 และ Job Object close; ตรวจไม่พบ owned parent PIDs คงอยู่. เก็บ private data directories แยก ไม่ลบข้อมูล shared |
| Go API startup / purchase-transfer receiving / branch RBAC / HTTP tenant denial / same-key audit-outbox | **BLOCKED / NOT RUN**; SQL checks ไม่แทน Go orchestration |
| Signed-session / real Cognito / shared runtime replacement | **UNVERIFIED**, ไม่ใช้/คัดลอก user identity tokens |
| Frontend ล่าสุดก่อน SQL probe | **1,234 PASS / 69 files**, typecheck/lint/build และ 18 contract/bundle checks PASS จาก catalog-submit-event checkpoint; ไม่ใช่การรัน web ซ้ำใน SQL checkpoint |

First security script ตอนนั้น return exit 2 เพราะ exit condition รับเพียง startup-only status แม้ report แสดง SQL PASS และ Go BLOCKED; raw output/report เดิมเก็บไว้. Final script แก้ exit/status reporting และรัน fresh expanded SQL-only ได้ exit 0; ไม่แก้ historical evidence. Version/source scripts เก็บในแต่ละ run. ไม่มี test ที่ถูก block ถูกนับ PASS.

## 4. Reproduce สำหรับ Session A

ใช้ native binaries ที่ติดตั้งแล้วใน `.local/tools/postgresql/pgsql/bin` และ repository Python. Script อยู่ใน Session B evidence ซึ่งผู้ตรวจอ่านได้:

```powershell
& services/ai-worker/.venv/Scripts/python.exe .local/verify/session-b-native-p0-probe-20261022/probe.py --verify --sql-only
```

คำสั่งสร้าง UUID directory/ฐาน/credentials ใหม่ ใช้ free loopback port และ child process environment ที่ตัด inherited database/libpq overrides. ไม่มี input URL ของ shared DB. สร้าง private directory ด้วย process SID ACL; initdb password file ถูกลบทันทีหลังใช้. PostgreSQL direct process อยู่ใน owned Windows Job Object; finally fast-stop/close และบันทึกผล. ไม่ download, deploy หรือ start shared Engine. `--sql-only` ไม่ execute Go. อย่ารัน `--verify` โดยไม่มี `--sql-only` จน approved Go execution gate ได้รับการแก้ เพราะ variant นั้นลอง migration runner.

หลักฐานอยู่ใต้ `.local/verify/session-b-native-p0-probe-20261022/<run>/`: `report.json`, migration/SQL redacted logs และ script snapshot. **ห้ามนำ private cluster data directory ออกไปเผยแพร่**; มี persisted generated credential hashes ตามธรรมชาติของ PostgreSQL. Reproducibility ใช้ source/logs/report เท่านั้น. Session A report SHA256 ยัง `44E9EDD7CEFAF327797BDB59E0673568B03D0AA04CF001F2538E59155EFA61AD`.

## 5. Findings for Session A / P0 exit criteria

Database availability ไม่ใช่ blocker ทั้งหมดอีกต่อไป แต่ approved Go execution ยังเป็น blocker จริง. ต้อง verify actual migration runner บน fresh และ populated-14 disposable DB, startup guard ทุก environment, actual restricted login ของ API, authorized purchase/transfer receiving/history, current role/branch/cross-tenant denial, immutable same-key replay, one audit/outbox, forced transaction rollback และ balances=sum(movements). จากนั้นจึงประสาน shared runtime replacement พร้อม source revision/private restricted URL; checkpoint นี้ไม่ได้เปลี่ยน shared connection.

## 6. Remaining Phase 3 / next milestone

Directory pagination/search/category-status filters/archive-restore และ metadata/terms start-retry controls มี local source/web evidence แล้ว ไม่สร้างซ้ำ. Lifecycle concurrency, migration acceptance, downstream existing-document submit/approve/release/dispatch หลัง archive และ signed-session/restricted API checks ยังไม่ครบ. Next independent task คือ source/spec review ของ downstream archive transitions แล้ว implement เฉพาะ gap ที่นโยบายรองรับ. **P0 และ Phase 3 ยัง OPEN/IN_PROGRESS**.
