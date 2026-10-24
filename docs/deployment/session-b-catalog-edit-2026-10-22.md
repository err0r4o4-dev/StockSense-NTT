# Session B Milestone 2 — Product/Supplier Edit Recovery

22 ตุลาคม 2026. ผลงานผ่าน **local frontend verification** เท่านั้น; Phase 3 ยัง **IN_PROGRESS** และไม่ประกาศ Production Ready

## Implemented features

ตรวจ source/Roadmap ที่ commit `2ec9b37` ด้วย working tree สะอาด พบว่า product/supplier Edit, expected-value conflict guards, product search และ reference pagination มีอยู่แล้ว จึงเลือกแก้ P1: edit handlers เดิมส่ง key ใหม่เมื่อบันทึกซ้ำหลัง response สูญหาย และเปิดให้ทิ้ง draft ก่อนยืนยันผลได้

เพิ่ม feature-owned recovery hook ที่ใช้ร่วมกันเฉพาะ product/supplier detail edits:

- เก็บ draft ที่ validate แล้ว, body, expected snapshot และ key เดิม ตาม organization/resource/record ใน QueryClient memory
- serialize rapid saves และ pending remounts; ล็อก inputs/save/discard ระหว่าง pending/uncertain; auto-reopen attempt เมื่อเลือก record เดิมอีกครั้ง
- network/5xx/malformed/foreign-tenant/wrong-record/mismatched-value responses คง uncertainty; retry ใช้ body/key เดิมแม้ GET ล่าสุดเปลี่ยนแล้ว
- คง first definitive conflict/reload และ validation correction; conflict/validation error ที่มาหลัง unknown outcome ไม่อนุญาต replacement/reload
- ตรวจ current successful/idle catalog membership ก่อนส่ง; malformed/duplicate memberships ปิดการเขียน; 401/403 quarantine จน explicit access refresh สำเร็จ
- ยืนยันเฉพาะ saved UUID/tenant/values ที่ตรงกัน และ product unit เดิม; late completion หลังเปลี่ยน tenant/record/สิทธิ์ไม่ปิดหรือยืนยัน draft อื่น
- refresh detail/reference/planning หลัง confirmation เพราะ replay response อาจเป็น snapshot ก่อน remote edit ที่ใหม่กว่า; คง exact integer inputs และ Thai/English recovery

Recovery อยู่เฉพาะ memory ของ app session ไม่รับประกัน hard reload/tab closure/crash/cross-tab delivery หลัง reload ต้องตรวจ saved details ก่อนแก้ไขใหม่ Expected-value guards เดิมยังไม่ใช่ monotonic versions และไม่ตรวจ ABA

API, Go business logic, database schema, permissions, tenant RLS, atomic audit/outbox wrapper และ Milestone 1 creation implementation ไม่ถูกเปลี่ยน ไม่มี commit/push/deploy/dependency installation

## Modified files

- `apps/web/src/features/products/catalog-edit-recovery.tsx` — shared edit reconciliation/access helpers และ status controls
- `apps/web/src/features/products/product-maintenance.tsx`, `supplier-details.tsx` — integrate recovery, keyed scope boundaries, validated confirmations
- `apps/web/src/features/products/catalog-edit-recovery.test.tsx` — 42 new behavioral regressions
- `apps/web/src/features/products/product-maintenance.test.tsx`, `supplier-details.test.tsx` — เติม UUID/organization/timestamp/membership fixtures ให้ตรง API ที่ validation ตรวจจริง โดยเก็บ exact payload, conflict, readonly, bounds และ tenant assertions เดิมทั้งหมด
- `apps/web/e2e/catalog-edit.spec.ts` — 4 new intercepted presentation tests
- `apps/web/src/i18n/workflow-actions.th.json` — recovery/access messages ภาษาไทย
- `docs/workflows/catalog-lifecycle.md`, `product-metadata.md`, `supplier-catalog.md` — actual coverage, acceptance และ recovery behavior
- `TODO.md` และรายงานนี้ — ขอบเขต milestone/gates

Unit-test fixtures ที่ปรับเป็น fixture ภายใน tests สองไฟล์ข้างต้น ไม่ใช่ runtime fixtures ของ Session A ไม่แก้ Session A evidence, runtime configuration, services หรือ databases

## Tests passed / failed / blocked

