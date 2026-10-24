# ผลตรวจ StockSense หลัง Login — 22 ตุลาคม 2026

ผลนี้เป็น checkpoint ก่อนงาน stabilization; ดูผลรันใหม่ใน [Local runtime acceptance](local-runtime-acceptance-2026-10-22.md): frontend679ผ่าน/0ไม่ผ่าน และเชื่อมต่อ Browser แยกได้แล้ว ส่วน fresh authenticated browser acceptance ยังต้องมี designated test account ไม่เขียนทับหลักฐาน FAIL6 เดิมด้านล่าง

ตรวจ local Compose ปัจจุบัน โดยใช้ source เดิมและข้อมูลทดสอบแยก ไม่มี AWS deployment, authentication bypass, reset database หรือการลบข้อมูลเดิม

## ผลจาก Runtime จริง

| รายการ | สถานะ | หลักฐานและขอบเขต |
| --- | --- | --- |
| Cognito identity ของ session เดิม | PASS | ถอดรหัส access token ในหน่วยความจำจาก PostgreSQL ด้วยกลไก AES-GCM เดิม ตรวจ RS256 กับ JWKS ของ AWS จริง; issuer, client_id, token_use=access และ expiry ตรง; ไม่แสดง token/subject/secret |
| Fresh Login E2E ผ่าน Browser | BLOCKED | ไม่ได้กรอกบัญชีและทำ login รอบใหม่ในงานนี้; มี historical gateway callback302 และ /me200 จากการใช้งานก่อนตรวจ แต่ไม่นับเป็นการทดสอบ Browser รอบใหม่ |
| Cognito connectivity | PASS | OIDC discovery200, JWKS200, Hosted Login302 และ token endpoint400 สำหรับ invalid grant ที่ตั้งใจส่ง; 400 นี้ยืนยัน endpoint ตอบได้ ไม่ใช่ code exchange สำเร็จ |
| Login configuration | PASS | /auth/login302 ไป domain/client ที่ตั้งค่าอยู่, response_type=code, PKCE S256, state, HttpOnly state cookie และ redirect_uri=http://localhost:5173/auth/callback |
| Callback/Origin rejection | PASS | callback ไม่มี state cookie400; logout จาก Origin ที่ไม่อนุญาต403; ไม่ได้ logout session ผู้ใช้ |
| JWT-protected API | PASS | token จริงเรียก /api/v1/me200; ไม่มี token401; ลายเซ็นผิด401; organization ที่ไม่มีสิทธิ์403 |
| Session database persistence | PASS | session เดิมยังไม่หมดอายุ/ไม่ revoked และ access token ที่เข้ารหัสถอดได้; ไม่สร้าง session ปลอม ไม่เปลี่ยน session หรือ refresh token เดิม |
| Browser cookie persistence / Refresh / Logout | BLOCKED | ต้องทดสอบผ่าน BFF cookie เดิมใน Browser; การเรียก Bearer API ไม่ใช่หลักฐาน cookie reload/refresh/logout |
| Organization API | PASS | สร้างองค์กรทดสอบ201, list200 และ role organization_admin; ใช้ X-Organization-ID เลือก context เรียก API จริงได้ |
| Organization selector ใน Browser | BLOCKED | Source มี manual selection และ sessionStorage persistence; ยังไม่ได้คลิก selector ใน Browser รอบนี้ |
| Dashboard API | PASS | /api/v1/dashboard200 ในองค์กรทดสอบ; แก้ loading เมื่อไม่มี organization และ regression ผ่าน; ยืนยัน web container เสิร์ฟ guard นี้แล้ว |
| PostgreSQL | PASS | container healthy, API query/mutation สำเร็จ, schema_migrations=14 และ dirty=false |
| AI Worker | PASS | container ไม่ restart หลังแก้ (restart count0), /healthz200, ไม่มี worker token401; Go API เรียก forecast จริงได้ 7 วัน model seasonal_naive |
| API รองรับ 12 operational routes | PASS | เรียกทุกกลุ่มด้านล่างผ่าน Cognito bearer token จริงได้200; ไม่เท่ากับการ render/คลิกทุกหน้าใน Browser |
| Non-admin RBAC / branch denial matrix | NOT TESTED | identity ที่เข้าถึงได้เป็น organization_admin ขององค์กรทดสอบ; ไม่สร้าง identity ปลอมหรือแก้ membership เพื่อจำลอง role |
| Browser console / failed requests | BLOCKED | Chrome ไม่มี CDP connection; Computer Use หยุดเพราะยืนยัน URL ปัจจุบันไม่ได้ จึงไม่ส่ง input หรือเปลี่ยน security settings ต่อ |
| API/Worker runtime logs | PASS | หลังแก้ ไม่พบ panic, Traceback, ERROR หรือ libgomp ใน log ช่วงตรวจท้าย; ขอบเขตเป็น bounded log window |
| Full frontend regression ล่าสุด | FAIL | 672ผ่าน /6ไม่ผ่าน หลัง source i18n เปลี่ยนพร้อมกัน; ไม่อ้างว่างาน source ล่าสุดผ่าน acceptance ทั้งชุด |

