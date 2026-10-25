# การนำเข้าข้อมูลจริงเต็มชุดเข้า StockSense

**กำลังนำเข้า ยังไม่ยืนยันว่าครบทั้งหมด** เริ่ม private Fargate task เมื่อ 25 ตุลาคม 2026 เวลา 21:17 น. Asia/Bangkok ตามการอนุมัติของผู้ใช้ ข้อมูลอ่านจาก prepared objects ใน private S3 แล้วบันทึก PostgreSQL จริง ไม่ผ่าน synchronous Lambda requests ทีละไฟล์

| Source / องค์กร | เป้าหมาย observations | ไฟล์ | สินค้า | สาขา |
| --- | ---: | ---: | ---: | ---: |
| Favorita Historical (USD) | 125,436,762 | 31,385 | 4,036 | 54 |
| M5 Historical (USD) | 59,181,090 | 14,800 | 3,049 | 10 |
| UCI Online Retail II (GBP) | 531,048 | 133 | 4,877 | 1 |
| **รวมเป้าหมาย** | **185,148,900** | **46,318** | **11,962** | **65** |

Favorita ใช้องค์กรเดิม `349b06e1-48e0-43cb-8a00-592b6b8796e9` และเก็บ identities ของสาขา/สินค้าชุดแรกไว้ ข้อมูล 4,366 แถวเดิมตรวจ duplicate ด้วย source ID และเนื้อหาเดิม จึงไม่นับเพิ่มอีกครั้ง แยก M5/UCI เป็นคนละองค์กรและ currency; ไม่เปลี่ยนวันที่ ปริมาณ หรือสร้าง stock จากยอดขายย้อนหลัง

## งานที่ทำงานจริงและจุดตรวจ

- Cluster: `StockSenseStagingFoundation-ClusterEB0386A7-yt2BzrYYcUlX`
- Import task: `87b4dc44fbd64fa684d83f051e65686f`, definition `StockSenseRetailImport20261025:7`
- Verified image digest: `sha256:d7c429aeefdd44506c1f0e93034b41f1bf6baf97a567e8a11914c227374b7421`; ECR scan COMPLETE/no findings ก่อนเริ่ม
- Read-only reconciliation task: revision 2 (task ID is recorded in `.local/retail-bulk/reconciliation-long-task.txt`), definition `StockSenseRetailReconciliation20261025:2`; the initial revision 1 was stopped and replaced with the same read-only checks and a longer wait window
- CloudWatch group: `StockSenseStagingBootstrap-MigrationLogs670D4322-TYn2MkPTPbkf`; streams `retail-import/retail-import/<task ID>`
- บันทึกสถานะไม่รวม credentials: `.local/retail-bulk/progress-*.json`; อ่านสถานะด้วย `.local/retail-bulk/check-progress.ps1` ผ่าน AWS CLI ที่ล็อกอินแล้ว

ตัวนำเข้าตรวจ manifest/file hashes, schema version 19 ที่ clean, runtime role ที่ไม่ใช่ owner/superuser/BYPASSRLS และผู้ใช้งานที่ยังเป็น unrestricted administrator ใน Favorita เดิม ใช้ transaction-local organization context และ COPY ผ่าน temporary staging table บันทึก sales/import job/audit/outbox/checkpoint ใน transaction เดียว ตรวจ conflicting observations แล้ว rollback และ resume ไฟล์ที่ commit แล้วด้วย checkpoint ที่ผูก manifest/file hash

ผลตรวจครบต้องมี importer exit 0 และ `retail import complete` พร้อม read-only reconciliation exit 0 และ `VERIFIED ALL SOURCES rows=185148900 files=46318` งานตรวจแยกกระทบยอด committed files, submitted/inserted/duplicate totals, จำนวน sales ที่บันทึกจริง, source prefixes, สินค้า/สาขา, ช่วงวันที่ และ inventory balances/movements เป็นศูนย์ต่อองค์กร ข้อความ `WAITING source=...` ระหว่างนำเข้าเป็นการรอ checkpoints ไม่ใช่ผลตรวจครบ

ช่วงวันที่ที่ต้องตรงต้นฉบับ: Favorita 2013-01-01–2017-08-15, M5 2011-01-29–2016-05-22, UCI 2009-12-01–2011-12-09

## ความจุและขอบเขตการใช้งาน

RDS เพิ่มเป็น `db.m7g.large` / 150 GiB หลัง recovery snapshot `stocksense-pre-retail-bulk-20261025` พร้อมใช้งาน ฐานข้อมูลและ tasks ยังอยู่ private subnets, public IP disabled และ TLS verify-full ตัวนำเข้าใช้ runtime secret ผ่าน ECS โดยไม่ดาวน์โหลด credential value ลงเครื่อง ไม่มีการเพิ่ม blanket identity-table grants; ให้ runtime SELECT เฉพาะ `schema_migrations` เพื่อคง schema guard

ค่าใช้จ่ายฐานข้อมูลและพื้นที่เปลี่ยนจาก `db.t4g.micro` / 20 GiB ในประมาณการเดิม งานนำเข้า/reconciliation, snapshot และ artifacts ที่เก็บอยู่มีค่าใช้จ่ายเพิ่มเติม ยังไม่มีตัวเลข invoice จริง และไม่มีการลดความจุหรือลบข้อมูลอัตโนมัติ

หลังนำเข้าเลือกองค์กรที่ต้องการใน [StockSense](https://d2j4h8wckxlww0.cloudfront.net/sales/history) แล้วดูสินค้า สาขา และประวัตินำเข้า การนำเข้าฐานข้อมูลไม่ได้ deploy dashboard/API/UI ใหม่ ไม่ยืนยันว่า dashboard sales charts หรือ current forecasts ใช้งานได้ ข้อมูลย้อนหลังไม่ผ่าน freshness gate ปัจจุบันโดยอัตโนมัติ ไม่มีการสร้าง inventory, suppliers, purchase orders, revenue หรือ forecasts จากการนำเข้าชุดนี้

## หลักฐานการทดสอบก่อนเริ่ม

ตัวนำเข้ารุ่นนี้ผ่าน Go retailimport regressions กับ disposable PostgreSQL รวม restricted provisioning/replay, COPY/RLS, duplicates/conflict และ rollback ก่อน build image และ ECR scan ไม่รัน signed-session browser acceptance ใหม่หรือ full application suite ในระหว่างงาน import ที่กำลังทำงาน รายงานชุดแรกที่ตรวจผ่านเว็บจริงอยู่ใน [retail-live-import-2026-10-25.md](retail-live-import-2026-10-25.md)
