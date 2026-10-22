# Session B — Product Category Filtering

วันที่ 2026-10-22; baseline `310fbbd4c67a14ce66c124bd316331a00b386ea7` พร้อมงานก่อนหน้าที่ยังไม่ commit. **IMPLEMENTED / SQL AND FRONTEND VERIFIED; BROWSER AND FULL API ACCEPTANCE BLOCKED. Phase 3 IN_PROGRESS; P0 NOT RESOLVED.**

## ขอบเขตและพฤติกรรม

`GET /api/v1/products` รองรับ optional `category_id`: ไม่ส่งหมายถึงทั้งหมด, UUID หมายถึงหมวดหมู่นั้น, `none` หมายถึง `category_id IS NULL` ค่าว่าง/ซ้ำ/ผิดรูปแบบและ malformed query encoding ตอบ 422; UUID ที่ไม่มีอยู่หรือต่างองค์กรได้รายการว่างโดยไม่มี category existence lookup เก็บ tenant predicate, route transaction/membership, FORCE RLS และ read permissions เดิม รวม organization-wide catalog สำหรับ branch-restricted readers

SQL กรองก่อน limit/offset เรียง `sku,id` เช่นเดิม รวมกับ search SKU/name แบบ `ILIKE` เดิมได้ `%`, `_` และ backslash ยังคง PostgreSQL pattern semantics ต่างจาก supplier search ที่เป็น literal ไม่มี migration/role/grant/policy changes ไม่มี mutation, stock, audit/outbox หรือ same-key retry changes

Product Directory มีตัวเลือกทุกหมวดหมู่/ไม่มีหมวดหมู่/หมวดหมู่ที่บันทึกไว้ เลือกหมวดหมู่เกิน 20 รายการแรกได้ด้วย choice pagination แยก (ขอ 21 แสดง 20; offset cap 100000) เปลี่ยนตัวกรอง reset product offset; เปลี่ยนหน้าตัวเลือกไม่เปลี่ยน filter; refresh/locale คง filter; tenant remount ล้าง state ใช้ query key รวม filter และ AbortSignal ยกเลิกผลเก่า

ตรวจ UUID/org/name/duplicate/page bounds ของทุก category choice รวม lookahead และตรวจ product response ทั้งหน้าว่าตรง filter ปฏิเสธ response ที่ละเลย category filter รวม sentinel ด้วย ซ่อน cached category names ระหว่าง loading/paused/error ใช้ generic selected option เมื่อไม่อยู่หน้าตัวเลือกปัจจุบัน ไม่ auto-clear filter เมื่อ choices โหลดไม่สำเร็จเพื่อไม่ขยายผลการค้นหาโดยปริยาย

OpenAPI Products operation เป็น authoritative source; generator ไม่เขียนทับเป็น generic list และ Swagger JSON/YAML ตรง source ไม่มี total/next_offset ที่ server ไม่ได้ส่ง

## ผลตรวจที่รันจริง

| Check | ผล / หลักฐาน |
| --- | --- |
| Baseline category production SQL | RED: query เดิมไม่กรองหมวดหมู่; `sql-red.json/log`, owned cleanup=true |
| Baseline new frontend controls | RED 10 failures / 26 existing passes เพราะไม่มีตัวกรอง; `web-red.log` |
| New authoritative contract regression | RED เพราะ Products ยังเป็น generic operation; `contract-red.log` |
| Production query on isolated PostgreSQL 16 restricted login | **PASS 36 checks** รวม 19 setup + 17 category checks; `sql-final.json/log`, cleanup=true |
| `npm test` | **PASS 792 / 49 files**; `web-final.log` |
| `npm run typecheck`, `npm run lint`, `npm run build` | **PASS exit 0**; `typecheck-final.log`, `lint-final.log`, `build.log`; Vite มี existing chunk warning >500 kB |
| Generated contracts drift / contract and bundle checks | **PASS current / 18 checks**; `drift.log`, `contracts.log` |
| `go -C services/api build ./...`, `go -C services/api vet ./...` | **PASS exit 0** ด้วย project-local GOCACHE; `go-build.log`, `go-vet.log` |
| Go parser/full-handler/RBAC/revocation/race/startup/receiving | **BLOCKED** Smart App Control; เพิ่ม Go regressions แต่ไม่ได้ execute |
| Updated category Chromium cases / Python regressions | **BLOCKED**: Windows Application Control ปฏิเสธ repository Python interpreter ระหว่างเตรียม follow-up checks; ไม่ retry หรือเปลี่ยน binary/environment เพื่อหลบ policy |
| Signed Cognito acceptance / shared restricted runtime rollout | **BLOCKED / NOT EXECUTED**; ต้อง designated identities, approved Go execution และ coordinated runtime replacement |