Issuer/JWKS ที่ตรวจสำเร็จ: `https://cognito-idp.us-east-1.amazonaws.com/us-east-1_T4Ab1Fejg/.well-known/jwks.json` ไม่ใช้ issuer ที่เดาจากชื่อ domain และไม่ใช้ผล AWS CLI เป็นตัวตัดสิน login connectivity

Callback ที่แอปใช้ตรวจได้จาก redirect จริงและ historical callback สำเร็จ แต่ไม่ได้อ่านรายการ callback ที่ลงทะเบียนผ่าน AWS Console/CLI ในงานนี้

## ข้อผิดพลาดที่พิสูจน์และแก้

1. `apps/web/src/app.tsx`: Dashboard query ถูก disabled เมื่อไม่มี organization แต่ `isPending` ยังเป็นจริง จึงขึ้น Loading dashboard ตลอด แก้ให้ขอเลือก organization ก่อนตรวจ pending; ไม่สร้าง metrics หรือเปลี่ยนสูตรธุรกิจ
2. `services/ai-worker/Dockerfile`: LightGBM import ล้มด้วย `OSError: libgomp.so.1` บน python:3.12-slim เพิ่มเฉพาะ OS runtime `libgomp1`; ไม่เพิ่ม Python dependency หรือเปลี่ยน forecast algorithm
3. หลัง recreate web พบ gateway502 ขณะที่ upstream web ตอบได้เมื่อใช้ Host ที่อนุญาต และ gateway มี connection-refused errors; restart gateway เพื่อ refresh cached container IP แล้ว GET / กลับเป็น200 ไม่มีการแก้ AWS หรือข้อมูล

## Functional workflows ผ่าน HTTP จริง

องค์กรทดสอบที่คงไว้: `Runtime audit test 5f9c8f7e-a479-4b47-886d-e939d9f35ca6` (`6fe97aae-767c-478e-8f4a-048098cd126d`) ข้อมูลนี้เป็น fixture ที่ระบุชัดเจน ไม่ใช่ผลธุรกิจจริงขององค์กรเดิม

ใช้ access token Cognito ที่ยังไม่หมดอายุจาก session เดิมในหน่วยความจำ ผ่าน authentication middleware ปกติ ไม่สร้าง JWT, ไม่ inject subject, ไม่ใช้ E2E identity-provider harness และไม่ข้าม authorization

- PASS: สร้าง branch/location/product/supplier/terms/policies ในองค์กรแยก
- PASS: opening stock10000 thousandths และ replay Idempotency-Key เดิมไม่เพิ่ม stock ซ้ำ
- PASS: inventory count → apply เหลือ9000
- PASS: replenishment reserve → confirm2000 ไป shelf
- PASS: purchase draft → submit → approve current version/step → release → receive3000; ราคา server-side รวม300 minor units
- PASS: transfer draft → submit → approve → dispatch → receive1500; pending ไม่ reserve, in-transit ยังไม่เป็น stock ที่ปลายทาง
- PASS: import70 daily sales rows ที่ติดป้าย test → forecast7 days จาก workerจริง → risk assessment
- PASS: simulation ระบุ hypothetical และ PostgreSQL balances/movement count ก่อน–หลังเท่ากัน
- PASS: ยอดสุดท้าย backroom8500, shelf2000, destination1500; reserved0 และผลรวม movement ledger ตรงทุก location
- PASS: audit29, outbox28 และ inventory movements7 ถูกบันทึก

Diagnostic workflow มี99 checks ผ่านทั้งหมด; เก็บผลที่ไม่มี secrets ไว้ใน `.local/post-login-runtime-results.json` ใช้ scripts เฉพาะ local ที่ `.local/post-login-audit.mjs`, `.local/post-login-workflow.mjs`, `.local/post-login-http.mjs` ไม่มี secret values ฝังในไฟล์

## API ที่รองรับ 12 routes

ทุก endpoint ในตารางตอบ200 ผ่าน gateway5173 และ Go API จริงในองค์กรทดสอบ

| Route | API ที่ตรวจ |
| --- | --- |
| dashboard | /dashboard |
| catalog | /products, /suppliers |
| locations | /branches, /locations |
| inventory | /inventory, /inventory/counts, /inventory/movements |
| sales | /imports; mutation /sales/import |
| intelligence | /forecasts, /risks; mutations /forecasts, /simulations |
| purchase-orders | /purchase-orders, /receipts |
| approvals | /approvals, /approval-policies |
| transfers | /transfers |
| replenishments | /replenishments |
| audit | /audit |
| settings | /me |

## Source review: session, refresh และ logout

Auth implementation เดิมใช้ signed state อายุ10นาที, S256 PKCE, authorization-code exchange, access JWT verification และ PostgreSQL session ที่ hash session ID / encrypt tokens ด้วย AES-GCM; cookie HttpOnly/SameSite=Lax และ Secure เมื่อ HTTPS/production

