import { describe, expect, it } from "vitest";
import { parseSalesExcelBytes } from "./excel";

const product = "00000000-0000-4000-8000-000000000003";

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function zip(entries: Record<string, string>): Uint8Array {
  const encoder = new TextEncoder();
  const local: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  const put32 = (view: DataView, at: number, value: number) => view.setUint32(at, value >>> 0, true);
  const put16 = (view: DataView, at: number, value: number) => view.setUint16(at, value, true);
  for (const [name, value] of Object.entries(entries)) {
    const nameBytes = encoder.encode(name);
    const data = encoder.encode(value);
    const localRecord = new Uint8Array(30 + nameBytes.length + data.length);
    const localView = new DataView(localRecord.buffer);
    put32(localView, 0, 0x04034b50); put16(localView, 4, 20); put16(localView, 6, 0); put16(localView, 8, 0);
    put16(localView, 10, 0); put16(localView, 12, 0); put32(localView, 14, crc32(data)); put32(localView, 18, data.length); put32(localView, 22, data.length);
    put16(localView, 26, nameBytes.length); put16(localView, 28, 0);
    localRecord.set(nameBytes, 30); localRecord.set(data, 30 + nameBytes.length); local.push(localRecord);
    const centralRecord = new Uint8Array(46 + nameBytes.length);
    const centralView = new DataView(centralRecord.buffer);
    put32(centralView, 0, 0x02014b50); put16(centralView, 4, 20); put16(centralView, 6, 20); put16(centralView, 8, 0); put16(centralView, 10, 0);
    put16(centralView, 12, 0); put16(centralView, 14, 0); put32(centralView, 16, crc32(data)); put32(centralView, 20, data.length); put32(centralView, 24, data.length);
    put16(centralView, 28, nameBytes.length); put16(centralView, 30, 0); put16(centralView, 32, 0); put16(centralView, 34, 0); put16(centralView, 36, 0); put32(centralView, 38, 0); put32(centralView, 42, offset);
    centralRecord.set(nameBytes, 46); central.push(centralRecord); offset += localRecord.length;
  }
  const centralBytes = new Uint8Array(central.reduce((total, item) => total + item.length, 0));
  let centralOffset = 0; for (const item of central) { centralBytes.set(item, centralOffset); centralOffset += item.length; }
  const localBytes = new Uint8Array(local.reduce((total, item) => total + item.length, 0));
  let localOffset = 0; for (const item of local) { localBytes.set(item, localOffset); localOffset += item.length; }
  const end = new Uint8Array(22); const endView = new DataView(end.buffer);
  put32(endView, 0, 0x06054b50); put16(endView, 4, 0); put16(endView, 6, 0); put16(endView, 8, central.length); put16(endView, 10, central.length); put32(endView, 12, centralBytes.length); put32(endView, 16, localBytes.length); put16(endView, 20, 0);
  const result = new Uint8Array(localBytes.length + centralBytes.length + end.length); result.set(localBytes); result.set(centralBytes, localBytes.length); result.set(end, localBytes.length + centralBytes.length); return result;
}

function workbookZip(sheet = "<worksheet xmlns=\"http://schemas.openxmlformats.org/spreadsheetml/2006/main\"><dimension ref=\"A1:D2\"/><sheetData><row r=\"1\"><c r=\"A1\" t=\"inlineStr\"><is><t>source_id</t></is></c><c r=\"B1\" t=\"inlineStr\"><is><t>product_id</t></is></c><c r=\"C1\" t=\"inlineStr\"><is><t>date</t></is></c><c r=\"D1\" t=\"inlineStr\"><is><t>quantity_milli</t></is></c></row><row r=\"2\"><c r=\"A2\" t=\"inlineStr\"><is><t>0001</t></is></c><c r=\"B2\" t=\"inlineStr\"><is><t>" + product + "</t></is></c><c r=\"C2\" s=\"1\"><v>45658</v></c><c r=\"D2\"><f>SUM(500,500)</f><v>1000</v></c></row></sheetData></worksheet>") {
  return zip({
    "xl/workbook.xml": "<workbook xmlns=\"http://schemas.openxmlformats.org/spreadsheetml/2006/main\" xmlns:r=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships\"><sheets><sheet name=\"Hidden\" sheetId=\"1\" state=\"hidden\" r:id=\"rId1\"/><sheet name=\"Sales\" sheetId=\"2\" r:id=\"rId2\"/></sheets></workbook>",
    "xl/_rels/workbook.xml.rels": "<Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\"><Relationship Id=\"rId1\" Target=\"worksheets/sheet1.xml\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet\"/><Relationship Id=\"rId2\" Target=\"worksheets/sheet2.xml\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet\"/></Relationships>",
    "xl/styles.xml": "<styleSheet xmlns=\"http://schemas.openxmlformats.org/spreadsheetml/2006/main\"><cellXfs count=\"2\"><xf numFmtId=\"0\"/><xf numFmtId=\"14\"/></cellXfs></styleSheet>",
    "xl/worksheets/sheet1.xml": "<worksheet xmlns=\"http://schemas.openxmlformats.org/spreadsheetml/2006/main\"><sheetData><row r=\"1\"><c r=\"A1\" t=\"inlineStr\"><is><t>wrong</t></is></c></row></sheetData></worksheet>",
    "xl/worksheets/sheet2.xml": sheet,
  });
}

describe("native Excel sales import", () => {
  it("selects the first visible worksheet and preserves strings, dates and cached formula values", async () => {
    await expect(parseSalesExcelBytes(workbookZip())).resolves.toEqual({
      headers: ["source_id", "product_id", "date", "quantity_milli"],
      records: [["0001", product, "2025-01-01", "1000"]],
      sheet: "Sales",
    });
  });

  it("rejects formulas without a cached value and fractional date serials", async () => {
    await expect(parseSalesExcelBytes(workbookZip().slice(0, 0))).rejects.toThrow(/ZIP/i);
    const formula = workbookZip().slice();
    void formula;
    await expect(parseSalesExcelBytes(workbookZip("<worksheet xmlns=\"http://schemas.openxmlformats.org/spreadsheetml/2006/main\"><sheetData><row r=\"1\"><c r=\"A1\"><f>NOW()</f></c></row></sheetData></worksheet>"))).rejects.toThrow(/cached/i);
    await expect(parseSalesExcelBytes(workbookZip("<worksheet xmlns=\"http://schemas.openxmlformats.org/spreadsheetml/2006/main\"><sheetData><row r=\"1\"><c r=\"A1\" s=\"1\"><v>45658.5</v></c></row></sheetData></worksheet>"))).rejects.toThrow(/whole day|date/i);
  });

  it("enforces worksheet dimensions and cancellation", async () => {
    const oversized = workbookZip("<worksheet xmlns=\"http://schemas.openxmlformats.org/spreadsheetml/2006/main\"><dimension ref=\"A1:AY10001\"/><sheetData/></worksheet>");
    await expect(parseSalesExcelBytes(oversized)).rejects.toThrow(/rows|columns|dimension/i);
    const controller = new AbortController(); controller.abort();
    await expect(parseSalesExcelBytes(workbookZip(), { signal: controller.signal })).rejects.toThrow(/abort/i);
  });
});
