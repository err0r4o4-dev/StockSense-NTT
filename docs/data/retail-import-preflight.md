# เตรียมนำเข้าข้อมูลจริงย้อนหลังโดยไม่เขียนระบบ

สถานะหลังงาน preflight: ผู้ใช้ขอให้นำข้อมูลจริงขึ้นเว็บแล้ว ชุดแรก Favorita **4,366 แถว/3 SKU/1 ร้าน** ถูกนำเข้าและตรวจหลัง reload สำเร็จ ดู [ผลนำเข้าจริง](retail-live-import-2026-10-25.md) ข้อจำกัด saved references และการอนุมัติในเอกสารด้านล่างเป็นสถานะก่อนงานนั้น; maps สำหรับทั้งชุดยังไม่ได้ resolve ครบ

เครื่องมือ `scripts/retail_import_preflight.py` ทำงานในเครื่องด้วย Python standard library ไม่เชื่อมเครือข่าย ไม่ส่ง API และไม่แตะ StockSense PostgreSQL ข้อมูลต้นฉบับและ CSV ที่เตรียมไว้คงเดิม แยกแต่ละ retailer เป็นคนละองค์กร ส่วน UCI `online-channel` เป็นช่องทางออนไลน์เชิงตรรกะ ไม่ใช่สาขาจริง

## ผลที่รันจริง 2026-10-25

| แหล่ง | แถว daily observations ตาม manifest | สินค้า | ร้าน/ช่องทางต้นฉบับ | ไฟล์ sales CSV | วันที่เดิม |
| --- | ---: | ---: | ---: | ---: | --- |
| Favorita | 125,436,762 | 4,036 | 54 ร้าน | 31,385 | 2013-01-01–2017-08-15 |
| M5 | 59,181,090 | 3,049 | 10 ร้าน | 14,800 | 2011-01-29–2016-05-22 |
| UCI II | 531,048 | 4,877 | 1 ช่องทางออนไลน์ | 133 | 2009-12-01–2011-12-09 |

แผนทั้งสามชุดผ่านการกระทบยอดจำนวนใน manifest ตรวจเส้นทางและขนาดไฟล์ artifact ทุกไฟล์ ตรวจ hash/catalog ทุกสินค้า และสร้างคิวแยก source/store สำเร็จ ตัวอย่าง CSV แรกของแต่ละ source ผ่านการอ่านจริงชุดละ 4,000 แถว รวม 12,000 แถว: UTF-8, schema, SHA-256, SKU, วันที่, ปริมาณจำนวนเต็มและการคำนวณ source ID กลับตรงต้นทาง การรันซ้ำให้ไฟล์ output เหมือนเดิมทุก byte

รอบนี้ไม่ได้อ่านทุกแถวหรือ rehash sales ทั้ง 46,318 CSV ซ้ำ การตรวจ duplicate ใน preview ครอบคลุมไฟล์ที่เลือกเท่านั้น หลักฐานตรวจทุกแถว/global ID และตรวจ S3 ทั้งชุดจากรอบก่อนอยู่ใน [retail-datasets.md](retail-datasets.md) และ [retail-s3-demo.md](retail-s3-demo.md) ไม่ถือเป็นผลตรวจ S3 สดในรอบนี้

ตัวอย่าง Favorita แรกคือ `sales/1/sales-00001.csv`: 4,000 แถว, 1,227 SKU, 2013-01-02–2013-01-06, รวม 25,774,056 milli source units (25,774.056 source units) ไม่เติมวันที่หาย ไม่เปลี่ยนหน่วยหรือวันที่ และไม่ถือ missing row เป็น observed zero

ผลจริงอยู่ใต้ `.local/datasets/import-preflight-v1/{favorita,m5,uci}/`:

- `plan/plan.json`: จำนวนรวม ขอบเขตตรวจและข้อจำกัด ผูกกับ SHA-256 ของ manifest เดิม
- `plan/queue.jsonl`: หนึ่งรายการต่อ CSV พร้อมร้านต้นฉบับ จำนวนแถว bytes และ hash
- `plan/branch-map.csv`, `plan/product-map.csv`: ตารางทบทวนการจับคู่ ช่อง saved UUID ยังว่าง ไม่ใช่ไฟล์อัปโหลดเข้า API
- `preview-first/preview.json`: คุณภาพไฟล์จริง `PASS`, การจับคู่ `BLOCKED` เพราะยังไม่มี saved references ไม่มี `payload.json` จากข้อมูลจริง
- `verification-20261025.json`: หลักฐานการรันทดสอบ คำสั่งและ hash ของ output

## คำสั่ง dry-run ที่รันได้

รันจาก repository root ใช้ Python ที่มีอยู่แล้ว ไม่ต้องติดตั้งแพ็กเกจเพิ่ม:

