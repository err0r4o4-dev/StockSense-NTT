# Session B — Restricted browser verification credentials

วันที่ 2026-10-22; **IMPLEMENTED / OFFLINE VERIFIED; P0 NOT RESOLVED.** ต่อจาก `session-b-database-security-2026-10-22.md` ไม่แก้ Session A database/services/evidence หรือ private `.env` ไม่รัน generated Go executables และไม่เปลี่ยน Smart App Control

## สาเหตุและการแก้ไข

fixture ใหม่บังคับ `STOCKSENSE_E2E_RUNTIME_DATABASE_URL` แต่ `scripts/verify_local.py browser` เดิมส่งเพียง owner `STOCKSENSE_TEST_DATABASE_URL` และกระจาย credentials เดียวกันไปทุก subprocess จึงไม่พร้อมสำหรับการตรวจรับ restricted runtime เมื่อ environment ได้รับอนุมัติ

runner ใหม่บังคับ runtime URL จาก private environment โดยไม่มี owner fallback และรองรับ owner URL จาก environment เพื่อหลีกเลี่ยง secrets ใน argv ทั้งสอง URL ต้องเป็น loopback fixture database เดียวกัน ใช้ explicit credentials ซึ่ง username/password ต่างกัน ห้าม query overrides เพื่อเปลี่ยน host/database/role และปฏิเสธ configuration ก่อนตรวจ ports หรือเริ่ม process การตรวจ actual restricted privileges ยังเป็นหน้าที่ startup guard บน PostgreSQL

| Process / stage | Credentials ที่ส่ง |
| --- | --- |
| live-worker Go fixture | owner URL และ generated worker token เพื่อสร้าง fixtures |
| BFF HTTP fixture | restricted runtime URL และ worker token; ไม่มี owner URL |
| Python worker | worker token; ไม่มี database URL |
| build harness/web, Vite, Playwright | ไม่มี database URL หรือ worker token |

ลบ inherited `*DATABASE_URL`, libpq `PG*`, fixture/worker variables ก่อนเลือกส่ง credentials ของแต่ละขั้น ปรับ presentation-only environment ให้ลบ runtime URL ด้วย เพิ่ม redaction URL ทั้งคู่และ password ทั้ง encoded/decoded ใน logs/evidence/errors ไม่อ้างว่า redaction ทำให้สามารถพิมพ์ secrets โดยตั้งใจได้

## ผลตรวจจริง

- RED: 4 regressions ล้มเหลวจาก missing runtime URL ที่ไม่ถูกปฏิเสธ, owner inheritance, runtime secret disclosure และ presentation-only credential inheritance (`.local/session-b-directory/runner-red.log`)
- GREEN: `& services/ai-worker/.venv/Scripts/python.exe -m unittest scripts.test_environment scripts.test_verify_local` **PASS 47 tests / 0 failures** (`.local/session-b-directory/python.log`)
- Final follow-up: เพิ่ม allowlist เฉพาะ Catalog presentation specs ที่ตรวจแล้ว; Python suite **PASS 48** (`python-final.log`) และรัน real supervised `web-ui` สำเร็จ **8 cases**, cleanup ผ่าน: `.local/verify/20261022T131511-118e9dd1/evidence.json` ไม่เริ่ม Go/worker/database
- ตรวจ SQL ซ้ำบน final source baseline `310fbbd4c67a14ce66c124bd316331a00b386ea7` โดยใช้ existing PostgreSQL 16 image: fresh **PASS 72**, populated-14→15 **PASS 72**; `owned_container_stopped=true` ทั้งคู่ หลักฐาน `.local/session-b-directory/security-{fresh,upgrade}.{json,log}` ไม่ใช้ shared DB หรือ host ports และไม่ใช่ Go migration runner/API acceptance
- tests ใช้ real parsing/environment transformation และ actual local subprocess สำหรับ log redaction/cleanup; orchestrated Go/worker services ใช้ process-boundary doubles เพื่อไม่รัน blocked Go หรือแตะฐานข้อมูล ผลนี้เป็น offline runner acceptance เท่านั้น
- **BLOCKED:** full browser mode, startup-role acceptance, authorized receiving/branch/cross-tenant API matrix, ledger/idempotency/race และ coordinated shared-runtime replacement ยังคงต้องมี approved Go execution/isolated PostgreSQL/designated identities ไม่ถือว่า PASS

## ทำซ้ำโดย Session A

ตรวจ diff ของ `scripts/verify_local.py`, `scripts/test_verify_local.py` และรัน Python command ข้างบนได้โดยไม่ต้องโหลด database secrets สำหรับ full browser mode ให้ใช้เฉพาะ approved host หลัง migrate/provision role บนฐานข้อมูลของ session ทดสอบเอง ตั้ง private owner/runtime environment variables แล้วใช้ bounded command ใน `docs/deployment/local.md` ห้ามใช้ shared Session A connection หรือเปลี่ยน runtime เพื่อให้ผลผ่าน

คำสั่ง SQL recheck ที่รันจริง (ทั้งสองคำสั่งใช้ `--docker 'C:\Users\title\AppData\Local\Programs\DockerDesktop\resources\bin\docker.exe'` เพราะ installed CLI ไม่อยู่ใน PATH):

```powershell
& services/ai-worker/.venv/Scripts/python.exe scripts/verify_database_security.py --docker 'C:\Users\title\AppData\Local\Programs\DockerDesktop\resources\bin\docker.exe' --output .local/session-b-directory/security-fresh.json
& services/ai-worker/.venv/Scripts/python.exe scripts/verify_database_security.py --docker 'C:\Users\title\AppData\Local\Programs\DockerDesktop\resources\bin\docker.exe' --scenario upgrade --output .local/session-b-directory/security-upgrade.json
```

ไม่เปลี่ยน runtime role/grants/migrations เพิ่มเติมจาก migration 15; หลักฐาน pinned SQL 72 checks ต่อ fresh/upgrade เดิมยังมีขอบเขตตามรายงาน P0 หลัก ต้องตรวจ patch runner เพิ่มเติมก่อน independent sign-off
