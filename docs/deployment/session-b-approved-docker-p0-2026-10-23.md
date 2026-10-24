# Session B — Approved Docker Linux P0 Verification

วันที่ 23 ตุลาคม 2026 (Asia/Bangkok). **P0 READY FOR SESSION A INDEPENDENT ACCEPTANCE — ยังไม่ CLOSED**. ผู้ใช้อนุมัติ Docker Desktop `desktop-linux` โดยชัดแจ้งสำหรับ Go compilation/API/integration/race และ PostgreSQL isolated verification. ไม่ execute Windows Go binaries ที่เคยถูกบล็อก ไม่เปลี่ยน security policy และไม่เริ่ม business feature

## ผล acceptance

| Acceptance | ผลจริง / หลักฐาน |
|---|---|
| Docker isolation | **PASS** — Compose project `stocksense-session-b-p0-900f498651`; internal network, ไม่มี published ports, bind mounts, privileged container หรือ Docker socket; PostgreSQL data เป็น tmpfs |
| Go migration runner | **PASS** — `/verify/migrate` สร้างจาก current source; fresh migrations1–16, rerun no-change และ `schema_migrations=16,dirty=false`. Populated14→16 ผ่าน runner จริง; legacy missing receipt grants ถูกปฏิเสธก่อน upgrade และ history900อ่านได้หลัง upgrade |
| Restricted API startup | **PASS** — actual `/verify/api`, `/readyz`200 `authentication_configured=true`; anonymous `/api/v1/me`401. Owner connection ถูก startup guard ปฏิเสธ; empty runtime URL แม้มี migration URL ก็ fail closed ไม่ fallback |
| Runtime role | **PASS** — `session_user=current_user=stocksense_runtime`; superuser/BYPASSRLS/CREATEDB/CREATEROLE/replication/database-owner=false. API process ไม่มี owner password หรือ migration URL |
| FORCE RLS / cross-tenant | **PASS** — tenant tables FORCE RLS; missing context0, own1/foreign0, foreign insert42501 และ real application handler รับ foreign order404โดยไม่เกิดผลข้างเคียง |
| Branch / role authorization | **PASS: isolated handler identities** — restricted-login receiving branch denial403, viewer denial403, unchanged state; broader role/transfer matrixผ่าน race tests |
| Receiving | **PASS: real Go handlers + PostgreSQL** — purchase/transfer accepted/rejected receipt lines, history SELECT/INSERT, stock/reservations, over-receipt409; actual LOGIN ใช้ grants จาก provisioning script ไม่ใช้ SET ROLE |
| Idempotency / audit / outbox | **PASS** — purchaseและtransfer replayคืน responseเดิม; receipt/header/line/ledger/idempotency/audit/outbox อย่างละ1; same-key changed-body409และ stateคงเดิม |
| Transaction rollback | **PASS** — test-owned outbox trigger ทำให้500หลัง header/items/balance/ledger/idempotency/audit writes; snapshotยืนยัน rollbackทุกส่วน. Triggerเฉพาะ fixture ถูกล้าง ไม่ติดตั้งโดย runtime |
| Stock ledger | **PASS** — actual-login workflow on-hand3250ตรง movement sum; owner reconciliation ของทุก actual-login fixture พบ mismatch0 |
| Go build / vet | **PASS** — `go build ./...`, `go vet ./...` บน final snapshot |
| Go integration / race | **PASS** — full `go test -race ./... -count=1 -timeout=240s -json`: **126 top-level tests +95 subtests PASS, 0 FAIL**, ไม่มี DATA RACE; 8 packagesผ่าน |
| Real Cognito-provider/browser acceptance | **BLOCKED** — ไม่มี designated real Cognito identities ในรอบนี้. Test actors เป็น isolated handler fixtures; ไม่อ้างว่าเป็น real Cognito acceptance |

Full race มี **2 opt-in test SKIP**: `TestBrowserFixture`, `TestLiveWorkerForecastRiskAndSimulation` และ cmd packages3รายการไม่มี tests. PostgreSQL-required acceptance testsข้างต้นรันจริง ไม่ได้ SKIP. Scopeนี้ไม่เปิด browser/live-worker environment