```powershell
$retailPython = (Resolve-Path 'services/ai-worker/.venv/Scripts/python.exe').Path
& $retailPython scripts/retail_import_preflight.py plan `
  --prepared '.local/datasets/favorita/prepared-full-v1' `
  --output '.local/datasets/import-preflight-v1/favorita/plan'

& $retailPython scripts/retail_import_preflight.py preview `
  --prepared '.local/datasets/favorita/prepared-full-v1' `
  --file 'sales/1/sales-00001.csv' `
  --output '.local/datasets/import-preflight-v1/favorita/preview-first'
```

Exit code: `plan` สำเร็จ = **0** แม้การจับคู่ยังไม่พร้อม; `preview` ที่คุณภาพผ่านแต่ไม่มี references = **2**; references ผ่านการตรวจ snapshot = **0**; validation/ไฟล์/output มีปัญหา = **1** ทุกโหมดไม่มีการนำเข้าจริง Output เป็น immutable directory รันซ้ำได้เมื่อข้อมูลเหมือนเดิม หากเปลี่ยนไฟล์/การจับคู่ ให้เลือก output directory ใหม่ ไม่เขียนทับหลักฐานเดิม

M5 ใช้ prepared root `.local/datasets/m5/prepared-v1` และไฟล์ `sales/CA_1/sales-00001.csv`; UCI ใช้ `.local/datasets/uci/prepared-v3` และ `sales/online-channel/sales-00001.csv` ต้องแยก output/source/องค์กรเสมอ

## การจับคู่ saved references ขั้นถัดไป

ยังไม่มี endpoint ที่ได้รับอนุญาตสำหรับงานนี้หรือ saved organization/branch/product UUID ห้ามใช้ staging ที่พบจากงานอื่นเอง ห้ามสร้าง UUID สมมติ และห้ามส่ง catalog review หรือ sidecars เข้า sales API

เมื่อมี endpoint และสิทธิ์ Cognito ที่ถูกต้อง ให้ใช้เฉพาะ read-only API ภายใต้ session ที่อนุญาต: `GET /api/v1/organizations`, `GET /api/v1/branches?limit=500&offset=0`, `GET /api/v1/products?limit=500&offset=0` สองรายการหลังต้องมี `X-Organization-ID` ขององค์กรแหล่งนั้น อ่านทุกหน้าจนครบ โดยเพิ่ม offset ทีละ 500 และหยุดเมื่อหน้าสั้นกว่า 500 รายการหรือได้หน้าว่าง ไม่ยอมรับ index บางส่วนหรือข้อมูลข้ามองค์กร Catalog ที่เปลี่ยนระหว่าง pagination ต้องอ่านใหม่ รายการ branches ถูกจำกัดตามสิทธิ์ปัจจุบัน

ใช้ response `{items:[...]}` จริงมาประกอบไฟล์ snapshot JSON ใน `.local/` ไม่ใส่ token/cookie/credentials รูปแบบ wrapper สำหรับเครื่องมือ offline นี้ (ไม่ใช่ API import format) คือ:

| Field | ค่าที่ต้องใช้ |
| --- | --- |
| `format_version` | `1` |
| `source_key`, `manifest_sha256` | source และ SHA-256 จาก plan เดิม |
| `organization` | saved organization object จาก API |
| `branches` | `{organization_id, complete: true, items: [...]}` จากทุกหน้าที่อ่านภายใต้ organization header เดียวกัน |
| `products` | `{complete: true, items: [...]}` เก็บ saved `id`, `organization_id`, exact `sku`, `unit`, `archived_at` |
| `branch_map` | object จับ original source store เช่น key `"1"` กับ saved branch UUID จริง หนึ่งร้านต่อหนึ่ง branch ห้ามรวมร้าน |

`complete` เป็นคำรับรองจากผู้เตรียม snapshot เครื่องมือตรวจไม่ได้ว่าเคยอ่านครบหรือ UUID เคยบันทึกจริง ผลที่ได้จึงเป็น **SNAPSHOT_ONLY** เสมอ ไม่ใช่การยืนยันสิทธิ์สด สินค้าต้อง match SKU แบบ exact รวมเลขศูนย์นำหน้า หน่วยตรง catalog ต้นทาง และยังไม่ archived การจับคู่ผิด/ซ้ำหรือ UUID nil จะถูกปฏิเสธ

หลังได้ snapshot จริง ใช้คำสั่งต่อไปนี้เพื่อสร้าง **local JSON preview เท่านั้น** (ยังไม่ได้รันกับ saved IDs ในรอบนี้):

```powershell
& $retailPython scripts/retail_import_preflight.py preview `
  --prepared '.local/datasets/favorita/prepared-full-v1' `
  --file 'sales/1/sales-00001.csv' `
  --references '.local/datasets/favorita/saved-references.json' `
  --source-label 'Favorita historical observations' `
  --output '.local/datasets/import-preflight-v1/favorita/preview-resolved-v1'
```

