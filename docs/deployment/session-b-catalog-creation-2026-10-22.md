# Session B — catalog creation recovery, 22 ตุลาคม 2026

สถานะ milestone: **COMPLETED_LOCAL เฉพาะ browser recovery implementation และ isolated checks**; Phase 3 ยัง **IN_PROGRESS** และระบบยังไม่ Production Ready

## ขอบเขตและความเป็นเจ้าของ

เริ่มจาก commit `5c4ddc8` และ working tree สะอาด อ่าน `AGENTS.md`, `TODO.md`, architecture, screen registry, catalog workflows, authoritative OpenAPI, migration structure, API transaction wrapper และ source/tests ที่เกี่ยวข้องก่อนแก้ไข

แจ้งขอบเขต source ที่เปลี่ยนใน chat ก่อน implementation เพื่อให้ Session A ทราบว่า catalog snapshot เปลี่ยนแล้ว ไม่แก้เอกสารหลักฐานเดิมของ Session A, auth, Go source, migrations, runtime configuration หรือ fixtures ไม่ใช้ฐานข้อมูลหรือ runtime services ของ Session A และไม่ commit/push/deploy/install dependencies

Browser verification ใช้ Vite ของงานนี้ที่ `127.0.0.1:4286`, strict port, Chromium context แยก, API interception และ output ใน `.local/session-b-catalog/browser-results/` ตัว runner ปิด Vite ใน `finally`; หลังรันไม่พบ listener ที่พอร์ตนี้ ไม่ใช่ผลรับรอง Cognito หรือ PostgreSQL

## Roadmap analysis และลำดับงาน

ตารางนี้แยกสถานะส่วนย่อยตาม source และหลักฐานเดิม ไม่ยกระดับ Phase จากการมีไฟล์ และไม่ถือว่า historical verification เป็น checks ที่รันใหม่ใน Session B

| Phase | ส่วนที่มีอยู่และสถานะ | ช่องว่าง/เงื่อนไขต่อไป |
| --- | --- | --- |
| 0 | **IN_PROGRESS** — architecture, contracts, builds มีอยู่ | runtime acceptance และ release gates ยังไม่ครบ |
| 1 | **BLOCKED** สำหรับ fresh real-provider browser acceptance; BFF/JWT/session source และ historical API evidence มีอยู่ | designated Cognito sign-in, refresh/expiry/logout และ identity matrix; ไม่เปลี่ยน auth |
| 2 | **IN_PROGRESS** — organization/branch/location/membership APIs และ UI subset | richer onboarding, settings และ administration |
| 3 | **IN_PROGRESS** — product/supplier creation/detail/guarded maintenance, metadata และ terms มีอยู่; creation recovery รอบนี้ **COMPLETED_LOCAL** | remaining lifecycle ยังไม่ครบ; real-session recovery acceptance **UNVERIFIED** |
| 4 | **IN_PROGRESS** — balances/ledger/adjustment/count source และ local evidence มีอยู่ | pending signed-session/PostgreSQL/race checks และ operational surfaces |
| 5 | **IN_PROGRESS** — CSV review/import/history มีอยู่ | native Excel parser และ full import-job lifecycle **NOT_STARTED** ตาม gap register; parser dependency/download ยังต้องตรวจและขออนุมัติตามนโยบาย |
| 6 | **IN_PROGRESS** — Python chronological forecasting และ provenance-labeled offline evaluation มีอยู่ | real observed-data accuracy, model operations/registry/scheduling **UNVERIFIED/NOT_STARTED** ตามรายการย่อย |
| 7 | **IN_PROGRESS** — forecast-based timed stockout risks มีอยู่ | shelf/overstock/lead-time alert scope ยัง **NOT_STARTED** ใน gap register |
| 8 | **IN_PROGRESS** — ranked alternatives และ constrained timed simulation subset มีอยู่ | full constrained what-if ยังไม่ครบ |
| 9 | **IN_PROGRESS** — server-priced PO/approval/release/receiving subset มีอยู่ | purchase requests, consolidation, supplier confirmation ยัง **NOT_STARTED** ใน gap register |
| 10 | **COMPLETED_LOCAL** ตามหลักฐานเดิม — ordered/versioned policies, lifecycle และ conditions | คงสถานะเดิม ไม่สร้างใหม่; ไม่อ้างว่ารันทดสอบ Go ใหม่ |
| 11 | **IN_PROGRESS** — transfers/replenishment/receipts/reservations มีอยู่ | picking/packing และ remaining operational surfaces ยังไม่ครบ |
| 12 | **IN_PROGRESS** — dashboard operational aggregates มีอยู่ | historical/effectiveness reports และ real historical analytics ยังไม่ครบ |
| 13 | **IN_PROGRESS** — tenant/branch/RLS/idempotency source มีอยู่ | signed POS connector และ real outbox consumers **NOT_STARTED** ใน gap register |
| 14 | **IN_PROGRESS** — CDK preparation มีอยู่ | deployment/network/worker operations **UNVERIFIED**; ไม่เปิด schedules หรือเพิ่ม hosting architecture |
| 15 | **IN_PROGRESS** — local test/evidence tooling มีอยู่ | current Go/PostgreSQL/race execution **BLOCKED** โดย documented host gate; recovery/load/external acceptance ยังไม่ครบ |
| 16 | **IN_PROGRESS** — acceptance/gap register มีอยู่ | production release review **BLOCKED** ด้วย prerequisite gates |

