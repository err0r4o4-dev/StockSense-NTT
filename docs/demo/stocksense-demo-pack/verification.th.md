# ผลตรวจชุด Demo — 25 ตุลาคม 2026

ขอบเขต: สร้างไฟล์ข้อมูล/คู่มือและรันโมเดลในเครื่องเท่านั้น ไม่มีการเรียก operational API, อ่าน credential, เปลี่ยนฐานข้อมูล หรือส่งข้อมูลไป AWS

## คำสั่งที่รันจริง

จาก repository root:

```powershell
& services\ai-worker\.venv\Scripts\python.exe .local\demo-video-20261025\prepare_pack.py
node .local/demo-video-20261025/verify-importer.mjs
& services\ai-worker\.venv\Scripts\python.exe .local\demo-video-20261025\validate_pack.py
git diff --check -- TODO.md
```

สคริปต์ `.local/` เป็นเครื่องมือเฉพาะงานในเครื่อง ไม่ได้รวมใน ZIP หรือเป็นส่วนของ application ตัวแรกสร้างข้อมูลและเรียก CLI ของ worker 6 ครั้งตามรูปแบบด้านล่าง แต่ละครั้ง exit 0 และได้รายงานจากโมเดลจริง ไม่ใช่ผลที่ mock:

```powershell
& services\ai-worker\.venv\Scripts\python.exe -m ai_worker.evaluate --input docs/demo/stocksense-demo-pack/worker-inputs/BKK-01-DEMO-RICE-5KG.json --output docs/demo/stocksense-demo-pack/worker-results/BKK-01-DEMO-RICE-5KG.json --data-kind synthetic
```

หากรันซ้ำ ต้องเปลี่ยน `--output` เป็นชื่อใหม่ใน directory ที่มีอยู่ CLI ไม่เขียนทับรายงานเดิม

| ตรวจ | ผล |
| --- | --- |
| Worker evaluation | PASS: 6 ชุด × 54 observations, ชุดละ 7 future points; โมเดลรอบนี้ LightGBM ทุกชุด |
| CSV parser/review จริงของเว็บ | PASS: 162 แถวต่อไฟล์, ทั้งสองไฟล์ไม่มี issues |
| ขนาด CSV / JSON body โดยประมาณ | กรุงเทพฯ 13,589 / 34,611 bytes; เชียงใหม่ 13,427 / 34,449 bytes อยู่ใน limits |
| SKU resolution | PASS เฉพาะ in-memory index ที่ใช้ UUID รูปแบบถูกต้องเพื่อทดสอบ parser ไม่มี saved UUID และไม่มี HTTP request |
| Sales integrity | PASS: 324 unique source IDs, 6 series ต่อเนื่อง 54 วัน, SKU ตรง catalog, quantities เป็นจำนวนเต็ม |
| Worker provenance | PASS: SHA-256 ของ input ตรงรายงานทั้ง 6 ชุด และผลรวมตรง `forecast-results.json` / `forecast-summary.csv` |
| Scenario arithmetic | PASS: available, projection, MOQ/pack, purchase total, rejected receipt remainder, transfer conservation, replenishment และ count variance |
| Approval | PASS เฉพาะไฟล์ policy: self approval เป็น false; ยังไม่ได้ทดสอบผู้อนุมัติจริง |
| Encoding / JSON | PASS: UTF-8 และ JSON ทุกไฟล์อ่านได้ |
| Task whitespace | PASS: `git diff --check -- TODO.md`; ไฟล์ใหม่ตรวจแยกก่อนบรรจุ |

ก่อนแก้ร่าง มี preflight ล้มเหลวเพราะบะหมี่ที่ติดป้าย healthy มี stock ไม่พอ demand; แก้ baseline และใช้ forecast ที่รันจริงแล้วตรวจผ่าน ร่างตัวเลข forecast ที่ไม่ได้วัดถูกลบออก คำสั่ง `python -` เริ่มแรกเรียกไม่ได้เพราะไม่มี `python` ใน PATH; ใช้ executable ใน virtualenv ที่มีอยู่แทน

## ยังไม่ได้ตรวจ

ไม่มี signed Cognito/browser acceptance, saved-ID resolution, database transactions, stock movements, idempotent API replay, live forecast/risks/recommendations, approved purchase/transfer/receipt หรือ AWS integration ของข้อมูลชุดนี้ ไม่มีการรัน full web/Go test/lint/build เพราะไม่ได้แก้ application source การตรวจ parser และ worker เป็น local execution และไม่ได้พิสูจน์ว่า deployed version รองรับ workflow ทั้งหมด

`provenance.json` บันทึก runtime และ hash ของ source ที่ใช้ ส่วน `MANIFEST.json` และ ZIP ตรวจ bytes/SHA-256 หลังสร้าง ใช้เพื่อระบุตัวไฟล์ ไม่ใช่หลักฐานว่าได้ import หรือ execute บน cloud แล้ว