## Source / image provenance

- HEAD `8ea1860a060d3ca69975f2ddf2faabae4afeb6b0` พร้อม dirty-tree/source SHA-256 manifest. ไม่มี commit; security/business sourceไม่เปลี่ยนในรอบนี้
- เพิ่ม/ขยายเฉพาะ `services/api/internal/application/runtime_role_test.go`: actual restricted LOGIN variant, late-failure rollback, purchase/transfer exactly-once, changed-body/branch/role denial. Existing SET ROLE workflowและ assertionsเดิมยังอยู่
- Final Linux toolchain: **Go1.27.3 linux/amd64, CGO_ENABLED=1, GCC15.2.0/musl**. ใช้ project Go modulesเดิม; ไม่ drop race
- Go base: `golang:1.27-alpine@sha256:b8c9b82affbbb82a020bbcf998dad2ba9516944ac7e883524642a481a9505e9c` (ตาม BuildKit log)
- Final verification image ID: `sha256:ba333d9eb66289d1d3b1a65ad2e3b6fe144df8406c756d43e974068f275a4940`
- PostgreSQL image: `postgres:16-alpine`, ID/digest `sha256:deb28ee471183cb0c303113dac9b2433c51eeeeb678def7af9a9ec5820367815`
- API binary SHA256 `5dc848e65671ff18efac1b1307231ea95d9479c10f4240b0eaae24971d0048e2`
- Migration binary SHA256 `041bbce2e0c3276b8f0fdb126115d00bdcea3f351fe59e8d3b85214d929592cd`

Source hash recheck หลัง testsตรง snapshotทุกไฟล์. Base packages/Go modules fetchedตาม existing project/toolchain requirements ใน approved Docker build. Runtime testsอยู่ internal network; ไม่มี source/secret mountจาก host

## Negative controls และผลที่แก้แล้ว

1. Missing receipt SELECT/INSERT บน disposable database ทำให้ `TestRestrictedRuntimeLoginCompletesOperationalWorkflow` **FAILจริง** ด้วย permission denied และ restricted receipt/replay failure. Apply forward migration15 แล้ว full race **PASS**. เก็บ `negative-missing-receipt-grants.*` พร้อม expected exit1 ไม่ซ่อน failureและไม่นับเป็น regression defect
2. Initial new exactly-once assertionผิดความสัมพันธ์ โดยเทียบ `inventory_movements.reference_id` กับ orderID; sourceใช้ receiptID. แก้ assertionให้ join goods_receiptsโดยยังคาดหวัง exactly-oneทุกชนิด. เก็บ FAILเดิมใน `assertion-correction/`; final suiteผ่านโดยไม่เปลี่ยน production behavior
3. Private credential finalize ครั้งแรกถูก sandbox ACLปฏิเสธ; ไม่เกี่ยวกับ tests. Finalizeด้วย process identityที่สร้าง ACLสำเร็จ ลบเฉพาะ generated state/env หลัง resource cleanup. ไม่มีการเปิด ACLหรือพิมพ์ secrets

## คำสั่งที่ execute จริง

Evidence root: `.local/verify/session-b-docker-p0-20261023/`. Orchestrator `run.py` บันทึก exact Docker argv/exit/time ต่อขั้นใน JSON และ redacted outputใน log; Compose configใช้ placeholder `${OWNER_PASSWORD}`/`${RUNTIME_PASSWORD}` ไม่เก็บค่าจริงใน report

```text
python run.py init
python run.py build
python run.py database
python run.py focused
python run.py snapshot
python run.py build
python run.py checks
python run.py negative
python run.py full
python run.py upgrade
python run.py rls
python run.py startup
python run.py provenance
python run.py cleanup
python run.py finalize
```

