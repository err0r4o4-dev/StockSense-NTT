# Session B — Branch/location directory pagination

วันที่ 2026-10-22. **LOCAL FRONTEND VERIFIED; P0 NOT RESOLVED; Phase 2/3 IN_PROGRESS.** ไม่เปลี่ยนฐานข้อมูล, shared runtime, credentials หรือ Session A evidence ไม่ commit/push/deploy

## 1. Scope and gap

หน้า `/locations` เดิมใช้ `DataState` กับ `GET /branches` และ `GET /locations` แบบ first-page-only จึงไม่แสดงข้อมูลเกินค่า default limit และ malformed list ทำให้ component crash (`Cannot read properties of undefined/null (reading 'length')`) แทนการซ่อนข้อมูลอย่างปลอดภัย

API เดิมรองรับ `limit/offset` และ stable `name,id` ordering อยู่แล้ว งานนี้ใช้สัญญาเดิม ไม่เพิ่ม endpoint, schema, mutation หรือ client authorization

## 2. Implemented

- เพิ่ม `apps/web/src/features/locations/location-directory.tsx` แยก directory branches/locations ด้วย query key และ offset อิสระ
- ขอ 21 แถว แสดง 20 แถว ใช้แถว lookahead สำหรับ next page, stable previous/refresh และ offset สูงสุด 100000 โดยไม่สร้าง total
- ตรวจ UUID, text bounds, enum, tenant organization, duplicate IDs และ malformed envelopes ก่อน render รวม shared cache ปัจจุบัน
- ซ่อนข้อมูลเก่าระหว่าง pending/fetching/paused/error; retry เป็น explicit และ denial 401/403 ผูกกับ resource+tenant ข้าม cache replacement/remount จน fresh valid retry
- ใส่ `AbortSignal`, organization header, tenant-keyed component reset และไม่ยิง request เมื่อไม่มี organization
- คง creation forms/controllers เดิมและ draft ของ branch/location ระหว่าง paging/read recovery; เพิ่ม `location-directory.css`
- ปรับ `apps/web/src/features/operations.tsx` ให้ใช้ directory component แทน first-page `DataState`
- เพิ่ม Thai labels ใน `apps/web/src/i18n/common.th.json`
- เพิ่ม `apps/web/src/features/locations/location-directory.test.tsx` ครอบคลุม pagination/lookahead, malformed/shared cache, pending/paused, denial/remount, cancellation, tenant reset, locale และ drafts
- เพิ่ม `branch-choice-contract.ts` ใช้ branch schema ร่วมกันระหว่าง directory และ Create location chooser; เปิด validated pagination เดิมใน chooser เพื่อเลือกสาขาที่ 101 ได้ โดยไม่เปลี่ยน generic selector หรือรูปแบบ POST
- เพิ่ม `location-branch-choice.test.tsx` พิสูจน์เลือก/ส่ง UUID สาขาที่ 101 พร้อม draft เดิม และ explicit recovery หลัง malformed/foreign continuation โดยไม่สูญเสียสาขาที่เลือก
- เพิ่ม `docs/workflows/branches-locations.md` และอัปเดต `TODO.md`

## 3. Security and data boundaries

หน้าจอไม่สรุปสิทธิ์จากข้อมูลที่อ่านได้; Go ยังคงเป็นผู้ตรวจ membership, tenant และ branch scope. Branch response ที่ไม่มี `organization_id` ถูกตรวจตามสัญญาปัจจุบัน ส่วน location ต้องตรง organization UUID. ไม่แก้ RLS, role grants, transaction, stock ledger, audit/outbox หรือ mutations

P0 source fixes เดิมยังคง: `stocksense_runtime` restricted/non-owner/NOBYPASSRLS, migration/runtime credential separation, receipt item SELECT/INSERT และ FORCE RLS. Actual runtime remains unverified.

## 4. Verification

