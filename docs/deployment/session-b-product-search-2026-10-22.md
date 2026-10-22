# Session B — Product Directory Search

วันที่ 2026-10-22; **FRONTEND VERIFIED / BROWSER AND API ACCEPTANCE BLOCKED. Phase 3 IN_PROGRESS; P0 NOT RESOLVED.**

Product Directory เดิมยังไม่มีช่อง search แม้ API และ metadata selector รองรับแล้ว เพิ่ม explicit submit/clear เพื่อส่ง existing `search` ไป server ร่วม `category_id` ก่อน pagination คง case-insensitive SKU/name ILIKE semantics รวม `%`, `_`, backslash และช่องว่างตามที่กรอก ไม่เปลี่ยนเป็น supplier literal search และไม่เพิ่ม backend limit ที่ไม่มีอยู่ใน contract

ส่งเมื่อ submit; reset product offset เป็นศูนย์; คง applied term ระหว่าง product/choice paging, refresh, category change และ locale; clear search คงหมวดหมู่; tenant remount ล้าง search/filter แยก query keys/cancellation/error concealment และ validated pages เดิม ใช้ empty message ของ product ไม่มีการค้นเฉพาะ cached page หรือเปลี่ยน mutation/retry behavior

ไฟล์: `catalog-directory.tsx`, `catalog-directory.test.tsx`, `common.th.json`, `catalog-directory.spec.ts`, TODO และ lifecycle register ไม่มี backend/schema/grant changes หลัง category milestone

| Check ที่รันจริง | ผล |
| --- | --- |
| New search regression ก่อนแก้ | RED 3 missing-control failures / 38 existing passes; `.local/session-b-product-search/web-red.log` |
| Focused directory suite | PASS 41; `web-focused.log` |
| `npm test` | PASS 795 / 49 files; `web-full.log` |
| `npm run typecheck`, `npm run lint`, `npm run build` | PASS exit 0; logs ใน evidence directory เดียวกัน; existing Vite >500 kB warning |
| `node scripts/generate-contracts.mjs --check` | PASS current; `drift.log` |
| `node --test scripts/test_generate_contracts.mjs scripts/test_inventory_read_contract.mjs scripts/test_receipt_read_contract.mjs scripts/test_web_bundle.mjs` | PASS 18; `contracts.log` |
| Go parser/full handler/race และ signed sessions | BLOCKED ตามเดิม; ไม่มี backend changes รอบ UI นี้ และไม่ได้อ้าง build/vet เป็น tests |
| Updated browser presentation / Python supervisor | BLOCKED: repository Python interpreter ถูก Windows Application Control ปฏิเสธก่อนหน้า ไม่ retry/เปลี่ยน interpreter/environment เพื่อหลบ policy |

Frontend tests ตรวจการส่ง exact Unicode/pattern/spaces, combination กับ category, reset page, refresh/clear, retained category, paging/locale/tenant reset, cancellation/403 concealment/late result และ product-specific empty recovery ตรวจ diff แล้ว ขอบเขตนี้เป็น UI เพิ่ม control ให้ API เดิม; หลักฐาน isolated SQL search+category 36 checks และ Go build/vet อยู่ใน category report รอบก่อน ไม่ได้รันซ้ำและไม่ใช้แทน signed API acceptance

Browser spec เตรียม search+category/locale/clear/tenant coverage แล้ว แต่ไม่ให้ PASS กับ source ที่ยังไม่ execute Session A ต้องรัน isolated browser supervisor หลัง approved Python execution และยืนยัน signed API/restricted runtime แยก ไม่แก้ Session A runtime/evidence/database/fixtures, `.env`, host policy ไม่มี commit/push/deploy

งานถัดไปที่ตรวจพบระหว่างอ่าน Supplier Catalog: reference selectors อ่าน list response โดยไม่ตรวจ envelope ก่อนใช้ `items`; ตรวจ reproduction และแก้ recovery ของ malformed choice responses เป็นงานอิสระก่อนเพิ่ม selector search