| คำสั่ง | ผลจริง |
| --- | --- |
| `npm run test --workspace @stocksense/web -- src/features/products/catalog-edit-recovery.test.tsx --reporter=dot` ก่อน implementation | **RED: 24 failed / 2 passed**; 2 passing cases เป็น conflict/reload ที่มีอยู่แล้ว ส่วน failures ครอบคลุม missing retry, unlocked draft, duplicate submission, missing remount/scope/access/response safeguards |
| คำสั่งเดิมหลัง implementation | **26 passed**; หลังเพิ่ม boundary cases **40 passed**; อีก 2 record-switch cases รวมใน full suite ด้านล่าง |
| `npm run test --workspace @stocksense/web -- src/features/products --reporter=dot` | **116 passed / 6 files** ใน checkpoint ก่อนเพิ่ม cases ชุดสุดท้าย; คง existing exact-input/conflict assertions |
| `npm test` | **744 passed / 0 failed / 48 files**, รวม 42 new recovery regressions และ Milestone 1 creation regressions |
| `npm run typecheck` | **PASS**; production build รอบท้ายทำ TypeScript build อีกครั้ง |
| `npm run lint` | **PASS**, รอบท้ายหลังเพิ่ม tests/E2E ผ่าน |
| `npm run build` | **PASS**; Vite เตือน entry chunk **605.88 kB** เกิน 500 kB ไม่เปลี่ยน warning threshold |
| `go build ./...`, `go vet ./...` ที่ `services/api` ด้วย project-local `.local/go-build` | **PASS**; ไม่ใช่ผล Go test |
| `node --test scripts/test_generate_contracts.mjs scripts/test_receipt_read_contract.mjs scripts/test_inventory_read_contract.mjs scripts/test_web_bundle.mjs` | **16 passed / 0 failed**, รวม checks ที่ระบุ source-wiring only; ไม่ยกระดับเป็น runtime evidence |
| `node .local/session-b-edit/browser-runner.mjs` | **6 passed / 0 failed**: 4 new product/supplier edit cases และ 2 existing creation cases ที่ 1280/390px; lost-response recovery, exact body/key, route remount, locale switch, keyboard retry และ containment |
| `git diff --check` และ final source/diff review | **PASS** ในขอบเขต milestone |
| Go unit/race/PostgreSQL integration และ fresh real-Cognito browser acceptance | **BLOCKED / NOT RUN**: ไม่มี approved generated-Go execution path, Session B-owned isolated database และ designated real identities ที่จำเป็นใน session นี้ ไม่ retry Smart App Control denial และไม่ใช้ environment ของ Session A |
| Python/CDK checks | **NOT RUN**: worker/infra ไม่ได้เปลี่ยน |

Browser runner ใช้ strict port `127.0.0.1:4287`, task-owned Vite และ Chromium contexts/API interception ไม่มี Go fixture/DB/provider/runtime services ของ Session A เริ่ม browser จาก local Playwright CLI แล้วปิด Vite ใน `finally`; ตรวจหลังรันไม่พบ listener ที่พอร์ตนี้ ไม่รับรอง Cognito/JWT/DB persistence/RLS/audit/outbox จาก intercepted tests

หลักฐาน ignored local: `.local/session-b-edit-red.log`, `.local/session-b-edit-green.log`, `.local/session-b-edit-products.log`, `.local/session-b-edit-web.log`, `.local/session-b-edit-build.log`, `.local/session-b-edit/browser.log` และ screenshots ใต้ `.local/session-b-edit/browser-results/` เปิดดูภาพ product/supplier 390px แล้ว

## Remaining Phase 3 work

Coverage/acceptance ราย operation อยู่ใน `docs/workflows/catalog-lifecycle.md`:

- Archive/Restore ยังไม่มี state/migration/API/UI และต้องกำหนด downstream purchasing/import/planning/history behavior; ไม่ทำ browser-only flags หรือ hard delete
- Supplier server search, category/status filters และ complete catalog-directory pagination ยังมีช่องว่าง; product search/reference pagination ที่มีอยู่ไม่ถูกสร้างซ้ำ
- Current real-session/PostgreSQL/race acceptance, saved purchase-snapshot preservation และ authority/idempotency behavior ยังไม่ถูกปิด gate ด้วย frontend tests
- Barcode/unit lifecycle ยังเป็น subset ตามเอกสารเดิม ไม่ถือว่า delivered จาก detail-edit recovery

## Findings for Session A

รับ snapshot ใหม่ของ editors/hook แล้วตรวจใน environment ทดสอบแยก:

1. จำลอง commit สำเร็จแต่ response สูญหาย จากนั้น PATCH body/key เดิมต้อง replay response เดิมก่อน expected-value comparison; มี catalog mutation/audit/outbox เพียงครั้งเดียว
2. เปลี่ยนข้อมูลด้วยอีก actor หลัง commit เดิม แล้ว retry ต้องยืนยัน saved operation เดิมและ refresh current reads โดยไม่เขียนทับ remote change ที่ใหม่กว่า
3. ตรวจ forbidden-role/tenant denials, membership revocation และ role/branch-authority changes ระหว่าง uncertainty; คง scope-bound replay/conflict ของ server ไม่มี browser authority bypass
4. คง product UUID/base unit/balances/ledger/sales/terms และ existing PO supplier/price snapshots; current planning/new drafts เท่านั้นที่ใช้ค่าที่แก้ตาม contract เดิม

Catalog เป็น organization-wide resource ไม่เพิ่ม branch ownership ขึ้นใหม่ และไม่ได้สื่อสารออกนอก session หรือส่งหลักฐานผ่านบริการภายนอก

## Recommended next milestone

งานอิสระที่ทำต่อได้: complete catalog-directory paging ด้วย stable `limit/offset` API เดิมและ loading/error/empty/tenant states ก่อน supplier search/filter ที่ต้องเพิ่ม backend contract

Archive/Restore เป็นงาน lifecycle ถัดไปเมื่อมี approved Go/PostgreSQL execution path และ database แยก พร้อม acceptance ของ archived references/stock/history ไม่ปิด Phase 3 จาก milestone นี้
