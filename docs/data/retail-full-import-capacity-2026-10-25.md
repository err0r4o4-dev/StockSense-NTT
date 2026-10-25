# แผนความจุสำหรับนำเข้าข้อมูลจริงทั้งหมด

> **สถานะใหม่ 25 ตุลาคม 2026:** ผู้ใช้อนุมัติงานเต็มและเพิ่มความจุแล้ว RDS เป็น `db.m7g.large` / 150 GiB และ snapshot `stocksense-pre-retail-bulk-20261025` พร้อมใช้งาน ตัวนำเข้า private Fargate เริ่มทำงานจริงเวลา 21:17 น. Asia/Bangkok แต่ยังไม่ครบทั้งสามชุด ดูสถานะและวิธีตรวจยอดใน [บันทึกงานเต็ม](retail-full-import-2026-10-25.md) เนื้อหาด้านล่างเป็นการประเมินก่อนอนุมัติ จึงไม่ใช่สถานะทรัพยากรปัจจุบัน

ผู้ใช้ขอให้นำเข้าข้อมูลที่เตรียมไว้ทั้งหมดเข้าสู่เว็บ StockSense เมื่อ 25 ตุลาคม 2026 ข้อมูลเต็มที่เตรียมแล้วมี 185,148,900 observations ในสาม source แยกกัน โดยชุด Favorita 4,366 แถวแรกถูกนำเข้าแล้วในองค์กร `Favorita Historical` เพื่อยืนยันเส้นทางจริง

## ขนาดงานที่วัดจากไฟล์จริง

| Source | Sales CSV | Observations | SKU | Source branches |
| --- | ---: | ---: | ---: | ---: |
| Favorita | 31,385 | 125,436,762 | 4,036 | 54 |
| M5 | 14,800 | 59,181,090 | 3,049 | 10 |
| UCI Online Retail II | 133 | 531,048 | 4,877 | 1 logical channel |
| **รวม** | **46,318** | **185,148,900** | **11,962 source SKUs** | **65** |

ไฟล์ที่เตรียมไว้แบ่งไม่เกิน 4,000 แถวต่อไฟล์และไม่เกินประมาณ 405 KB ต่อไฟล์ แต่การ import API รับได้ไม่เกิน 10,000 แถวและ body 2 MiB ต่อคำขอ ดังนั้นชุดเต็มยังต้องอย่างน้อย 46,318 transaction requests ถ้าใช้ไฟล์เดิมหนึ่งไฟล์ต่อ request

## ทำไมยังไม่ยิงชุดเต็ม

- API ที่ deploy เป็น Lambda timeout 29 วินาที และ `POST /sales/import` insert ทีละแถวใน transaction เดียว
- การนำเข้า Favorita demo จริง 4,366 แถวใช้เวลาประมาณ 20 วินาทีและใช้คำขอเดียว จึงไม่มี margin เพียงพอสำหรับ request ที่ใหญ่ขึ้นหรือ retry จำนวนมาก
- Lambda จำกัด concurrency ไว้ 2 และฐานข้อมูล staging เป็น RDS PostgreSQL `db.t4g.micro` storage 20 GiB ตาม runbook ที่ deploy อยู่
- ตาราง `sales_records` มี primary key บน `(organization_id, source_id)` และ index `sales_series` บน `(organization_id, branch_id, product_id, date)` ทุก observation จึงใช้พื้นที่ฐานข้อมูลและ index มากกว่าขนาด CSV; ยังไม่มีผลวัดจริงว่าพื้นที่ 20 GiB รองรับชุดเต็มหรือไม่
- การส่งผ่านหน้าเว็บทีละไฟล์จะใช้เวลาอย่างน้อยประมาณ **257 ชั่วโมง** จากเวลาทดสอบ 20 วินาทีต่อ request (Favorita 174.4 ชั่วโมง, M5 82.2 ชั่วโมง, UCI 0.7 ชั่วโมง แบบต่อเนื่อง) และยังต้องสร้างแคตตาล็อก 11,962 SKU กับ 65 สาขา
- ข้อมูลเป็นประวัติถึงปี 2011–2017 ไม่ใช่ยอดขายปัจจุบัน และ API forecast ปัจจุบันต้องการประวัติที่จบถึงเมื่อวาน UTC; การ import ทั้งหมดจะไม่ทำให้ forecast ปัจจุบันผ่านเงื่อนไขเอง

จึงยังไม่ได้เริ่มยิงคำขอชุดใหญ่ และไม่ได้สร้างองค์กร/สินค้าเพิ่มจากชุดแรก เพื่อไม่ให้ได้ข้อมูลค้างครึ่งทางหรือสร้างค่าใช้จ่ายโดยไม่มี rollback/reconciliation ที่วัดแล้ว

## วิธีที่ต้องทำก่อน import เต็ม

1. แยกองค์กรตาม source (Favorita, M5, UCI) และสร้าง saved branch/product catalog จาก manifest ด้วย job ที่ทำซ้ำได้และบันทึก mapping จริง
2. เพิ่มพื้นที่และวัด headroom ของ RDS จาก snapshot/restore หรือเลือกฐานข้อมูล staging ที่รองรับขนาดข้อมูลพร้อม backup และ rollback
3. ทำ one-off private import task ใน VPC ที่อ่าน prepared objects จาก private S3 แล้วใช้ PostgreSQL `COPY`/bulk insert แบบ chunked โดยคง source ID เดิม, organization scope, idempotency และ import-job reconciliation; ไม่ส่ง 46,318 requests ผ่าน Lambda
4. เพิ่ม checkpoint ต่อ source/file, duplicate/conflict handling, row counts, checksum/manifest binding และหยุดเมื่อพื้นที่หรือ validation ไม่ผ่าน
5. ทดสอบกับหนึ่ง source และตรวจ dashboard/import history/forecast boundary ก่อนขยายไป source ถัดไป

ขั้นตอนที่ 2–4 เป็นการเปลี่ยน infrastructure และใช้ทรัพยากร AWS เพิ่ม ต้องได้รับอนุมัติ deployment/ค่าใช้จ่ายและกำหนด target staging organization ก่อนเริ่ม ขณะนี้ credentials AWS CLI สำหรับตรวจ S3 สดก็หมดอายุอยู่ และไม่ควรใช้ owner database credentials จากเครื่องนักพัฒนา

หลักฐานงานชุดแรก: [retail-live-import-2026-10-25.md](retail-live-import-2026-10-25.md), preflight manifests ใต้ `.local/datasets/import-preflight-v1/` และข้อมูลจริงใต้ `.local/datasets/{favorita,m5,uci}/` ทั้งหมดคง source dates/quantities ไม่สร้าง stock movement หรือ synthetic observation
