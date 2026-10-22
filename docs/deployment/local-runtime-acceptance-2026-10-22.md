# Local runtime acceptance — 22 ตุลาคม 2026

ต่อจาก `post-login-runtime-2026-10-22.md` โดยตรวจใหม่กับ source และ runtime ที่มีอยู่ ไม่ใช้ identity-provider harness เป็นหลักฐาน Cognito และไม่ขยาย main roadmap

**Ready to Resume Main /goal: NO** — frontend stabilization ผ่านแล้ว แต่ fresh authenticated browser acceptance, refresh/logout/expiry, non-admin/branch identity matrix และ Go test execution ยังติด prerequisite ที่ระบุด้านล่าง

## Source และการเปลี่ยนแปลง

- เริ่มตรวจที่ commit `b0b185d` ด้วย working tree สะอาด งาน i18n รวมถึงการแก้6 historical failures ถูกบันทึกไว้แล้ว จึงไม่มีเหตุให้เขียน implementation ซ้ำ
- ระหว่างงานพบ concurrent edits ใน `apps/web/e2e/i18n.spec.ts` และ `apps/web/src/styles.css`; เก็บไว้ทั้งหมด ไม่ revert หรือแก้ทับ และตรวจ frontend checks รอบท้ายอีกครั้ง
- งานรอบนี้แก้สถานะใน `TODO.md` และเพิ่มรายงานนี้; diagnostic scripts/results อยู่ใน ignored `.local/` ไม่เปลี่ยน production authentication/business logic ไม่ commit/push หรือ deploy AWS

## Frontend stabilization

| Historical failure | สาเหตุ | สิ่งที่ตรวจใน source ปัจจุบัน |
| --- | --- | --- |
| workflow-locale | assertion ภาษาไทยไม่ตรงกับข้อความ recovery ที่ตั้งใจใช้ | ยังตรวจ input เดิม/disabled, retry request body เดิมและ Idempotency-Key เดิมหลังเปลี่ยนภาษา |
| approval-conditions | คาด raw enum `critical` แทน display label | ตรวจ `Critical (projected stockout)` และยังรักษา enum/payload เงื่อนไขจริง |
| audit-trail | คาด ISO timestamp เป็น visible text หลังเพิ่ม locale formatting | ตรวจ visible date และ `<time dateTime>` ที่ยังเป็น timestamp ต้นฉบับ รวม actor/resource/paging |
| sales-trend | คาด `1200` แทน `1,200` | ตรวจค่าที่แสดงตาม locale และ accessible observations table |
| sales-trend-error | คาด `1000` แทน `1,000` | ยังตรวจข้อมูลจริงใน fallback table และไม่เผย private module diagnostics |
| workflows receipt history | คาด `3000`/`1000` แทน `3,000`/`1,000` | ยังตรวจ accepted/rejected quantities และเหตุผลที่บันทึก |

ทั้งหมดเป็น presentation/test drift ในรายงานก่อนหน้าและได้รับการแก้ใน source ก่อนเริ่มรอบนี้ ไม่พบ6 functional regressions ที่ยัง reproduce ได้ ไม่ลบ assertion, ไม่เพิ่ม skip และไม่เปลี่ยน business quantities เพื่อให้ผ่าน

ผลรันใหม่ (รอบท้ายเริ่ม10:24น. Asia/Bangkok):

| คำสั่ง | ผลจริง |
| --- | --- |
| `npm test --workspace @stocksense/web` | **PASS679 / FAIL0 /46 files**; รัน2ครั้งในงานนี้ ผ่านทั้ง2ครั้ง |
| `npm run typecheck --workspace @stocksense/web` | PASS |
| `npm run lint --workspace @stocksense/web` | PASS |
| `npm run build --workspace @stocksense/web` | PASS; latest initial chunk592.36kB, gzip163.61kB มี warning เกิน500kB |
| `node --test scripts/test_web_bundle.mjs` | PASS3 / FAIL0 |
| Python worker `.venv/Scripts/python.exe -m pytest -q -o cache_dir=../../.local/acceptance-pytest-cache --basetemp=../../.local/acceptance-worker-pytest` จาก services/ai-worker | PASS56 / FAIL0 |
| `go -C services/api build ./...` และ `go -C services/api vet ./...` | PASS ด้วย project-local GOCACHE และ GOPROXY=off; ไม่เท่ากับ Go tests |

Logs: `.local/acceptance-frontend-final-tests.log`, `.local/acceptance-frontend-final-build.log` ผลนี้ไม่ใช่หลักฐานว่า browser business workflows ผ่าน

## Real browser / Cognito

การ attach Chrome เดิมจบด้วย exit1 จึงเปิด Chrome context แยกผ่าน Playwright CLI ได้สำเร็จที่ `http://localhost:5173` ไม่เปลี่ยน remote-debugging/security settings ของ Browser ผู้ใช้ ไม่คัดลอก profile/cookies และปิดเฉพาะ context ที่สร้างเองเมื่อจบ