ใช้ repository interpreter `services/ai-worker/.venv/Scripts/python.exe`; Docker CLIภายนอก filesystem sandboxได้รับ escalationเฉพาะงานที่อนุมัติ. มี focused/build rerunsหลังแก้/เพิ่ม assertions ตาม logs; `full-race.log` เป็น final source run. `baseline/`, `assertion-correction/`, `pre-final-assertions/` เก็บผลก่อนหน้าแยก ไม่ใช้แทน final result

คำสั่ง Go ภายใน `verify` service บน final snapshot:

```text
go build ./...
go vet ./...
go test -race ./... -count=1 -timeout=240s -json
```

Focused race ครอบคลุม runtime role workflow (ทั้ง SET ROLEและactual LOGIN), startup guard, damaged/all-rejected receiving, receipt reads, branch/role restrictions, concurrent stock mutation และ migration downgrade guards. ผล focused15 top-level+11 subtestsผ่าน. Full suiteรวม testsใหม่ทั้งหมด (126 top-level+95 subtestsผ่าน)

เพิ่มเติม: `node --test scripts/test_generate_contracts.mjs scripts/test_receipt_read_contract.mjs scripts/test_inventory_read_contract.mjs` **15 PASS**; `node scripts/generate-contracts.mjs --check` และ `git diff --check` **PASS**. ไม่รัน frontend suiteซ้ำเพราะไม่มี frontend changes. Python58ผ่านก่อนหน้าใน environment checkpoint ไม่ได้นับเป็น runใหม่ของ Docker milestone

## Cleanup / preservation

- Compose downล้างเฉพาะ unique Session B project; containers/networks/volumesที่ติด project labelเหลือ0. tmpfsข้อมูลหมดพร้อม container; final verification imageที่สร้างถูกลบหลังตรวจID. ไม่ prune BuildKit/shared images
- Generated owner/runtime/session credentialsและ private stateถูกลบหลัง cleanup. ไม่แก้ `.env`เดิมและไม่คัดลอกลง snapshot/report
- Shared StockSense container IDsตรงเดิมก่อน/หลัง. ไม่ restart, exec หรือ query shared database
- Session A report SHA256ยัง `44e9edd7cefaf327797bdb59e0673568b03d0aa04cf001f2538e59155efa61ad`

## Session A independent handoff

อ่าน `summary.json`, `source-manifest.json`, `compose.json`, `snapshot/Dockerfile.verify`, build/image provenance, role/RLS/migration logs, `api-credential-boundary.json`, `full-race.log` และ cleanup logs. ห้ามเผยแพร่ secret/private cluster directories จาก historical evidenceอื่น

ทำซ้ำโดย copyเฉพาะ `run.py` ไป directoryใหม่ใต้ `<repo>/.local/verify/<new-run>/` แล้วใช้ current reviewed sourceที่ hashตรง manifest (initสร้างcredentials/projectใหม่):

```powershell
$script = '.local/verify/<new-run>/run.py'
try {
  foreach ($step in 'init','build','database','checks','negative','full','upgrade','rls','startup','provenance') {
    & services/ai-worker/.venv/Scripts/python.exe $script $step
    if ($LASTEXITCODE -ne 0) { throw "Verification failed at $step; preserve evidence" }
  }
} finally {
  # Run only after init created the owned project/state. Never substitute a shared project.
  & services/ai-worker/.venv/Scripts/python.exe $script cleanup
  if ($LASTEXITCODE -eq 0) { & services/ai-worker/.venv/Scripts/python.exe $script finalize }
}
```

Session Aต้องยืนยันผลอิสระและ provenanceก่อนปิด P0. Real Cognito identitiesและ signed-provider/browser matrixยัง **BLOCKED**; ต้องได้รับ designated identitiesผ่าน private channelโดยไม่ยืม user sessions. การเปลี่ยน restricted credentials/shared runtimeเป็นงานประสานแยก ไม่ได้ทำใน milestoneนี้

**Verdict: P0 READY FOR SESSION A INDEPENDENT ACCEPTANCE. ไม่ประกาศ P0 CLOSED. หยุดที่ safe checkpointนี้**
