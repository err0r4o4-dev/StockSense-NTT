# Session B — Native Isolated SQL Verifier

วันที่ 22 ตุลาคม 2026; เพิ่มตัวตรวจ PostgreSQL แบบ native ที่สร้าง cluster ใหม่ของตนเองต่อการรัน เพื่อให้ Session A ตรวจ migration, runtime grants, RLS, tenant filtering และ catalog queries ได้โดยไม่ใช้ Docker Engine, `.env`, URL ของฐานข้อมูลที่มีอยู่ หรือฐานข้อมูลของ Session A

## ผลตรวจจริง

ใช้ PostgreSQL 16.15 จาก `.local/tools/postgresql/pgsql/bin` บน loopback port ที่สุ่มใหม่, data directory/credentials ใหม่ และ Windows process supervision ของ verifier:

| Run | Checks | ผล | Cleanup |
|---|---:|---|---|
| fresh / all | 73/73 | PASS | `graceful_stop=true`, `owned_process_closed=true` |
| upgrade / all | 73/73 | PASS | `graceful_stop=true`, `owned_process_closed=true` |
| fresh / catalog-search | 35/35 | PASS | `graceful_stop=true`, `owned_process_closed=true` |
| fresh / catalog-category | 37/37 | PASS | `graceful_stop=true`, `owned_process_closed=true` |

รวม **218/218** checks ผ่าน (73 + 73 + 35 + 37; ไม่รวมการนับรายงานเดิมที่มีการรวม fixture บางรายการต่างรูปแบบ) และไม่มี `error` ในรายงาน JSON ทุกไฟล์ที่อยู่ใน `.local/verify/session-b-native-verifier-20261022/` ตัวเลขที่ต้องใช้ตรวจจากไฟล์จริงคือ fresh 73, upgrade 73, search 35 และ category 37

คำสั่งทำซ้ำ:

```powershell
& services/ai-worker/.venv/Scripts/python.exe scripts/verify_database_security.py --backend native --scenario fresh --check all --output .local/verify/<run>/fresh.json
& services/ai-worker/.venv/Scripts/python.exe scripts/verify_database_security.py --backend native --scenario upgrade --check all --output .local/verify/<run>/upgrade.json
& services/ai-worker/.venv/Scripts/python.exe scripts/verify_database_security.py --backend native --scenario fresh --check catalog-search --output .local/verify/<run>/catalog-search.json
& services/ai-worker/.venv/Scripts/python.exe scripts/verify_database_security.py --backend native --scenario fresh --check catalog-category --output .local/verify/<run>/catalog-category.json
```

ตัว adapter ตรวจ `SHOW data_directory` ให้ตรงกับ directory ที่สร้างเองก่อนเขียน fixture, ตัดตัวแปร `PG*`/`DATABASE_URL` ที่สืบทอดจาก process อื่น, ไม่ใส่รหัสผ่านใน argv/log และลบ initdb password file ทันทีหลังใช้ การทดสอบ failure path ครอบคลุม binary/readiness failure, foreign data directory, PID mismatch และ graceful-stop failure; cleanup failure ทำให้ผลเป็น failure เสมอ

## Regression

```text
python -m unittest scripts.test_environment scripts.test_verify_local scripts.test_verify_database_security scripts.test_native_verification_database -v
Ran 58 tests ... OK
```

`git diff --check` และ `py_compile` ของ verifier ผ่าน

## ขอบเขตและสถานะ P0

นี่เป็นหลักฐาน SQL บนฐานข้อมูล disposable เท่านั้น ไม่ใช่การยืนยัน Go API startup, migration runner, authenticated receiving, branch RBAC, HTTP cross-tenant denial, same-key audit/outbox replay หรือ signed Cognito identities การรัน `go -C services/api run ./cmd/migrate` ยังคง **BLOCKED** โดย Windows Application Control (`migrate.exe`) และไม่ถูก retry ตามข้อจำกัด

P0 จึงยัง **OPEN** จน Session A รัน Go/API acceptance ด้วย restricted runtime role และ designated identities ได้ หลักฐาน Session A เดิมไม่ได้ถูกแก้ไข; SHA-256 ของ `.local/verify/session-a/REPORT.th.md` ยังคง `44E9EDD7CEFAF327797BDB59E0673568B03D0AA04CF001F2538E59155EFA61AD`
