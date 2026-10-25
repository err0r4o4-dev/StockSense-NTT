# คู่มือสถานการณ์ครบวงจร

ตัวเลขด้านล่างคือ input และ **ผลคาดหมาย** จากการดำเนินการกับองค์กร demo ว่าง ไม่มี API/database transaction ถูกทำโดยชุดข้อมูลนี้ กรอกจำนวนใน UI ตามหน่วยที่หน้าจอระบุ; ช่องสินค้าเต็มกรอก 200 ถุง แต่ช่อง API ใช้ `200000` พันส่วน

## 1. เตรียม baseline

สร้าง master data และ opening stock ตาม README ให้สำเร็จ แล้วตรวจหลัง reload ทุกสาขา สต็อกเริ่มต้นไม่มี reservations และไม่มี incoming purchase/transfer จด ID ที่ server คืนจริง อย่าส่งชื่อหรือรหัสอ้างอิงในช่อง UUID

สร้าง forecast ทั้ง 6 คู่ ก่อนเปิดคำแนะนำโอน เพราะต้นทางต้องมี forecast เช่นกัน ถ้า deployed version ไม่รองรับหรือ history stale ให้หยุดที่ผล offline ที่แนบ; ไม่ bypass freshness หรือ permission และไม่เลื่อนข้อมูลจริง

## 2. ดู risk และ recommendations

ข้าวกรุงเทพฯ และน้ำแร่เชียงใหม่ควรเสี่ยงขาด บะหมี่เชียงใหม่ควร warning ส่วนที่เหลือควร healthy ภายใต้ forecast ปัจจุบันและไม่มี arrivals ชื่อโมเดล/ตัวเลขอาจเปลี่ยนตาม runtime จึงใช้ผล API ที่ได้จริง

น้ำแร่กรุงเทพฯ ไม่ถูกติด severity `overstock` โดยระบบปัจจุบัน แต่สามารถพิจารณาส่วนเกินหลังหัก demand และ safety ได้ ดู `timing_feasible` และ source projection ก่อนเลือกแผน ข้าวที่มีเพียง 10 ถุงอาจขาดก่อน supplier ส่งถึงในสามวัน; สั่งเพิ่มแล้วไม่ได้แปลว่าปัญหาก่อนของมาถึงหายไป

## 3. Approval และบุคคลสองคน

สร้าง policy `approval-policy.json` ใน **องค์กร demo เท่านั้น** เป็น policy ที่ต้องอนุมัติทุกมูลค่า ผู้สร้าง/ส่งคำขอใช้ Operator (`organization_admin`) ส่วน Reviewer เป็น **Cognito subject อีกคน** ที่มี `purchasing_manager` และ scope ครบ ไม่เปิด self approval และไม่เปลี่ยนบัญชีสิทธิ์ของคนอื่น หากมีบัญชีเดียว ให้สาธิตถึง draft แล้วแจ้งว่า approval ยังไม่ได้ทดสอบ

คำสั่งอนุมัติควรอ้าง document version และ step ปัจจุบัน ผ่าน UI ปกติ ถ้า conflict/หมดอายุ ให้ทบทวนเอกสารใหม่ ไม่ลัดสถานะ

## 4. ซื้อข้าวและรับบางส่วน

สร้าง purchase draft ที่หลังร้านกรุงเทพฯ เลือก Demo Thai Harvest และ `DEMO-RICE-5KG` 200 ถุง (MOQ 100, แพ็กสั่งซื้อ 1) ราคาที่บันทึกใน supplier terms คือ 145 บาท/ถุง **รวม 29,000 บาท** Server เป็นผู้คำนวณราคา/ยอดรวม ไม่กรอก total แทน server

ลำดับ: draft → submit → คนที่สอง approve → release → receive ไม่ข้าม release และไม่เพิ่ม on-hand เมื่อเพียงสร้าง/อนุมัติ/ปล่อยใบสั่งซื้อ

| ขั้น | รับดี / ปฏิเสธ | On-hand ข้าวกรุงเทพฯ | ยังค้างรับ | สถานะคาดหมาย |
| --- | --- | ---: | ---: | --- |
| เริ่มต้น / หลัง release ก่อนรับ | — | 10 | 200 | released |
| รับครั้งที่ 1 | ดี 150 / เสีย 10, เหตุผลถุงเสียหาย | 160 | 50 | partially_received |
| รับครั้งที่ 2 | ดี 50 / เสีย 0 | 210 | 0 | completed |

ของเสียไม่เพิ่ม stock และของเสีย purchase ยังต้องส่งทดแทน จึงค้างรับ 50 ไม่ใช่ 40 ถุง ตรวจ receipt history/ledger หลังแต่ละครั้ง ตัวเลขนี้ไม่มีการตัดขายอัตโนมัติจาก sales history หรือ forecast