ไม่มีทั้ง Phase ใดถูกจัดเป็น **COMPLETED** แบบ production acceptance ในรอบนี้ คำว่า **COMPLETED_LOCAL** จำกัดเฉพาะขอบเขตที่ระบุ

P1 ที่เลือก: generic catalog creation สร้าง idempotency key ใหม่ทุกครั้ง หากผู้จำหน่ายถูกบันทึกแล้วแต่ response สูญหาย การส่งใหม่อาจสร้างผู้จำหน่ายซ้ำได้ เนื่องจากชื่อไม่ได้เป็น logical idempotency key ของ resource API เดิมรองรับ actor/action/role/branch-scoped idempotency ภายใน transaction อยู่แล้ว จึงแก้ browser โดยไม่เพิ่ม API, migration หรือ duplicate business service

รายการ Docker/JWKS blockers เก่าใน TODO บางข้อขัดกับ post-login runtime evidence วันที่ 22 ตุลาคม ต้องให้ Session A reconcile ตาม environment/snapshot จริง ไม่ถือรายการเก่าเป็นสถานะที่ตรวจยืนยันใหม่ใน Session B

## Implementation และ acceptance criteria

- ย้าย product/supplier creation จาก generic `CreateForm` ไป feature module; organization creation เดิมแยกตามขอบเขต
- ตรวจ current successful/idle organization membership และอนุญาตเฉพาะ organization administrator/purchasing manager; malformed/duplicate membership snapshots ปิดการสร้าง และตรวจ cache อีกครั้งก่อน network write/retry
- เก็บ immutable payload/key ตาม organization และ resource ใน QueryClient memory; serialize rapid submissions และ pending requests ข้าม remount ล็อก inputs จนยืนยันผลได้
- network failure, 5xx, malformed/foreign-tenant/mismatched success และ denial เก็บ attempt เดิม; retry ใช้ body/header/key เดิม ผล 409/422 ที่มี error code ตรงตามสัญญาเฉพาะครั้งแรกที่ยังไม่มี uncertainty จึงเปิดให้แก้ draft ได้
- 401/403 quarantine จน explicit permission refresh; uncertainty ที่เกิดแล้วไม่ถูกล้างเพราะภายหลังได้รับ conflict/validation error
- ยอมรับ success ต่อเมื่อ UUID, tenant, timestamp และค่าที่ส่งตรงกัน; invalidate เฉพาะ catalog resource ของ tenant นั้น late success หลังออกจากหน้ายังคง reconciliation attempt และไม่ reset draft ของ tenant อื่น
- คง raw integer validation, explicit zero, numeric payload และ blank-after-success; Thai/English recovery, keyboard retry และ mobile containment ผ่าน checks
- ไม่มี authoritative stock calculation, inventory mutation, credentials หรือ production data เพิ่มใน browser

การเก็บ recovery เป็น **session-memory only**: route remount และ tenant round trip ภายใน app เดิมกู้คืนได้ แต่ hard reload/tab closure ไม่รับประกัน ต้องตรวจ saved catalog ก่อนสร้างใหม่ ไม่มีการอ้างว่าเป็น durable delivery หรือ global exactly-once

## ไฟล์ที่เปลี่ยน

- `apps/web/src/app.tsx` — ประกอบ feature-owned catalog creation
- `apps/web/src/features/products/catalog-create.tsx` และ `.css` — access/recovery/response validation และ field layout
- `apps/web/src/features/products/catalog-create.test.tsx` — 23 behavioral regressions
- `apps/web/e2e/catalog-create.spec.ts` — 2 intercepted Chromium presentation/recovery checks
- `apps/web/src/i18n/workflow-actions.th.json` — ข้อความใหม่ภาษาไทย
- `TODO.md` และรายงานนี้ — milestone status, acceptance gate และ evidence; เก็บ roadmap เดิมทั้งหมด

## Checks ที่รันจริง