หลักฐานอยู่ `.local/session-b-category-filter/`. Full suite รอบแรก 791 PASS/1 FAIL เพราะ assertion ใหม่ไม่รอ asynchronous paused-query notification; แก้เป็น `waitFor` โดยไม่เปลี่ยน production behavior Typecheck รอบแรกพบ Testing Library options ที่ไม่รองรับใน tests ใหม่ แก้แล้ว final suite/typecheck ผ่านครบ เก็บ failed logs เดิมไว้ ไม่ซ่อนผล

SQL command ที่รันก่อน Python ถูก block:

```powershell
& services/ai-worker/.venv/Scripts/python.exe scripts/verify_database_security.py --check catalog-category --output .local/session-b-category-filter/sql-final.json
```

ใช้ existing installed image `--pull=never --network none --tmpfs`, ไม่มี host port/shared volume ไม่รับ existing DB URL verifier extract production query จริงและ PREPARE/EXECUTE ด้วย restricted login: category/all/none, filter-before-paging/exhaustion, SKU/name/wildcards, empty/unknown/foreign category, missing/foreign tenant context และ no operational writes เก็บ source/SQL/migration hashes และยืนยันหยุดเฉพาะ owned container แล้ว SQL ไม่รับรอง Go parser/handler/branch authority

Browser specs เพิ่ม category paging/selection/reset/refresh/locale และ desktop/mobile screenshot assertions แล้ว แต่ **ยังไม่ได้รัน category browser cases** ผล 8 browser cases ของ supplier milestone ก่อนหน้าเป็นหลักฐานเฉพาะ source รอบนั้น ไม่ใช้แทนผลรอบนี้ Python unit passes ก่อนหน้าก็ไม่ใช่ acceptance ของ verifier ที่เพิ่มใหม่

## ไฟล์ที่เปลี่ยนและ Session A handoff

Independent read-only static review ของ API/parser/SQL, UI/query state, contracts และ verifier **ไม่พบ concrete defect**; reviewer ไม่รัน checks เพิ่มและไม่รับรอง browser/Go execution ที่ยัง BLOCKED

- Backend: `product_directory.go`, `product_directory_test.go`, GET products ใน `catalog.go`
- Frontend: `catalog-category-filter.tsx`, `catalog-directory.{tsx,css,test.tsx}`, `common.th.json`, `catalog-directory.spec.ts`
- Contract/verifier: `packages/contracts/openapi.json`, generated Swagger JSON/YAML, generator/contract test และ `verify_database_security.py`
- Tracking: TODO และ lifecycle coverage register

Session A ตรวจ hashes และรัน SQL verifier ซ้ำไป evidence directory ของตนได้เมื่อ interpreter execution ได้รับอนุมัติ สำหรับ Go acceptance ให้รัน `TestProductCategoryFilterRejectsAmbiguousInput`, `TestProductDirectoryFiltersBeforePagingAndCombinesExistingSearch`, `TestProductCategoryReadPreservesMembershipAndBranchRules` บน isolated migrated database พร้อม regression/race และ signed-session/restricted-runtime matrix แยก การอ่านหมวดหมู่ไม่เปลี่ยน branch ownership ของ catalog

P0 A-001/A-002 source/SQL fixes และ fresh/upgrade 72 checks ยังมีรายละเอียดใน `session-b-database-security-2026-10-22.md` แต่ actual API role rollout/startup/receiving/branch/race ยังไม่ได้รับรอง จึงไม่ปิด P0 ไม่แก้ Session A evidence/database/services/fixtures, `.env`, host policy ไม่มี commit/push/deploy

งานถัดไป: ตรวจและเติม product search control ใน directory เพื่อใช้ existing server SKU/name search ร่วมกับ category filter โดยคง metadata selectors และ mutation recovery เดิมไว้ Archive/restore/status ยังต้องมี authoritative lifecycle/downstream rules และ acceptance เพิ่ม