ไม่ intercept network, ไม่ inject subject, ไม่สร้าง session และไม่เติม bearer header เพื่อแสดงตนว่าเป็น browser-cookie login

| การตรวจจริง | สถานะ / หลักฐาน |
| --- | --- |
| Anonymous navigation ทั้ง12 operational routes | PASS — ทุกหน้ากลับสู่ sign-in gate |
| Anonymous /api/v1/me | PASS —401 |
| ภาษาไทยก่อน login และ reload | PASS —ข้อความ/HTML language คงอยู่หลัง reload; นี่คือ locale persistence ไม่ใช่ authenticated session persistence |
| Sign in link → /auth/login | PASS —302 |
| Cognito /oauth2/authorize → /login | PASS —302 →200 บน domain จริง `us-east-1t4ab1fejg.auth.us-east-1.amazoncognito.com` |
| OAuth request | PASS —response_type=code, S256 challenge, state และ redirect_uri `http://localhost:5173/auth/callback` |
| State cookie | PASS —HttpOnly, SameSite=Lax, Path=/auth/callback; Secure=false ตาม local HTTP; ไม่แสดงค่า cookie |
| Cognito form | PASS —หน้า managed login เป็น username-first มี email field และ Next |
| Uncaught JavaScript errors / failed requests | PASS ตามขอบเขต —pageerror0, requestfailed0; console มี13 HTTP401 ของ /me ที่คาดไว้จาก anonymous navigation/reload ไม่ใช่ authenticated request failures |
| Fresh credential login / callback code exchange | BLOCKED —ไม่มี designated test-account credentials หรือ manual sign-in ใน context ที่ควบคุม; ไม่ submit อีเมล/รหัสผ่านและไม่ claim ว่า login เสร็จ |
| Cookie reload persistence / refresh / session expiry / logout revocation / protected route หลัง logout | BLOCKED —ต้องมี fresh legitimate BFF session ใน browser test context |

Browser diagnostics รอบสุดท้าย **20PASS /0FAIL**: `.local/acceptance-browser/prelogin-result.json` ผ่าน Playwright CLI `run-code --filename=prelogin.js`

เก็บ first probe ไว้ใน `prelogin-first-result.json`: 2FAIL เป็นข้อสมมติของ diagnostic ที่ผิด ไม่ใช่ application defects — filter cookies ด้วย URL `/` จึงไม่เห็น cookie ที่ Path=/auth/callback และสมมติว่าหน้าแรกมี password field ทั้งที่ Cognito ใช้ username-first ตรวจ DOM/cookie attributes แล้วแก้ diagnostic ตามสิ่งที่พบ โดยไม่เปลี่ยนแอปหรือถอด assertion ด้านความปลอดภัย

## Real API / PostgreSQL / AI Worker — แยกจาก Browser workflow

ใช้ access token จาก encrypted session เดิมในหน่วยความจำเท่านั้น ตรวจ signature กับ AWS JWKS200, issuer/client_id/token_use/expiry และผ่าน middleware ปกติ ไม่มี token/subject/refresh token/secret ในรายงาน ไม่เปลี่ยนหรือ revoke session ผู้ใช้

- PASS: มี valid persisted session1 และ unexpired access token1 ก่อนและหลังตรวจ
- PASS: PostgreSQL healthy, migration14 / dirty=false; Worker restart count0
- PASS: core workflow99 checks จากการรันใหม่ —organization/branch/location/product/supplier/stock adjustment/idempotent replay/count/replenishment/purchase approval/receipt/transfer/sales70rows/forecast/risk/simulation/dashboard/audit และ API รองรับ12routes
- PASS: actual worker forecast7points, model `seasonal_naive`; เป็นข้อมูลทดสอบที่ระบุชัดเจน ไม่ใช่ผลธุรกิจจริง
- PASS: balance/ledger สุดท้าย8500/2000/1500 thousandths, reserved0; audit29/outbox28/movements7; simulation ไม่เปลี่ยน balances หรือ movement count

องค์กรที่สร้างใหม่และคงไว้:

| Fixture | Organization ID |
| --- | --- |
| Runtime audit test สำหรับ core workflow รอบนี้ | d43dd471-5dc6-48b7-9475-ceb36e6eb1cc |
| Acceptance isolation test | c84293c5-e014-43cd-87c9-ffe18d5424d8 |

ไม่ลบหรือ reset fixture/ข้อมูลเดิม ผล core99 checks อยู่ใน `.local/acceptance-runtime-first-results.json` ส่วน security continuation อยู่ใน `.local/acceptance-runtime-results.json` (25PASS /0FAIL รวม JWT/health checks ที่ตรวจซ้ำ)

## RBAC / security

