import { describe, expect, it } from "vitest";
import { parseSalesCSV, parseSalesCSVBytes, reviewSalesCSV } from "./csv";

const branch = "00000000-0000-4000-8000-000000000001";
const product = "00000000-0000-4000-8000-000000000002";
const mapping = { source_id: 0, product_id: 1, date: 2, quantity_milli: 3 };
const csv = (quantity = "1000", date = "2026-10-19", source = "00001") => `receipt,item,day,sold\r\n${source},${product},${date},${quantity}\r\n`;

describe("CSV sales review", () => {
  it("decodes BOM and multibyte identifiers without coercion or removing real replacement characters", () => {
    const bytes = new TextEncoder().encode('\uFEFFsource,note\r\n0001,ข้าว\r\n0002,\uFFFD\r\n');
    expect(parseSalesCSVBytes(bytes)).toEqual({ headers: ["source", "note"], records: [["0001", "ข้าว"], ["0002", "\uFFFD"]] });
  });

  it.each([[0xff], [0x80], [0xc3], [0xc0, 0xaf], [0xed, 0xa0, 0x80], [0xff, 0xfe]])("rejects malformed UTF-8 bytes %j before text parsing", (...invalid) => {
    expect(() => parseSalesCSVBytes(new Uint8Array(invalid))).toThrow(/valid UTF-8/);
  });

  it("bounds the original byte input even when decoding would shrink a BOM", () => {
    const bytes = new Uint8Array(1_048_577).fill(0x61);
    bytes.set([0xef, 0xbb, 0xbf]);
    expect(() => parseSalesCSVBytes(bytes)).toThrow(/size/i);
  });

  it("handles BOM, CRLF, quoted commas, escaped quotes and newlines without coercing source IDs", () => {
    expect(parseSalesCSV('\uFEFFid,note\r\n0001,"a, b"\r\n0002,"a ""quote""\nand newline"\r\n')).toEqual({ headers: ["id", "note"], records: [["0001", "a, b"], ["0002", 'a "quote"\nand newline']] });
    expect(reviewSalesCSV(parseSalesCSV(csv()), mapping, branch, "2026-10-20").rows).toEqual([{ source_id: "00001", product_id: product, branch_id: branch, date: "2026-10-19", quantity_milli: 1000 }]);
  });

  it.each(['a,b\n"unterminated,b', 'a,b\nno"quote,b', 'a,b\n"closed"junk,b', "a,a\n1,2", "a,\n1,2", "a,b\n1", "a,b\n1,2,3"])("rejects malformed or ambiguous CSV %s", (value) => {
    expect(() => parseSalesCSV(value)).toThrow();
  });

  it.each(["", "1.5", "1e3", "-1", "1000000000001", "9007199254740993"])("blocks non-exact or out-of-range quantities %s without rounding", (quantity) => {
    expect(reviewSalesCSV(parseSalesCSV(csv(quantity)), mapping, branch, "2026-10-20").issues).toEqual(expect.arrayContaining([expect.objectContaining({ row: 2, field: "quantity_milli" })]));
  });

  it.each([["0", 0], ["1", 1000], ["1.001", 1001], ["0.001", 1], ["0001.250", 1250], ["999999999.999", 999999999999], ["1000000000", 1000000000000]])("converts product units %s to exact API thousandths", (quantity, expected) => {
    const review = reviewSalesCSV(parseSalesCSV(csv(String(quantity))), mapping, branch, "2026-10-20", "product");
    expect(review.issues).toEqual([]);
    expect(review.rows[0].quantity_milli).toBe(expected);
  });

  it.each(["", " ", " 1", "1 ", ".5", "1.", "1.0001", "1e3", "+1", "-1", "1000000000.001", "9007199254740993"])("blocks invalid product units %s without rounding or blank coercion", (quantity) => {
    const review = reviewSalesCSV(parseSalesCSV(csv(quantity)), mapping, branch, "2026-10-20", "product");
    expect(review.issues).toEqual(expect.arrayContaining([expect.objectContaining({ row: 2, field: "quantity_milli" })]));
  });

  it.each(["2026-02-30", "2026-10-21", "2026-1-01", "not-a-date"])("rejects invalid or future UTC dates %s", (date) => {
    expect(reviewSalesCSV(parseSalesCSV(csv("0", date)), mapping, branch, "2026-10-20").issues.some((issue) => issue.field === "date")).toBe(true);
  });

  it("requires distinct mapped columns, valid UUID references and unique source IDs in the file", () => {
    const parsed = parseSalesCSV(csv() + `00001,unknown,2026-10-19,0\n`);
    const review = reviewSalesCSV(parsed, mapping, branch, "2026-10-20");
    expect(review.issues).toEqual(expect.arrayContaining([expect.objectContaining({ row: 3, field: "source_id" }), expect.objectContaining({ row: 3, field: "product_id" })]));
    expect(reviewSalesCSV(parsed, { ...mapping, date: 0 }, branch, "2026-10-20").issues.some((issue) => issue.field === "mapping")).toBe(true);
    expect(reviewSalesCSV(parsed, mapping, "", "2026-10-20").issues.some((issue) => issue.field === "branch_id")).toBe(true);
  });

  it("bounds file size, row count, columns and empty imports", () => {
    expect(() => parseSalesCSV("a".repeat(1_048_577))).toThrow(/size/i);
    expect(() => parseSalesCSV("a\n" + "row\n".repeat(10001))).toThrow(/10000/);
    expect(() => parseSalesCSV(Array.from({ length: 51 }, (_, index) => `c${index}`).join(",") + "\n")).toThrow(/50/);
    expect(() => parseSalesCSV("a,b\n")).toThrow(/row/i);
    expect(reviewSalesCSV(parseSalesCSV(csv("0")), mapping, branch, "2026-10-20").issues).toEqual([]);
  });
});
