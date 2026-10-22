# Session B — Barcode and unit metadata read recovery

วันที่ 2026-10-22. **LOCAL FRONTEND VERIFIED; P0 NOT RESOLVED; Phase 3 IN_PROGRESS.** ไม่เปลี่ยน database, credentials, runtime, fixtures หรือหลักฐานของ Session A ไม่ commit/push/deploy

## งานที่ทำและสาเหตุ

Barcode/unit collections เดิมตรวจเพียง display types จาก HTTP แต่ shared cache ข้าม validation ได้; foreign tenant/product หรือ duplicate UUID ยัง render ได้ และ `{items:null}` ทำให้หน้า crash. Cached rows และ creation forms ยังแสดงระหว่าง failed/paused read; การตอบกลับสำเร็จหลัง read denial ล้าง original attempt ได้

- เพิ่ม `product-metadata-read.ts` สำหรับ barcode/unit เท่านั้น ตรวจ HTTP และ raw shared cache ด้วย tenant/product UUID, unique row UUID และ 21-row lookahead envelope เดียวกัน Barcode ต้องเป็น string 1–128 Unicode code points ไม่มี whitespace/control; unit name ต้อง trim แล้ว ยาว 1–30 code points และ conversion เป็น safe integer 1–1000000000000
- ซ่อน rows/forms ระหว่าง pending/fetching/paused/error และหลัง 401/403. Denial state อยู่ตาม tenant/product/kind ข้าม paging/remount; favorable cache ไม่ปลดเอง ต้อง explicit retry ที่อ่านสำเร็จสดพร้อม current successful/idle/valid cache และ denial generation ตรงกัน
- Creation form controller ยัง mounted เพื่อรักษา raw draft, integer text และ immutable body/key. ก่อนส่งและก่อนยืนยัน late success ต้องตรวจ live read readiness พร้อม current authority เดิม ถ้าอ่านไม่ได้จะคง original attempt ไว้ reconcile
- แก้ metadata fixtures ให้มี UUID/organization/product/timestamps ตรง persisted contract โดยรักษา assertions เดิม รวม lookahead/paging และ leading-zero barcode
- แก้ test gap จาก independent category review: paused case ต้อง offline ก่อน invalidation และ assert actual `fetchStatus=paused`; เพิ่ม denied + explicit offline retry + resumed fresh-success case. ลบ custom reconnect subscription ที่ไม่จำเป็น ให้ TanStack Query resume paused request ตามปกติ

ไม่มีการเปลี่ยน API/SQL contracts, authorization, idempotency wrapper, stock, ledger หรือ audit/outbox. งานนี้ไม่ครอบคลุม full product chooser/detail validation ใน parent metadata workspace และไม่รับรอง backend lifecycle acceptance

## ไฟล์ที่เปลี่ยนใน milestone นี้

- `apps/web/src/features/products/product-metadata-read.ts` (ใหม่)
- `apps/web/src/features/products/product-metadata-read.test.tsx` (ใหม่)
- `apps/web/src/features/products/product-metadata-creation.tsx`
- `apps/web/src/features/products/product-metadata.tsx`
- `apps/web/src/features/products/product-metadata.test.tsx`
- `apps/web/src/features/products/category-metadata-read.ts`
- `apps/web/src/features/products/category-metadata-read.test.tsx`
- `TODO.md`, `docs/workflows/catalog-lifecycle.md`, report นี้

## ผลทดสอบที่รันจริง

| Check | ผล |
|---|---|
| Initial RED barcode/unit | **32 failed / 32** ตาม defect จริง รวม unsafe network/cache/read/late-write |
| Category + barcode/unit read focused ล่าสุด | **PASS 52** (18 category + 34 metadata) |
| Related metadata/category/creation ระหว่างพัฒนา | **PASS 122 / 4 files** ก่อนเพิ่ม combined offline tests 2 กรณี |
| Full web หลัง tests ทั้งหมด | **PASS 1028 / 58 files** |
| Typecheck | **PASS exit 0** |
| ESLint | **PASS exit 0**, `--max-warnings=0` |
| Production build | **PASS exit 0**; existing Vite >500kB warning ยังอยู่ |
| Generated-contract drift | **PASS**, artifacts current |
| Contract/inventory/receipt/bundle | **PASS 18/18** |
| Static read-only reviewer | ไม่พบ concrete defect; ข้อเสนอ combined offline retry regression เพิ่มและรันผ่านแล้ว |

Commands จาก root:

```powershell
npm run test --workspace @stocksense/web -- src/features/products/product-metadata-read.test.tsx src/features/products/category-metadata-read.test.tsx
npm test
npm run typecheck
npm run lint
npm run build
node scripts/generate-contracts.mjs --check
node --test scripts/test_generate_contracts.mjs scripts/test_inventory_read_contract.mjs scripts/test_receipt_read_contract.mjs scripts/test_web_bundle.mjs
git diff --check
```

Logs: `.local/session-b-product-metadata-read/` (`web-red.log`, `web-focused.log`, `web-related-green.log`, `web-full-final.log`, `typecheck.log`, `lint.log`, `web-build.log`, `contracts-drift.log`, `contracts.log`). Category review regression ยังอยู่ใน `.local/session-b-category-metadata-read/`

## P0, Session A และงานถัดไป

P0 fixes และ historical isolated SQL evidence อยู่ที่ `docs/deployment/session-b-database-security-2026-10-22.md`: intended `stocksense_runtime`, migration credentials แยก, role guard ทุก environment, migration 15 ซ่อม receipt SELECT/INSERT และ FORCE RLS เดิม. **ไม่ได้รัน SQL security suite ซ้ำใน milestone นี้** และ shared API actual runtime role ยัง UNVERIFIED

Go tests/startup/receiving/branch RBAC/race ถูก Smart App Control บล็อก; repository Python และ Python-supervised browser ถูก Windows Application Control บล็อก. ไม่มีการ retry/bypass หรือเปลี่ยน interpreter เพื่อหลบ policy. Signed identities และ coordinated restricted isolated runtime ยังจำเป็นก่อนปิด P0

Session A ควรตรวจ hashes/source และรัน receiving, cross-tenant/no-context denial, branch restrictions, stock-ledger reconciliation, rollback และ same-key single audit/outbox ด้วย approved execution บน database/identities แยก. Frontend tests และ static contract checks ไม่ใช่หลักฐาน backend authorization PASS

Archive/restore ยังขาด state/version/contracts และ downstream eligibility หลาย workflow ตาม `docs/workflows/catalog-archive-readiness.md`; ยังไม่เพิ่ม unverified transitions ขณะ Go/PostgreSQL acceptance ใช้ไม่ได้. งานอิสระถัดไป: ตรวจ product chooser และ selected-product read boundary ใน Product Metadata ซึ่งยังใช้ display-only/raw cache บางเส้นทาง โดยรักษา mounted mutation recovery. Catalog pagination/search/category filtering ที่มีอยู่ไม่ต้องสร้างใหม่