| คำสั่ง | ผลจริง |
| --- | --- |
| `npm run test --workspace @stocksense/web -- src/features/products/catalog-create.test.tsx --reporter=dot` ก่อน implementation | **RED: 18 failed** ตาม recovery/access gaps; invocation แรก timeout 1 วินาทีก่อนเห็นผล แล้วรันเต็มจนได้ RED นี้ |
| focused catalog/planning quantities/i18n command หลังแก้ | **73 passed / 3 files**; green attempt แรกเหลือ 1 failure ที่ test ใช้ synchronous lookup ระหว่าง permission refetch แก้ให้รอ heading โดยคง assertions ทั้งหมด |
| `npm test -- --reporter=dot` | **702 passed / 47 files**, รวม 23 catalog regressions; npm ส่ง warning ว่า reporter เป็น unknown CLI config ใน root forwarding แต่ Vitest รัน suite ครบและ exit 0 |
| `npm run typecheck` | **PASS**; รอบแรกพบ dynamic schema typing และ dictionary keys ของ implementation ใหม่ แก้แล้วรันผ่าน |
| `npm run lint` | **PASS** และรันซ้ำหลังเพิ่ม E2E ผ่าน |
| `npm run build` | **PASS**; Vite เตือน entry chunk **599.43 kB** เกิน 500 kB; ไม่ซ่อน/เปลี่ยน warning threshold |
| `go build ./...`, `go vet ./...` ที่ `services/api` | **PASS**, ใช้ project-local `GOCACHE=.local/go-build` |
| `node --test scripts/test_generate_contracts.mjs scripts/test_receipt_read_contract.mjs scripts/test_inventory_read_contract.mjs scripts/test_web_bundle.mjs` | **16 passed**, รวม source-wiring checks ที่ไม่ถือเป็น runtime tests |
| `node .local/session-b-catalog/browser-runner.mjs` | **2 passed**; runner ใช้ `playwright test e2e/catalog-create.spec.ts --workers=1 --reporter=line --output=<task-owned-path>` กับ base URL พอร์ต 4286; ตรวจ 1280/390px, tenant round trip, Thai switch, Enter retry, exact body/key และ blank reset |
| `git diff --check` และ final source/diff review | **PASS** ในขอบเขต milestone; ไม่พบ unrelated working-tree edits ระหว่าง review |

Logs: `.local/session-b-catalog-red.log`, `.local/session-b-catalog-green.log`, `.local/session-b-web-tests.log`, `.local/session-b-catalog/browser.log` ภาพ desktop/mobile อยู่ใน `.local/session-b-catalog/browser-results/` และได้เปิดดูภาพ mobile แล้ว

ไม่ได้รัน Go test/race/PostgreSQL integration: รักษา documented Smart App Control restriction ไม่ retry executable ที่ถูกบล็อกและไม่ย้าย environment เพื่อหลบ policy ไม่ใช้ DB ของ Session A ไม่รัน Python/CDK checks เพราะไม่ได้เปลี่ยน worker/infra ไม่รัน full real-session E2E เพราะ fresh identity prerequisite ยังไม่ครบ

## สิ่งที่ Session A ต้องตรวจ

หลังรับ source snapshot ใหม่ ให้ตรวจ product/supplier creation ด้วย real Cognito identities บนฐานข้อมูลทดสอบแยก: lost-response same-key replay ต้องได้ resource UUID เดิม, audit/outbox ไม่เพิ่มซ้ำ, cross-tenant/forbidden-role denials ไม่เพิ่มข้อมูล, role/branch-authority change ระหว่าง uncertainty ต้องรักษา scoped-idempotency conflict ของ API และ saved catalog ใช้ต่อกับ supplier terms/import/purchasing ได้ Catalog เป็น organization-wide resource; ไม่เพิ่ม branch ownership หรือห้าม branch-restricted catalog roles โดยไม่มีสัญญารองรับ

หลักฐาน browser ที่ intercept HTTP ไม่สามารถยืนยัน DB persistence, tenant isolation ฝั่ง server, RLS หรือ transaction atomicity ได้ ผลการเปลี่ยนแปลงรอบนี้จึงไม่ปิด gate เหล่านั้น

## งานถัดไปและ blockers

งานถัดไปตาม P1/P2: กำหนด acceptance ของ remaining product/supplier lifecycle ก่อน dependent procurement/import; ออกแบบ active/inactive behavior และ saved-order snapshot preservation จาก model เดิม แล้วทำ backend/contract/UI ด้วย regression coverage

ก่อนเริ่ม lifecycle ที่เพิ่ม schema/business mutations ต้องมี approved Go/PostgreSQL execution path และ isolated database ของ Session B เพื่อพิสูจน์ dependency/transaction/authorization tests ไม่ใช้ build/vet แทน tests ส่วน native Excel ยังต้องกำหนด ZIP/worksheet limits, exact cell/formula/date policy และตรวจ dependency/advisory/download approval ตาม TODO เดิม จึงไม่ติดตั้ง parser หรือเปิด scope ที่มี acceptance prerequisites ขาดใน milestone นี้