| Check | Result |
|---|---|
| Initial malformed-directory RED | 28 failed / 0 passed; existing DataState crash reproduced |
| Focused directory suite | PASS 28 tests |
| Branch chooser RED | 3 failed / 0 passed; ไม่มี Load more branches ใน implementation เดิม |
| Related directory/chooser/reference suites | PASS 49 tests / 3 files |
| Full web suite รอบแรก / รอบสุดท้าย | PASS 1143 / 63 files; final PASS 1146 / 64 files |
| Typecheck | PASS exit 0 |
| ESLint | PASS exit 0 |
| Build | PASS exit 0; existing Vite >500kB warning, entry 664.91kB |
| OpenAPI drift | PASS artifacts current |
| Contract/inventory/receipt/bundle checks | PASS 18/18 |
| `git diff --check` | PASS exit 0 (existing CRLF notices only) |
| Go tests/startup/race | BLOCKED Smart App Control; not retried/bypassed |
| Python/supervised browser | BLOCKED Windows Application Control; no interpreter substitution |
| Isolated PostgreSQL SQL recheck | BLOCKED: Docker CLI 29.8.2 available but Docker Engine pipe absent; no container/runtime touched |
| Signed-session/API/RLS/branch acceptance | BLOCKED approved execution, isolated identities and coordinated runtime required |

Logs and checks: `.local/session-b-location-directory/` (`web-red.log`, `web-green.log`, `web-full.log`, `typecheck.log`, `lint.log`, `build.log`, `contract-drift.log`, `contracts.log`, `diff-check.log`). The red log is preserved as failure evidence.

Final verification หลังเชื่อม branch chooser: `web-branch-red.log`, `web-branch-related.log`, `web-full-final.log`, `typecheck-final.log`, `lint-final.log`, `build-final.log`, `contract-drift-final.log`, `contracts-final.log` และ `diff-check-final.log` ผลก่อนหน้าถูกเก็บไว้ไม่เขียนทับ

Commands จาก root:

```powershell
npm run test --workspace @stocksense/web -- src/features/locations/location-directory.test.tsx
npm run test --workspace @stocksense/web -- src/features/locations/location-branch-choice.test.tsx src/features/locations/location-directory.test.tsx src/features/reference-selects.test.tsx
npm test
npm run typecheck
npm run lint
npm run build
node scripts/generate-contracts.mjs --check
node --test scripts/test_generate_contracts.mjs scripts/test_inventory_read_contract.mjs scripts/test_receipt_read_contract.mjs scripts/test_web_bundle.mjs
git diff --check
```

## 5. Session A handoff

Session A report was not modified. Current SHA-256 remains `44E9EDD7CEFAF327797BDB59E0673568B03D0AA04CF001F2538E59155EFA61AD`.

Session A should reverify actual signed-session reads for tenant and branch-restricted memberships, pagination against server ordering, malformed/error recovery and response provenance. Frontend tests do not prove API RLS or branch authorization.

ตรวจ branch choice หลัง 100 รายการและ POST location ด้วย saved branch UUID จริงด้วย; current generic creation ยังคงไม่มี immutable-attempt recovery guarantee งานนี้ไม่อ้างว่าเพิ่ม mutation idempotency recovery แล้ว

## 6. Remaining work

P0 restricted runtime receiving/ledger/rollback/audit-outbox and Go/race acceptance remain open. Phase 3 archive/restore/status filtering still lacks authoritative backend state/version/contracts and downstream rules. Existing catalog pagination/search/category filtering remains locally implemented but signed-session/Go/PostgreSQL acceptance is pending.

## 7. Next milestone

ตรวจ branch/location creation safe retry ต่อ: source ของ `ApiForm` เรียก `apiRequest` โดยไม่มี retained key ทำให้แต่ละ submit สร้าง key ใหม่ และ fields ยังแก้ได้หลัง ambiguous error ต้อง reproduce ก่อนแก้ โดยคง admin/tenant/branch authority และ server transaction wrapper เดิม ไม่อ้างว่าสร้าง duplicate ในฐานจริงแล้ว P0 runtime acceptance ยังคงลำดับแรกเมื่อ approved execution และ isolated identities พร้อม
