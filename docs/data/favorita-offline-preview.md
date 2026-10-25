# Favorita offline preview

ตรวจข้อมูลจริงจาก S3 read-back สำเนาในเครื่องโดยไม่ควบคุมหน้าจอ ไม่ใช้ Computer Use และไม่เชื่อม API/database ผลตรวจไฟล์ **PASS**; การจับคู่ saved UUID **SKIP**; ยังไม่มีการนำเข้ายอดขาย

เปิด [หน้า Preview ที่แสดงข้อมูลทันที](../../.local/datasets/favorita-offline-preview-visible-v2/preview.html) ได้โดยไม่ต้องเปิด server: มี 12 แถวจริงด้านบนและตารางครบ 4,366 แถวที่ไม่พับซ่อน เวอร์ชันเดิมเก็บไว้ที่ `favorita-offline-preview-v1/preview.html` ไม่มี JavaScript หรือ remote resources ข้อมูลและรายงานอยู่ใน ignored `.local/` และยังอยู่ภายใต้ Kaggle competition terms ห้ามเผยแพร่โดยอนุมานว่าเป็นข้อมูลเสรี

ข้อมูลนี้อยู่ในไฟล์รายงาน ไม่ได้ปรากฏในหน้า StockSense เพราะยังไม่ได้นำเข้าฐานข้อมูล ผลตรวจการแสดงข้อมูล: `.local/datasets/favorita-offline-preview-visible-v2/visibility-verification.json`; ไม่มี API requests

## ขอบเขตและผลตรวจ

Favorita store ต้นฉบับ `1`, 3 SKU, 2 CSV, **4,366 observations** วันที่ **2013-01-02–2017-08-15** วันที่และปริมาณเดิมไม่เปลี่ยน ไม่มีการเติมช่องว่างเป็นศูนย์

| SKU | Observations | รวมหน่วยต้นฉบับ | วันไม่พบ observation ในช่วง SKU | ช่วงต่อเนื่องสูงสุด (วัน) |
| --- | ---: | ---: | ---: | ---: |
| 105574 | 1,546 | 8,146.000 | 141 | 145 |
| 105575 | 1,671 | 16,785.000 | 16 | 286 |
| 105857 | 1,149 | 5,741.000 | 538 | 61 |
| รวม | **4,366** | **30,672.000** | — | — |

รวม `quantity_milli = 30672000`; หน่วย `source_unit` ไม่ยืนยันว่าเป็นชิ้นหรือกิโลกรัม และผลรวมนี้ไม่ใช่รายได้

- CSV UTF-8 ผ่าน `parseSalesCSVBytes` จากเว็บจริงทั้งสองไฟล์ ขนาด 401,025/36,726 bytes และ 4,000/366 แถว ภายใน 1 MiB และ 10,000 แถวต่อไฟล์
- SHA-256 ตรงกับ read-back evidence และ prepared evaluation manifest; เป็นการตรวจสำเนาในเครื่องใหม่ ไม่ใช่การเช็ค S3 live รอบใหม่
- คำนวณ source ID ซ้ำจาก `[favorita, original_store, original_sku, original_date]` ครบทุกแถว; unique source IDs 4,366; duplicate store/SKU/day 0
- Required missing fields 0, negative rows 0, observed zero rows 0, SKU ตรง **source catalog** 3/3 การตรวจนี้ยังไม่ได้ยืนยันสินค้าใน StockSense
- Negative 0 หมายถึง prepared demand subset นี้เท่านั้น; returns และ precision exclusions ของ raw source ถูกแยกไว้ก่อนหน้า
- Python stdlib ตรวจแยกจาก Node: ยอดรวมรายสินค้า/รายเดือน จำนวนแถว วันขาดและช่วงต่อเนื่องตรงกัน รวมทั้ง HTML มีข้อมูลครบทุกแถวและลิงก์ไฟล์รายงานครบ
- รันตัวสร้างซ้ำได้รายงานเดิมโดยไม่เขียนทับข้อมูลที่ต่างกัน

ข้อมูลนี้ซ้ำกับ Favorita full ตาม `source_id` ห้ามนำมานับเป็นยอดขายเพิ่มอีกชุด รายงานไม่ใส่ inventory, supplier cost, purchase หรือ transfer สมมติปนกับ observed sales

## ตัวอย่างจริง

| SKU | วันที่ | quantity_milli | หน่วยต้นฉบับ |
| --- | --- | ---: | ---: |
| 105574 | 2013-01-02 | 8000 | 8.000 |
| 105575 | 2013-01-02 | 15000 | 15.000 |

ไฟล์นำเข้าเดิมยังใช้ `source_id,sku,date,quantity_milli`; ไม่สร้าง format นำเข้าใหม่ ไม่มี placeholder UUID และไม่มี API payload ที่พร้อม submit

## AI ที่ตรวจจากหลักฐานเดิม

รอบนี้คำนวณ MAE/WAPE ซ้ำจาก predictions ของ worker จริงที่บันทึกไว้ และเทียบ actual ทั้ง 21 SKU-days กับ CSV; **ไม่ได้รันโมเดลใหม่** การแบ่ง holdout ยังคงอยู่หลัง training

| SKU | โมเดลรอบเดิม | Training days | MAE หน่วย | WAPE |
| --- | --- | ---: | ---: | ---: |
| 105575 | LightGBM | 279 | 5.384143 | 39.672632% |
| 105574 | seasonal_naive | 138 | 2.857143 | 54.054054% |
| 105857 | seasonal_naive | 54 | 7.000000 | 89.090909% |

เป็นผลย้อนหลังเฉพาะตัวอย่าง ไม่ใช่ความแม่นยำทั้งบริษัทหรือยอดขายปัจจุบัน หลักฐานเดิม: `.local/datasets/favorita/s3-demo-offline-replay-20261025.json`

## ไฟล์และคำสั่ง

- [รายงาน JSON](../../.local/datasets/favorita-offline-preview-v1/report.json): รายไฟล์ hashes, totals, continuity, provenance และข้อจำกัด
- [สรุป SKU CSV](../../.local/datasets/favorita-offline-preview-v1/sku-summary.csv)
- [ผลรวมรายเดือนเฉพาะ observations](../../.local/datasets/favorita-offline-preview-v1/monthly-observed.csv)
- [หลักฐานการตรวจอิสระ](../../.local/datasets/favorita-offline-preview-v1/verification.json)

จาก repository root ใช้ Node ที่มีอยู่แล้ว ไม่ต้องติดตั้ง dependency:

```powershell
node .local/datasets/build-favorita-offline-preview.mjs
& .\services\ai-worker\.venv\Scripts\python.exe .local/datasets/verify-favorita-offline-preview.py
```

## ขั้นถัดไปผ่าน API

ต้องระบุ demo environment ที่ไม่ใช่ production/staging และใช้การยืนยันตัวตน Cognito ที่ถูกต้องผ่านกลไกเก็บ secret ของระบบ ไม่ส่ง token หรือรหัสผ่านในแชต จากนั้นอ่าน/สร้างองค์กร Favorita แยก เลือก saved branch สำหรับ original store `1` และ saved SKU ทั้งสาม แล้วใช้ UUID ที่ API คืนจริงเพื่อสร้าง resolved preview

ขณะนี้ organization/branch/product IDs เป็น `null` ในรายงาน การตรวจ source catalog ไม่ทดแทน saved reference resolution และไม่มีคำกล่าวว่า import พร้อมใช้งาน หยุดก่อน `POST /api/v1/sales/import` จนได้รับอนุมัติการนำเข้ายอดขายโดยชัดแจ้ง