Label ต้องมี 1–200 ตัวอักษรและไม่เป็นช่องว่างล้วน ป้องกันข้อผิดพลาดที่เคยพบในหน้า Review ไฟล์ `payload.json` จะเกิดเฉพาะเมื่อทุกแถว resolve ได้และ serialized JSON ไม่เกิน 2 MiB; CSV ไม่เกิน 1 MiB/10,000 แถว Source IDs คงเดิมและปริมาณเป็น integer thousandths ไม่มี promotion/price/returns/inventory สังเคราะห์ปนในยอดขาย

ไม่มี server dry-run สำหรับ `POST /api/v1/sales/import` endpoint นี้เขียนจริงแบบ synchronous atomic ต้องทบทวนองค์กร สาขา SKU หน่วย label และทุกแถวก่อนให้อนุมัติ import แรก เก็บ exact body, hash และ Idempotency-Key เดิมไว้เมื่อส่งจริง หากผลไม่แน่นอนต้องตรวจและ retry body/key เดิม ไม่สร้าง attempt ใหม่เอง API ยังคงตรวจ tenant/branch/role และ ownership อีกครั้ง การ import ยอดขายไม่สร้างยอดคงคลัง suppliers หรือ purchase/transfer orders

## AWS และข้อจำกัดที่เหลือ

AWS CLI 2.38.0 มีอยู่แล้ว ตรวจ `sts get-caller-identity` ด้วย profile `stocksense-datasets` ในรอบนี้ยังโหลด login session ไม่ได้ ต้องยืนยันก่อนให้ agent รัน `aws login` ตาม skill ห้ามแสดงหรือบันทึก credentials ไม่มี S3 HEAD/GET ใหม่สำเร็จในรอบนี้ และไม่ได้อัปโหลดหรือสร้าง AWS resource เพิ่ม

หลังยืนยัน login ใช้ repository-local config เดิม:

```powershell
$env:AWS_CONFIG_FILE = Join-Path $PWD '.local/aws/config'
$env:AWS_SHARED_CREDENTIALS_FILE = Join-Path $PWD '.local/aws/credentials'
# Agent รัน aws login หลังได้รับการยืนยัน แล้วตรวจ account และ HEAD แบบจำกัดก่อน
aws s3api head-object `
  --bucket stocksense-retail-datasets-163362228763-ap-southeast-1 `
  --key stocksense/retail/favorita/prepared-full-v1/manifest.json `
  --expected-bucket-owner 163362228763 --checksum-mode ENABLED `
  --profile stocksense-datasets --region ap-southeast-1 `
  --query '{bytes:ContentLength,version:VersionId,encryption:ServerSideEncryption,sha256:ChecksumSHA256}'
```

คำสั่ง HEAD ข้างต้นเป็นขั้นถัดไปที่ยังไม่ได้รันสำเร็จ อย่าตรวจ/ดาวน์โหลด 36 GiB ทั้งชุดใหม่โดยไม่มีเหตุผล S3 เก็บไฟล์แล้วไม่ได้ทำให้ข้อมูลปรากฏใน StockSense DB เอง

ข้อมูลทั้งหมดเป็นประวัติย้อนหลัง ไม่ใช่ยอดขายปัจจุบัน ไม่ขยับวันที่เพื่อให้ผ่าน forecast gate; ใช้ผล offline chronological evaluation เดิมใน [retail-datasets.md](retail-datasets.md) รอบนี้ไม่ได้รันโมเดลใหม่หรืออ้างความแม่นยำเพิ่ม เงื่อนไขการแข่งขัน Kaggle ไม่ให้ข้อสรุปว่าใช้เชิงพาณิชย์/production หรือแจกต่อได้ ต้องทบทวนสิทธิ์ก่อนใช้งานลักษณะนั้น ส่วน UCI ใช้ terms/license ตาม provenance เดิม

ตรวจเฉพาะ Python tooling ในงานนี้ ไม่แก้ frontend/API/schema และไม่รัน integration ที่เขียนฐานข้อมูล ทดสอบ fixture ของ saved references ใช้ UUID สำหรับ unit test เท่านั้น ไม่สร้าง payload จริงด้วย UUID เหล่านั้น

ผลตรวจเครื่องมือ: focused `python -m unittest discover -s scripts -p test_retail_import_preflight.py` **21/21 PASS**; full scripts `python -m unittest discover -s scripts -p 'test_*.py'` **98/98 PASS**; `py_compile`, local documentation links และ diff whitespace เฉพาะไฟล์งานนี้ **PASS** ตรวจ diff ทั้ง working tree พบ blank line ท้าย `apps/web/src/features/dashboard/dashboard-overview.tsx` ซึ่งเป็นงานที่กำลังแก้ควบคู่และไม่ได้แตะในงานนี้ Source review ทำโดยผู้เขียน ไม่ได้ใช้ independent reviewer
