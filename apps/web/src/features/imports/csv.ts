import { quantityText } from "../../lib/decimal-input";

export const MAX_CSV_BYTES = 1_048_576;
export const salesFields = ["source_id", "product_id", "date", "quantity_milli"] as const;
export type SalesField = typeof salesFields[number];
export type SalesMapping = Record<SalesField, number>;
export type SalesQuantityUnit = "product" | "milli";
export type ParsedSalesCSV = { headers: string[]; records: string[][] };
export type SalesRow = { source_id: string; branch_id: string; product_id: string; date: string; quantity_milli: number };
export type SalesIssue = { row: number; field: SalesField | "mapping" | "branch_id"; message: string };

export function parseSalesCSVBytes(input: Uint8Array): ParsedSalesCSV {
  if (input.byteLength > MAX_CSV_BYTES) throw new Error("CSV file size must not exceed 1 MiB.");
  let text: string;
  try { text = new TextDecoder("utf-8", { fatal: true }).decode(input); }
  catch { throw new Error("CSV must use valid UTF-8 encoding. Export the spreadsheet as UTF-8 CSV and choose it again."); }
  return parseSalesCSV(text);
}

export function parseSalesCSV(input: string): ParsedSalesCSV {
  if (new TextEncoder().encode(input).length > MAX_CSV_BYTES) throw new Error("CSV file size must not exceed 1 MiB.");
  const text = input.replace(/^\uFEFF/, "");
  const records: string[][] = [];
  let record: string[] = [];
  let value = "";
  let quoted = false;
  let closed = false;
  const finishField = () => {
    record.push(value);
    if (record.length > 50) throw new Error("CSV must contain at most 50 columns.");
    value = "";
    closed = false;
  };
  const finishRecord = () => {
    finishField();
    records.push(record);
    if (records.length > 10001) throw new Error("Import at most 10000 data rows per file.");
    record = [];
  };
  for (let index = 0; index < text.length; index++) {
    const character = text[index];
    if (character === "\0") throw new Error("CSV contains an unsupported null character.");
    if (quoted) {
      if (character === '"') {
        if (text[index + 1] === '"') { value += '"'; index++; }
        else { quoted = false; closed = true; }
      } else value += character;
    } else if (character === ",") finishField();
    else if (character === "\n" || character === "\r") {
      finishRecord();
      if (character === "\r" && text[index + 1] === "\n") index++;
    } else if (character === '"' && !value && !closed) quoted = true;
    else {
      if (closed || character === '"') throw new Error("CSV has malformed quoting. Use double quotes around fields containing commas or newlines.");
      value += character;
    }
  }
  if (quoted) throw new Error("CSV has an unterminated quoted field.");
  if (value || closed || record.length) finishRecord();
  const headers = records.shift()?.map((header) => header.trim()) ?? [];
  if (!headers.length || headers.some((header) => !header) || new Set(headers).size !== headers.length) throw new Error("CSV headers must be nonempty and unique.");
  if (!records.length) throw new Error("CSV must include at least one data row.");
  if (records.some((row) => row.length !== headers.length)) throw new Error("Every CSV row must have the same number of columns as the header.");
  return { headers, records };
}

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const productQuantity = quantityText();

export function reviewSalesCSV(parsed: ParsedSalesCSV, mapping: SalesMapping, branch: string, today = new Date().toISOString().slice(0, 10), quantityUnit: SalesQuantityUnit = "milli"): { rows: SalesRow[]; issues: SalesIssue[] } {
  const issues: SalesIssue[] = [];
  const rows: SalesRow[] = [];
  const columns = salesFields.map((field) => mapping[field]);
  if (columns.some((column) => !Number.isInteger(column) || column < 0 || column >= parsed.headers.length) || new Set(columns).size !== salesFields.length) {
    issues.push({ row: 1, field: "mapping", message: "Map each required field to a different CSV column." });
  }
  if (!uuid.test(branch)) issues.push({ row: 1, field: "branch_id", message: "Select a saved branch before reviewing rows." });
  if (issues.length) return { rows, issues };
  const seen = new Set<string>();
  for (const [index, record] of parsed.records.entries()) {
    const row = index + 2;
    const source = record[mapping.source_id];
    const product = record[mapping.product_id];
    const date = record[mapping.date];
    const quantity = record[mapping.quantity_milli];
    if (!source.trim() || source.length > 200 || seen.has(source)) issues.push({ row, field: "source_id", message: "Use a nonempty source ID of at most 200 characters, unique within this file." });
    seen.add(source);
    if (!uuid.test(product)) issues.push({ row, field: "product_id", message: "Use a saved product UUID, not a SKU or barcode." });
    const timestamp = /^\d{4}-\d{2}-\d{2}$/.test(date) ? Date.parse(`${date}T00:00:00Z`) : NaN;
    if (!Number.isFinite(timestamp) || new Date(timestamp).toISOString().slice(0, 10) !== date || date > today) issues.push({ row, field: "date", message: "Use a real YYYY-MM-DD date no later than today (UTC)." });
    let quantityMilli = Number(quantity);
    if (quantityUnit === "product") {
      const exact = productQuantity.safeParse(quantity);
      if (!exact.success) issues.push({ row, field: "quantity_milli", message: "Use a quantity from 0 to 1000000000 with up to 3 decimal places; blanks, signs and exponents are not accepted." });
      quantityMilli = exact.success ? exact.data : 0;
    } else if (!/^\d+$/.test(quantity) || !Number.isSafeInteger(quantityMilli) || quantityMilli > 1_000_000_000_000) issues.push({ row, field: "quantity_milli", message: "Use an explicit whole number from 0 to 1000000000000 in thousandths; fractions and exponents are not accepted." });
    rows.push({ source_id: source, branch_id: branch, product_id: product, date, quantity_milli: quantityMilli });
  }
  return { rows, issues };
}
