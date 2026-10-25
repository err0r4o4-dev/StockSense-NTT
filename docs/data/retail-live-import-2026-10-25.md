# ข้อมูลจริงที่นำเข้า StockSense แล้ว

นำเข้าจริงเมื่อ 25 ตุลาคม 2026 เวลา 18:39 น. Asia/Bangkok ผ่านบัญชี Cognito ที่ผู้ใช้ล็อกอินอยู่ หลังผู้ใช้ขอให้เปิดเว็บแล้วเห็นและใช้ข้อมูลจริง ใช้เว็บ [StockSense](https://d2j4h8wckxlww0.cloudfront.net/sales/history) ที่มีอยู่ ไม่ได้ deploy application หรือรัน migration

## ข้อมูลที่บันทึกและเปิดดูได้

เลือกองค์กร **Favorita Historical** แล้วเปิด **Products** หรือ **Sales import history** ข้อมูลแยกอยู่ในองค์กรใหม่ ไม่รวม retailer อื่น

| รายการ | ผลตรวจจริง |
| --- | --- |
| องค์กร | Favorita Historical, currency USD; `349b06e1-48e0-43cb-8a00-592b6b8796e9` |
| สาขาต้นฉบับ | Favorita Store 1, code `1`; `c7dafd62-5104-4dd0-84cd-a321721d4190` |
| สินค้า | SKU `105574`, `105575`, `105857`; ชื่อและ `source_unit` ตรง catalog ต้นทาง |
| ยอดขายย้อนหลัง | **4,366 observations**, 2013-01-02–2017-08-15 |
| ปริมาณรวมจาก CSV | **30,672,000 integer thousandths**, เท่ากับ 30,672 source units; ไม่ใช่รายได้หรือยอดคงคลัง |
| ผล API | HTTP **200**, inserted **4,366**, duplicates **0** |
| งานนำเข้า | `01d70e3f-22a0-4b0d-9b53-657a886e00ce`, persisted status **committed** |
| หลัง reload | ประวัติยังแสดง 4,366 และหน้าสินค้าแสดงครบ 3 SKU |
| ยอดคงคลัง/การเคลื่อนไหว | 0 / 0 ก่อนและหลัง; ไม่มีการสร้างสต็อกหรือคำสั่งซื้อ |

ใช้ CSV จริงสองไฟล์จาก `favorita/evaluation-subset-v1/demo-import/` ซึ่งเป็น observations ที่ซ้ำกับ prepared full ตาม source ID เดิม รวมเป็นไฟล์ 437,717 bytes เพื่อ review ครั้งเดียว ไม่ถือเป็นยอดขายอีกแหล่งหนึ่ง ห้ามเปลี่ยน source IDs เพื่อเลี่ยง deduplication เมื่อนำชุดเต็มเข้าภายหลัง

ตรวจ SHA-256 เทียบรายงานเดิมของทั้งสองไฟล์ ตรวจ catalog กับ manifest ชุดเต็ม อ่านทุกแถว คำนวณ source ID กลับจาก source/store/SKU/date ตรวจ unique IDs วันที่ และ integer quantities ก่อนนำเข้า ไม่มีการเลื่อนวันที่ เติมวันหาย หรือสร้าง observations ใหม่

เว็บใช้โหมด exact saved SKU และ resolve เป็น UUID ที่ API บันทึกจริง ก่อนส่งผ่านปุ่ม **Import reviewed rows** ตรวจ exact serialized request SHA-256 ตรง local payload (`2b2cdddeef9afb611a00b9b453eb1f4c841a6e026a72a9ee48eddb28987f4038`, 1,040,261 bytes) และ organization header เก็บ original idempotency key ก่อนปล่อย request จริง ไม่มีการส่งออก session/cookie/token และไม่มีการ mock response หรือ bypass authentication

## การตรวจที่ดำเนินการ

- `services/ai-worker/.venv/Scripts/python.exe -m unittest discover -s scripts -p test_retail_import_preflight.py`: **21/21 PASS**
- Python standard-library reconciliation: SHA-256 ของ CSV ทั้งสอง, exact source IDs, SKU/catalog, 4,366 แถว และยอดรวม **PASS**
- `playwright-cli -s=stocksense-submit-20261025 run-code --filename=../datasets/live-import-20261025-v1/import-reviewed.js`: **HTTP 200**, exact request/hash, inserted 4,366 / duplicates 0
- `playwright-cli -s=stocksense-submit-20261025 run-code --filename=../datasets/live-import-20261025-v1/verify-persisted.js`: **PASS** หลัง reload; `/imports` กระทบยอด submitted/inserted/duplicates/status, สินค้าทั้งสามแสดงจริง และ inventory baseline คงเดิม

หลักฐานไม่รวม credentials อยู่ใต้ `.local/datasets/live-import-20261025-v1/`: `preflight.json`, `catalog-result.json`, `payload.json`, `resolved-preview.json`, `import-attempt.json`, `import-result.json`, `verification.json`, `history-after-reload.png`, `products-visible.png` ไม่มี application source changes ในงานนำเข้านี้ ไม่รัน full web/Go/infra tests กับงานที่กำลังเปลี่ยนควบคู่ และไม่ทดสอบ replay โดยสร้าง import อีกครั้ง

## ขอบเขตที่ยังไม่สำเร็จ

นี่เป็นชุดแรก **4,366 แถวจาก Favorita** ไม่ใช่การนำเข้าทั้ง 185,148,900 observations จาก Favorita/M5/UCI และไม่ใช่ S3 verification ใหม่ งานนี้ใช้ไฟล์จริงที่มีอยู่ในเครื่องแล้ว AWS CLI session ที่ใช้ตรวจ S3 ยังคงเป็นข้อจำกัดแยกต่างหาก

Dashboard API ที่ deploy อยู่คืน product/branch/stock counts แต่ **ไม่คืน `sales_series`** การนำเข้าไม่ได้เพิ่มกราฟหรือยอดขายรวมบน Dashboard โดยอัตโนมัติ หน้าประวัติและ catalog ตรวจด้วยเว็บจริงแล้ว; การแสดง sales detail/series ต้องมี API/UI ที่รองรับเพิ่มเติม

ข้อมูลปี 2013–2017 ไม่ผ่าน freshness gate ของ forecast ปัจจุบัน ซึ่งต้องมีประวัติถึงเมื่อวาน UTC และไม่ขาดวัน จึงไม่อ้างว่าพยากรณ์ปัจจุบัน/ความเสี่ยง/คำแนะนำสำเร็จ ไม่ดัดแปลงวันที่หรือข้อมูลเพื่อให้ผ่าน gate

API จบธุรกรรมชุดนี้ในประมาณ 20 วินาที ส่วน Lambda ที่เตรียมไว้จำกัด 29 วินาที จึงห้ามอนุมานว่าการนำเข้าหลายสิบล้านแถวผ่านการส่ง synchronous requests แบบเดิมพร้อมใช้งาน ต้องประเมินปริมาณ ฐานข้อมูล เวลา ค่าใช้จ่าย และวิธี resume/reconciliation ก่อนงานเต็มชุด สินค้าคงเหลือ suppliers ราคาขาย/รายได้ และคำสั่งซื้อไม่ได้ถูกสร้างจากยอดขายย้อนหลังเหล่านี้
