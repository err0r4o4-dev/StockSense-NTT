# ตัวอย่างทดสอบ retail datasets บน S3

ดำเนินการจริงเมื่อ 25 ตุลาคม 2026 ใน region `ap-southeast-1` ภายใต้ bucket แยก `stocksense-retail-datasets-163362228763-ap-southeast-1` เปิดดูได้ใน [AWS S3 Console](https://s3.console.aws.amazon.com/s3/buckets/stocksense-retail-datasets-163362228763-ap-southeast-1?region=ap-southeast-1&tab=objects)

```mermaid
flowchart LR
  A[Raw ต้นฉบับในเครื่อง] --> B[Prepared แยกตามแหล่งข้อมูล]
  B --> C[S3 private: M5 / Favorita / UCI]
  C --> D[อ่าน CSV กลับและตรวจ hash]
  D --> E[Preview ด้วย parser จริง]
  B --> F[Worker จริง: ทดสอบย้อนหลังในเครื่อง]
  E --> G[ทบทวน demo tenant และ saved IDs]
  G --> H[รออนุมัติ import ข้อมูล]
```

## สิ่งที่อยู่บน S3 แล้ว

| Prefix ใต้ `stocksense/retail/` | ไฟล์ทั้งหมด | Bytes | ผลตรวจ |
| --- | ---: | ---: | --- |
| `favorita/prepared-full-v1/` | 31,394 | 23,811,176,641 | PASS |
| `m5/prepared-v1/` | 14,807 | 14,697,802,297 | PASS |
| `uci/prepared-v3/` | 137 | 169,916,601 | PASS |

รวม prepared **46,338 ไฟล์ / 38,678,895,539 bytes (36.023 GiB)** ไม่รวม demo และ provenance ที่แยกไว้ ทุกไฟล์ตรวจ local SHA-256 เทียบ immutable manifest และตรวจ S3 checksum/bytes/version/encryption แล้ว รวม multipart 5 ไฟล์ซึ่งคำนวณ composite SHA-256 จากขนาด part ที่ S3 คืนจริง ไม่ใช้ ETag แทน SHA-256

Bucket เปิด Block Public Access ครบ 4 ค่า, BucketOwnerEnforced, SSE-S3 (`AES256`), Versioning และ lifecycle ยกเลิก multipart ค้างเมื่อมีอายุเข้าเกณฑ์ 1 วัน การอ่าน demo โดยไม่ลงชื่อได้ `403 Forbidden` มี multipart จาก Favorita สองรอบที่หยุดไว้รวม 2,759,852,032 bytes รอ lifecycle ประมวลผล; การล้างอาจเกิดหลังพ้นเกณฑ์ ไม่รับประกันเสร็จภายใน 24 ชั่วโมง และไม่กระทบ object สมบูรณ์

Raw ต้นฉบับยังอยู่ในเครื่อง ข้อมูล Kaggle ใช้ภายใต้ competition terms และเก็บ private เท่านั้น; รายละเอียดแหล่งที่มา/ใบอนุญาตอยู่ใน [retail-datasets.md](retail-datasets.md) ไม่มีการ import PostgreSQL/API, deploy worker หรือแก้ staging/production database

## ตัวอย่าง Favorita ที่ทดสอบจริง

รายงานใหม่ที่ไม่ใช้ Computer Use: [Favorita offline preview](favorita-offline-preview.md) ตรวจ CSV ทั้ง 4,366 แถวและยอดรวม 30,672.000 source units พร้อม HTML ตารางครบทุกแถว, JSON และสรุป CSV โดยไม่มี API/database request; saved UUID resolution ยังไม่ดำเนินการ

ใช้ original store `1`, 3 SKU และ 4,366 observations ในสอง CSV วันที่ `2013-01-02` ถึง `2017-08-15` มีช่องว่างตามข้อมูลต้นฉบับ ไม่มีการเติมวันหรือเลื่อนปี ข้อมูลนี้ซ้ำกับ prepared full ตาม source ID จึงห้ามนำเข้าเป็นยอดขายเพิ่มอีกชุด

| SKU | วันที่ | quantity_milli | จำนวนหน่วยต้นฉบับ |
| --- | --- | ---: | ---: |
| `105574` | 2013-01-02 | 8000 | 8 |
| `105575` | 2013-01-02 | 15000 | 15 |

ไฟล์จริงมี header `source_id,sku,date,quantity_milli` และ source ID เดิมครบถ้วน ชุดดาวน์โหลดกลับจาก S3 อยู่ที่ `.local/datasets/s3-demo-readback-v1/` ผล parser จริงของเว็บ: **PASS**, source ID ไม่ซ้ำ 4,366 ค่า, CSV ใหญ่สุด 401,025 bytes, estimated API body สูงสุด 953,213 bytes โดยใช้ความยาว UUID เพื่อประมาณ bytes เท่านั้น ไม่มี UUID สมมติถูกส่งเข้า API

คำสั่งอ่านตัวอย่างต่อไปนี้ไม่ import หรือเปลี่ยนข้อมูลบน AWS:

```powershell
Set-Location -LiteralPath 'D:\!Project\StockSense-NTT'
$env:AWS_CONFIG_FILE = Join-Path $PWD '.local/aws/config'
$env:AWS_SHARED_CREDENTIALS_FILE = Join-Path $PWD '.local/aws/credentials'
$bucket = 'stocksense-retail-datasets-163362228763-ap-southeast-1'
$key = 'stocksense/retail/favorita/evaluation-subset-v1/demo-import/sales/1/sales-00001.csv'
aws s3api head-object --bucket $bucket --expected-bucket-owner 163362228763 --key $key --checksum-mode ENABLED --profile stocksense-datasets --region ap-southeast-1 --query '{bytes:ContentLength,sha256:ChecksumSHA256,encryption:ServerSideEncryption}'
# ไฟล์ข้างล่างเป็นสำเนาที่ดาวน์โหลดและตรวจ hash แล้ว
Get-Content '.local/datasets/s3-demo-readback-v1/sales/1/sales-00001.csv' -TotalCount 3
```

## ผล worker จริงที่รันซ้ำในเครื่อง

แยก holdout 7 วันหลัง training; worker เลือกโมเดลด้วยข้อมูล training เท่านั้น ไม่มีการใช้ AWS compute หรือ API forecast ปัจจุบันกับวันที่เก่า

| SKU / store | Training days | Holdout | โมเดล | MAE (หน่วย) | WAPE |
| --- | ---: | --- | --- | ---: | ---: |
| `105575` / `1` | 279 | 2016-12-18–2016-12-24 | LightGBM | 5.384143 | 39.672632% |
| `105574` / `1` | 138 | 2013-08-18–2013-08-24 | seasonal-naive | 2.857143 | 54.054054% |
| `105857` / `1` | 54 | 2013-06-23–2013-06-29 | seasonal-naive | 7.000000 | 89.090909% |

ผลรันซ้ำตรงกับรอบเดิมทั้ง 3 series เป็นผลวัดของตัวอย่างย้อนหลัง ไม่ใช่ความแม่นยำทั้งบริษัทหรือยอดขายปัจจุบัน ดู `.local/datasets/favorita/s3-demo-offline-replay-20261025.json`

ตัวอย่าง Stockout/Overstock และ Transfer/Purchase เป็น **synthetic assumptions** ใน `favorita/evaluation-subset-v1/provenance/synthetic-scenarios.json` บน S3 เช่น SKU `105575`: stockout สมมติ on-hand 0, overstock สมมติ 1,221.480 หน่วย, transfer สมมติ 95.004 หน่วย และ purchase สมมติ 191 หน่วย (pack/MOQ 1 หน่วย) สถานที่เพิ่มเป็น inventory locations สมมติในบริบท Favorita ไม่มีข้อสรุปว่าต้นฉบับมี stock หรือ supplier ดังกล่าว และยังไม่ได้เรียก operational risk/transfer/purchase API

## คำสั่งรันซ้ำและหลักฐาน

ใช้ PowerShell 7.2 ขึ้นไปสำหรับสคริปต์ `.ps1` ด้านล่าง Preview manifest ทำในเครื่องเท่านั้น; manifest ใช้ hash ในชื่อเพื่อให้รันซ้ำได้ผลเดิม:

```powershell
& .\scripts\retail-datasets-s3.ps1 -Dataset demo
# ตรวจ demo เดิม: ผลที่รันจริง verified 5 / uploaded 0
& .\scripts\retail-datasets-s3.ps1 -Dataset demo -ExpectedAccount 163362228763 -Execute
```

`-Execute` รองรับเฉพาะ demo ใน bucket ที่มีอยู่และผ่าน private controls ไม่เปลี่ยน bucket settings และไม่เขียนทับ object เดิม หาก bytes/hash ต่างจะหยุดให้ทบทวนเวอร์ชันใหม่

ตรวจ prepared ทุกไฟล์ด้วย SDK ที่มีอยู่แล้ว โดยนำ credential จาก CLI เข้า memory เท่านั้น (ไม่ต้องติดตั้ง CRT เพิ่ม):

```powershell
# เลือกชื่อ evidence ใหม่ทุกครั้ง; โปรแกรมปฏิเสธการเขียนทับผลเดิม
$report = '.local/datasets/s3-recheck-' + [guid]::NewGuid().ToString('N') + '.json'
& .\services\ai-worker\.venv\Scripts\python.exe scripts/verify_retail_s3.py --dataset all --bucket $bucket --expected-account 163362228763 --output $report
```

ตรวจรายการที่จะ sync ซ้ำโดยยังไม่เขียน S3:

```powershell
aws s3 sync '.local/datasets/favorita/prepared-full-v1' "s3://$bucket/stocksense/retail/favorita/prepared-full-v1/" --dryrun --profile stocksense-datasets --region ap-southeast-1
```

หลักฐานรายไฟล์/VersionId/SHA-256: `.local/datasets/s3-artifacts-verified-20261025.json` และสำเนา private `stocksense/retail/provenance/s3-artifacts-verified-20261025-0e671541bae6.json` (SHA-256 `0e671541bae69781dbcda7de3f0cf6c92df2eb0a16861aad45cc8eefb69e377c`) ผลตรวจ read-back/parser: `.local/datasets/s3-demo-readback-v1/` สคริปต์ regression ที่รัน: retail 12/12 และ S3 integrity 4/4 ผ่าน

## ค่าใช้จ่ายและขั้นถัดไป

ตรวจ [AWS pricing feed Singapore](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonS3/current/ap-southeast-1/index.json) วันที่ 2026-10-25; feed เผยแพร่ 2026-10-15 อัตรา S3 Standard tier แรก $0.025/GB-month โดย [AWS คิด GB เป็น 2^30 bytes](https://aws.amazon.com/s3/pricing/) ข้อมูล prepared ปัจจุบัน 36.023 GiB จึงคิด storage ประมาณ **$0.90/เดือน** หากเก็บเต็มเดือน ขนาดนี้แทนประมาณการเดิม 42.234 GiB

PUT/LIST $0.005 ต่อ 1,000 requests; GET/HEAD $0.0004 ต่อ 1,000 requests ดังนั้นตัวอย่าง 46,338 PUT เท่ากับประมาณ $0.232 และ 46,338 HEAD ประมาณ $0.0185 โดยจำนวน request จริงเพิ่มจาก multipart/retries การคิดเงินอาจมี versions เก่า, provenance/demo, multipart ค้าง, download/transfer, ภาษี และบริการอื่น ตัวเลขนี้เป็นประมาณการ ไม่ใช่ใบแจ้งหนี้ ไม่มีการสร้าง EC2/RDS/NAT เพิ่มสำหรับข้อมูลชุดนี้

ก่อนใช้งานประจำ แนะนำกำหนด access logging, CloudTrail data events และ CloudWatch metrics พร้อมงบและ retention; ยังไม่ได้เปิด monitoring ส่วนที่อาจมีค่าใช้จ่ายนี้

ขั้นถัดไปคือทบทวน demo organization แยกสำหรับแต่ละ retailer, สร้าง/เลือก saved catalog และ branch IDs จริงตามสิทธิ์ แล้วเปิด importer โหมด SKU เพื่อ preview หยุดก่อนยืนยัน import จนได้รับอนุมัติการนำเข้าข้อมูลโดยชัดแจ้ง รายละเอียดข้อจำกัดและ field mapping ดู [retail-datasets.md](retail-datasets.md#generated-files-and-safe-dry-run)