จำนวน 200 ถุงเป็น input เลือกเองเพื่อเดิน workflow ไม่ใช่คำอ้างว่า AI แนะนำตรง 200 ทุกครั้ง คำสั่งซื้อมี lead time และ expected arrival ของตัวเอง; การรับจำลองต้องทำเมื่อมีเหตุการณ์รับสินค้าที่ตั้งใจสาธิต ไม่แก้นาฬิกาหรือ backdate เพื่ออ้างผล

## 5. โอนน้ำแร่ 240 ลัง

สร้าง route กรุงเทพฯ → เชียงใหม่ lead time 1 วัน ค่าโอน 500 บาท จาก `transfer-policies.csv` แล้วสร้าง transfer **draft** น้ำแร่ 240 ลังจาก `BKK-01-BACK` ไป `CM-01-BACK` ต้องมี supplier terms เพื่อคำนวณฐานมูลค่าอนุมัติ และ policy ที่ตรงรายการ

ฐานอนุมัติเมื่อมีราคาเดียวคือ 240 × 55 + 500 = **13,700 บาท** เป็นฐานอนุมัติ ไม่ใช่ค่าใช้จ่ายซื้อสินค้าใหม่

| ขั้น | กรุงเทพฯ on-hand | กรุงเทพฯ reserved | เชียงใหม่ on-hand | In-transit |
| --- | ---: | ---: | ---: | ---: |
| draft / pending approval | 1,200 | 0 | 80 | 0 |
| final approval | 1,200 | 240 | 80 | 0 |
| dispatch | 960 | 0 | 80 | 240 |
| รับดี 240, ปฏิเสธ 0 | 960 | 0 | 320 | 0 |

ผลรวม stock ต้นทาง+ปลายทาง+in-transit คง 1,280 ลังตลอด แต่ in-transit ขายไม่ได้ ก่อน dispatch ให้ยืนยันว่าต้นทางเหลือพอกับ demand/safety; ก่อน receipt ห้ามปลายทางเพิ่ม on-hand

## 6. เติมชั้นขายและตรวจนับ

ใช้บะหมี่กรุงเทพฯ ซึ่งยังมีหลังร้าน 400 แพ็กและ shelf 0 สร้าง replenishment 24 แพ็กจากหลังร้านไปชั้นขาย: reserved → confirm หลัง confirm หลังร้าน 376, shelf 24, รวม 400 แพ็ก ต้องเห็นการเคลื่อนไหวออก/เข้าคู่กัน

จากนั้นสร้าง physical count **หลังร้าน**: expected 376, counted 373, variance -3 แพ็ก กด Apply เมื่อ expected ยังไม่เปลี่ยน หลัง apply หลังร้าน 373, shelf 24, รวม 397 แพ็ก ตรวจนับใช้จำนวนที่นับได้ทั้งก้อน ไม่ใช่ signed delta -3 ถ้า expected เปลี่ยนระหว่างทำให้ทบทวนใหม่ตาม UI

## 7. ตรวจความถูกต้องและการกู้คืน

- Sales history มีงานที่นับ inserted/duplicates ถูกต้อง ยอด stock ไม่เปลี่ยนจาก import หรือ forecast
- Purchase receipt แรกเพิ่ม ledger +150, ครั้งสอง +50 ถุง ของเสีย 10 ไม่เพิ่ม stock
- Transfer dispatch ลดต้นทาง 240 ลัง; receipt เพิ่มปลายทาง 240 โดยไม่มีการเพิ่มก่อนรับ
- Replenishment มี -24/+24 คนละ location; count มี -3 แพ็ก ทั้งหมดมีเหตุผลและ document/task reference ตามระบบ
- ดู audit และ reload เพื่อยืนยัน persisted records โดยไม่อ้างจำนวน audit/outbox ล่วงหน้า
- ถ้า response ไม่ชัดเจน ใช้ Retry original attempt ที่เก็บ body/key เดิม หรือดูสถานะเอกสาร/ประวัติก่อนทำซ้ำ ไม่สร้าง key ใหม่เพื่อบังคับให้ผ่าน
- ถ้าจะสาธิต import ซ้ำ ให้ใช้ไฟล์เดิมไม่เปลี่ยน source ID: เมื่อข้อมูลทั้งหมดเหมือนเดิมคาด inserted 0 / duplicates 162 และ stock คงเดิม หาก conflict ให้หยุดตรวจข้อมูลเดิม
- ไม่ต้องลองข้อมูลผิด/over-receipt กับ production; ใช้เฉพาะองค์กร demo ที่ตั้งใจทดสอบ

การรีเซ็ตเพื่อถ่ายซ้ำต้องทบทวนยอดและเอกสารจริง ห้ามส่ง opening adjustment หรือ receipt เดิมซ้ำเพื่อจัดฉากให้ตรง baseline