| การตรวจผ่าน API จริง | สถานะ |
| --- | --- |
| organization_admin workflow ในองค์กรทดสอบ | PASS |
| ไม่มี token / signature ผิด / unknown session cookie | PASS —401 |
| Organization ที่ไม่มี membership | PASS —403 |
| Product ขององค์กรA อ่านด้วย contextB | PASS —404 |
| Branch ของA ใช้สร้าง location ในB | PASS —422 validation_error ตาม contract |
| Location ของA ใช้ปรับ stock ในB | PASS —404 |
| Denied cross-tenant writes | PASS —SQLยืนยันBมี locations/balances/movements0 |
| เปลี่ยน administrative membership ของตนเอง | PASS —409; role ยังคงorganization_admin |
| Logout จาก untrusted Origin | PASS —403; ไม่ logout session ผู้ใช้ |
| Callback ไม่มี signed state cookie | PASS —400 |
| Non-admin / branch-restricted real identities | BLOCKED —มี authenticated subject ที่เข้าถึงได้เพียง1ราย; ไม่มี credentials/account designation สำหรับบัญชีที่เหมาะสม และไม่ demote/แก้DBเพื่อจำลองสิทธิ์ |
| Legitimate expired/revoked session | BLOCKED —ยังไม่มี browser test session ที่ใช้ตรวจ; unknown-cookie401 ไม่ถือว่าเป็นหลักฐาน session expiry/revocation |

First security probe คาด foreign-branch rejection404 แต่ server ตอบ422 `Branch not found in this organization.` ตรวจ `session.branch` แล้วพบเป็น contract เดิม จึงรักษาผลครั้งแรกและ resume ใน fixture เดิมโดยตรวจ422/validation_error พร้อม SQLยืนยันไม่มี writes ไม่เปลี่ยน API เพื่อให้ได้ status ที่เดาไว้

API/Worker logs ในช่วง15นาทีท้ายไม่พบ panic/Traceback/ERROR/libgomp (bounded log scan ไม่ใช่การรับรอง log ทุกช่วงเวลา)

Source logout ปัจจุบัน revoke BFF session และ clear cookie แต่ไม่มี Hosted UI logout redirect; จึงไม่ถือว่า Cognito SSO session ถูกล้าง ส่วน refresh/expiry/revocation implementation ที่อ่านจาก source ยังต้องตรวจ runtime กับ test browser session

## Go execution investigation

อ่าน configuration และ CodeIntegrity โดยไม่รัน test executable ที่ถูกบล็อกซ้ำ:

- `VerifiedAndReputablePolicyState=1` และมี policy file GUID `{0283ac0f-fff1-49ae-ada1-8a933130cad6}`
- ตรวจ30 enforced-denial events ล่าสุด พบ StockSense Go test denial2ครั้ง ล่าสุด20ตุลาคม19:44:43น. สอดคล้องกับ `windows-application-control-review-2026-10-20.md`
- Toolchain: Go1.27.2 windows/amd64, CGO_ENABLED=0, CC=gcc; metadata/build/vet ไม่พิสูจน์ว่า race test รันได้
- **Go tests/race: BLOCKED / NOT EXECUTED ในรอบนี้** ไม่ disable policy, ไม่ self-sign/ย้าย binary เพื่อหลบการบล็อก และไม่ launch WSL/container/remote runner โดยตีความว่าติดตั้งไว้เท่ากับอนุมัติ
- มี configuration ที่ตรวจทานได้แล้ว: `.github/workflows/ubuntu-race-postgres.yml` ใช้ Ubuntu24.04, Go1.27.2/native GCC/CGO=1, PostgreSQL16 แยกและ `go test -race ./...`; แต่ยังไม่มีการระบุ approved execution target/secret provisioning สำหรับ task นี้ และไม่ได้ dispatch/push

## Manual actions และสถานะ roadmap

1. ให้ผู้ใช้ sign in ด้วยบัญชี Cognito ทดสอบใน Browser context ที่ทดสอบได้ หรือเตรียม credentials ผ่านช่องทาง local ที่ได้รับอนุญาต โดยไม่ส่งรหัสผ่าน/token ลง chat หรือรายงาน จากนั้นตรวจ callback → create/select organization → reload → refresh/expiry → logout →401
2. จัดบัญชีทดสอบอย่างน้อย organization_admin และ non-admin ที่จำกัด branch พร้อมกำหนดองค์กร/branchทดสอบที่อนุญาต เพื่อรัน RBAC matrix และ full browser workflows ข้างต้น; ไม่แก้ membership ขององค์กรจริง
3. Administrator/project owner ระบุและอนุมัติ execution environment สำหรับ Go tests รวม source access, native compiler และ dedicated PostgreSQL endpoint ตาม review เดิม ก่อนรัน focused/full race suite ไม่ใช้ development database เป็นฐานสำหรับ destructive integration tests

Frontend stabilization และ prelogin browser gate เปลี่ยนเป็น verified ใน TODO; authenticated browser acceptance และ Go/race gate ยังคง blocked **ไม่เลื่อน phase หลัก ไม่เพิ่ม feature และ Ready to Resume Main /goal ยังคง NO**