Refresh เรียก Cognito token endpoint, ตรวจ JWT/subject/expiry ใหม่ และ update encrypted session; refresh ล้มเหลวจะ revoke session ตาม source ส่วน logout revoke BFF database session และ clear cookie แต่ไม่มี redirect ไป Cognito Hosted UI logout จึงยังไม่ยืนยันว่า Sign out ล้าง Cognito SSO session การอ่าน source นี้ไม่ใช่ผล refresh/logout runtime PASS

## Source / Unit / Build checks — แยกจาก Runtime

| คำสั่ง | ผล |
| --- | --- |
| `npm test --workspace @stocksense/web -- src/features/dashboard/dashboard.test.tsx` ก่อนแก้ | FAIL ที่ prompt ไม่ปรากฏและ Loading ไม่จบ (RED) |
| คำสั่งเดิมหลังแก้ และตรวจซ้ำท้ายงาน | PASS1 test (GREEN) รวมเลือก/ล้าง organization และไม่ fetch เมื่อไม่มี context |
| `npm test --workspace @stocksense/web -- --exclude src/i18n/**` | PASS668 tests /41 files ณเวลารัน; ไม่ใช่ full acceptance ของงาน i18n ที่มีการแก้พร้อมกันภายหลัง |
| `npm test --workspace @stocksense/web` รอบท้ายหลัง source i18n เปลี่ยนเพิ่ม | FAIL6 / PASS672, 6 files failed /40 passed; failures อยู่ใน workflow-locale, approval-conditions, audit-trail, sales-trend, sales-trend-error และ workflows receipt-history โดยข้อความ/format ที่แสดงต่างจาก assertion เดิม; ไม่แก้ทับงานที่มี owner อื่นกำลังเปลี่ยน |
| `npm run lint --workspace @stocksense/web` | PASS |
| `npm run build --workspace @stocksense/web` | PASS (`tsc -b` และ Vite); มี bundle-size warning เกิน500kB |
| `npm run typecheck --workspace @stocksense/web` ช่วงแก้ i18n พร้อมกัน | เคย FAIL จาก missing modules และ syntax ใน locale test; build ล่าสุดที่รันภายหลังมี tsc ผ่านแล้ว ไม่แก้/revert งาน i18n ของผู้ใช้ |
| `go -C services/api build ./...` | PASS, project-local GOCACHE และ GOPROXY=off |
| `go -C services/api vet ./...` | PASS |
| Go tests / race | BLOCKED โดยข้อจำกัด Smart App Control ที่บันทึกใน windows-application-control-review-2026-10-20.md; ไม่ retry executable ที่ถูกบล็อกหรือย้ายไปรันเพื่อหลบข้อจำกัด |
| `.venv/Scripts/python.exe -m pytest -q -o cache_dir=../../.local/post-login-pytest-cache --basetemp=../../.local/post-login-worker-pytest-2` จาก services/ai-worker | PASS56 tests; ครั้งแรกจาก root ใส่ pythonpath ไม่ครบจน collection fail แล้วแก้ invocation ให้ใช้ config เดิม |
| `docker compose build ai-worker web` | PASS; เป็น container image build ไม่ใช่หลักฐาน React production build (ตรวจแยกด้านบน) |
| Browser E2E / Console | BLOCKED; ไม่ใช้ mock/harness มาอ้างว่า Cognito E2E ผ่าน |

## Local readiness และขั้นตอนถัดไป

เปิด `http://localhost:5173` ได้แล้ว (HTTP200) มี gateway, web, api, db และ ai-worker ทำงาน; migrate container จบสำเร็จ ขณะตรวจ source มีการพัฒนา Thai/English i18n พร้อมกันซึ่งไม่ใช่งานที่แก้ใน audit นี้ image web ที่รันสะท้อน snapshot ตอน build และมี Dashboard fix ไม่ได้อ้างว่ารวม source edits ที่เกิดภายหลังทั้งหมด

1. เปิดด้วย Browser ที่มี authorized automation connection แล้วตรวจ loginใหม่ → เลือกองค์กร → reload → รอ/ทดสอบ refresh → logout → protected request401 รวม console/network ทุกหน้า
2. ใช้บัญชีทดสอบแยกสำหรับ non-admin role และ branch restriction matrix โดยไม่แก้สิทธิ์ข้อมูลเดิม
3. รัน Go tests/race ใน execution environment ที่ administrator อนุมัติตามข้อจำกัดเดิม
4. หลังงาน i18n เสถียร แก้6 frontend failures ที่พบ (locale text/number/date presentation expectations) แล้วตรวจ full regressions/build อีกครั้งและ rebuild web หากต้องการใช้ source นั้นใน container; จนกว่าจะผ่าน ยังไม่ถือว่า source ล่าสุดพร้อม acceptance ทั้งชุด

คำสั่งเปิดระบบเดิมอีกครั้งจาก project root (ไม่ลบ volume):

```powershell
$d = 'C:\Users\title\AppData\Local\Programs\DockerDesktop\resources\bin\docker.exe'
& $d compose up -d
```

หาก recreate web แล้ว gateway502 ทั้งที่ web พร้อม ให้ `& $d compose restart gateway` เพื่อ refresh upstream address ห้ามใช้ down -v หรือ reset database
