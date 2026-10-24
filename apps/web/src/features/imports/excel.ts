import type { ParsedSalesCSV } from "./csv";

export const MAX_EXCEL_BYTES = 4 * 1024 * 1024;
export const MAX_EXCEL_ENTRIES = 100;
export const MAX_EXCEL_UNCOMPRESSED_BYTES = 16 * 1024 * 1024;
export const MAX_EXCEL_ROWS = 10_000;
export const MAX_EXCEL_COLUMNS = 50;

export type ParsedSalesExcel = ParsedSalesCSV & { sheet: string };
export type ExcelParseOptions = { signal?: AbortSignal; deadlineMs?: number };

type ZipEntry = { name: string; method: number; flags: number; crc: number; compressedSize: number; uncompressedSize: number; localOffset: number };
type ActiveContext = { signal?: AbortSignal; deadlineAt: number };

const utf8 = new TextDecoder("utf-8", { fatal: true });

function fail(message: string): never { throw new Error(message); }

function checkActive(context: ActiveContext): void {
  if (context.signal?.aborted) throw new DOMException("Excel parsing was aborted.", "AbortError");
  if (Date.now() > context.deadlineAt) fail("Excel parsing exceeded its deadline.");
}

function u16(view: DataView, offset: number): number { return view.getUint16(offset, true); }
function u32(view: DataView, offset: number): number { return view.getUint32(offset, true); }

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function decodeName(bytes: Uint8Array): string {
  try { return utf8.decode(bytes); }
  catch { fail("Excel ZIP entry names must be valid UTF-8."); }
}

function normalizePath(base: string, target: string): string {
  const joined = target.startsWith("/") ? target.slice(1) : `${base.slice(0, base.lastIndexOf("/"))}/${target}`;
  const parts: string[] = [];
  for (const part of joined.split("/")) {
    if (!part || part === ".") continue;
    if (part === "..") { if (!parts.length) fail("Excel relationship escapes the workbook root."); parts.pop(); }
    else parts.push(part);
  }
  return parts.join("/");
}

function parseZipDirectory(bytes: Uint8Array, context: ActiveContext): ZipEntry[] {
  if (bytes.byteLength < 22) fail("Excel file is not a valid ZIP container.");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const min = Math.max(0, bytes.byteLength - 65_557);
  let end = -1;
  for (let offset = bytes.byteLength - 22; offset >= min; offset--) if (u32(view, offset) === 0x06054b50) { end = offset; break; }
  if (end < 0) fail("Excel ZIP end record is missing.");
  const entries = u16(view, end + 10);
  const centralSize = u32(view, end + 12);
  const centralOffset = u32(view, end + 16);
  if (entries > MAX_EXCEL_ENTRIES || centralOffset + centralSize > bytes.byteLength || centralOffset < 0) fail("Excel ZIP directory exceeds its safety bounds.");
  const result: ZipEntry[] = [];
  let offset = centralOffset;
  let total = 0;
  for (let index = 0; index < entries; index++) {
    checkActive(context);
    if (offset + 46 > bytes.byteLength || u32(view, offset) !== 0x02014b50) fail("Excel ZIP central directory is malformed.");
    const flags = u16(view, offset + 8);
    const method = u16(view, offset + 10);
    const crc = u32(view, offset + 16);
    const compressedSize = u32(view, offset + 20);
    const uncompressedSize = u32(view, offset + 24);
    const nameSize = u16(view, offset + 28);
    const extraSize = u16(view, offset + 30);
    const commentSize = u16(view, offset + 32);
    const localOffset = u32(view, offset + 42);
    const endOffset = offset + 46 + nameSize + extraSize + commentSize;
    if (endOffset > bytes.byteLength || uncompressedSize > MAX_EXCEL_UNCOMPRESSED_BYTES || total + uncompressedSize > MAX_EXCEL_UNCOMPRESSED_BYTES) fail("Excel ZIP expansion exceeds its safety bounds.");
    const name = decodeName(bytes.slice(offset + 46, offset + 46 + nameSize));
    if (!name || name.startsWith("/") || name.includes("\\") || name.split("/").includes("..")) fail("Excel ZIP contains an unsafe entry path.");
    if (flags & 0x1) fail("Encrypted Excel workbooks are not supported.");
    result.push({ name, method, flags, crc, compressedSize, uncompressedSize, localOffset });
    total += uncompressedSize;
    offset = endOffset;
  }
  return result;
}

async function inflateEntry(bytes: Uint8Array, entry: ZipEntry, context: ActiveContext): Promise<Uint8Array> {
  checkActive(context);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (entry.localOffset + 30 > bytes.byteLength || u32(view, entry.localOffset) !== 0x04034b50) fail("Excel ZIP local entry is malformed.");
  const nameSize = u16(view, entry.localOffset + 26);
  const extraSize = u16(view, entry.localOffset + 28);
  const dataStart = entry.localOffset + 30 + nameSize + extraSize;
  const dataEnd = dataStart + entry.compressedSize;
  if (dataStart > bytes.byteLength || dataEnd > bytes.byteLength) fail("Excel ZIP entry exceeds the input file.");
  const compressed = bytes.slice(dataStart, dataEnd);
  let output: Uint8Array;
  if (entry.method === 0) output = compressed;
  else if (entry.method === 8) {
    if (typeof DecompressionStream === "undefined") fail("This browser cannot decompress native Excel files safely.");
    const stream = new Blob([compressed]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
    output = new Uint8Array(await new Response(stream).arrayBuffer());
  } else fail("This Excel workbook uses an unsupported ZIP compression method.");
  checkActive(context);
  if (output.byteLength !== entry.uncompressedSize || crc32(output) !== entry.crc) fail("Excel ZIP entry failed its integrity check.");
  return output;
}

function xml(bytes: Uint8Array): XMLDocument {
  let text: string;
  try { text = utf8.decode(bytes); }
  catch { fail("Excel XML must be valid UTF-8."); }
  const document = new DOMParser().parseFromString(text, "application/xml");
  if (document.getElementsByTagName("parsererror").length) fail("Excel workbook XML is malformed.");
  return document;
}

function elements(parent: Document | Element, name: string): Element[] { return Array.from(parent.querySelectorAll("*")).filter((node) => node.localName === name); }
function first(parent: Document | Element, name: string): Element | undefined { return elements(parent, name)[0]; }

function columnIndex(reference: string): number {
  const letters = /^([A-Z]+)\d+$/i.exec(reference)?.[1];
  if (!letters) fail("Excel worksheet contains an invalid cell reference.");
  let value = 0;
  for (const character of letters.toUpperCase()) value = value * 26 + character.charCodeAt(0) - 64;
  return value - 1;
}

function dimension(value: string | null): { rows: number; columns: number } | undefined {
  if (!value) return undefined;
  const match = /^([A-Z]+)(\d+):([A-Z]+)(\d+)$/i.exec(value) ?? /^([A-Z]+)(\d+)$/i.exec(value);
  if (!match) fail("Excel worksheet dimension is malformed.");
  const startColumn = columnIndex(`${match[1]}${match[2]}`);
  const endColumn = columnIndex(`${match[3] ?? match[1]}${match[4] ?? match[2]}`);
  const rows = Number(match[4] ?? match[2]) - Number(match[2]) + 1;
  const columns = endColumn - startColumn + 1;
  if (!Number.isSafeInteger(rows) || rows < 1 || !Number.isSafeInteger(columns) || columns < 1) fail("Excel worksheet dimension is invalid.");
  return { rows, columns };
}

function decimalString(raw: string): string {
  const match = /^([+-]?)(\d+)(?:\.(\d*))?(?:[eE]([+-]?\d+))?$/.exec(raw.trim());
  if (!match) fail("Excel numeric cells must contain exact decimal values.");
  const sign = match[1] === "-" ? "-" : "";
  const integer = match[2];
  const fraction = match[3] ?? "";
  const exponent = Number(match[4] ?? 0);
  if (!Number.isSafeInteger(exponent) || Math.abs(exponent) > 100_000) fail("Excel numeric exponent is out of bounds.");
  const digits = `${integer}${fraction}`.replace(/^0+(?=\d)/, "");
  const point = integer.length + exponent;
  let value: string;
  if (point <= 0) value = `0.${"0".repeat(-point)}${digits}`;
  else if (point >= digits.length) value = `${digits}${"0".repeat(point - digits.length)}`;
  else value = `${digits.slice(0, point)}.${digits.slice(point)}`;
  value = value.replace(/(\.\d*?)0+$/, "$1").replace(/\.$/, "");
  return value === "0" || /^0(?:\.0*)?$/.test(value) ? "0" : `${sign}${value}`;
}

function excelDate(serial: string): string {
  const normalized = decimalString(serial);
  if (!/^\d+$/.test(normalized)) fail("Excel date cells must represent a whole day.");
  let day = BigInt(normalized);
  if (day >= 60n) day -= 1n;
  const milliseconds = day * 86_400_000n + BigInt(Date.UTC(1899, 11, 31));
  const timestamp = Number(milliseconds);
  if (!Number.isSafeInteger(timestamp)) fail("Excel date is outside the supported range.");
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) fail("Excel date is invalid.");
  return date.toISOString().slice(0, 10);
}

function dateFormat(formatId: number, code?: string): boolean {
  if ([14, 15, 16, 17, 18, 19, 20, 21, 22, 45, 46, 47].includes(formatId)) return true;
  if (!code) return false;
  const normalized = code.toLowerCase().replace(/"[^"]*"|\\./g, "");
  return /(^|[^a-z])[ymd](?:[^a-z]|$)/.test(normalized);
}

function parseStyles(document: XMLDocument): Set<number> {
  const custom = new Map<number, string>();
  for (const node of elements(document, "numFmt")) custom.set(Number(node.getAttribute("numFmtId")), node.getAttribute("formatCode") ?? "");
  const result = new Set<number>();
  const cellXfs = first(document, "cellXfs");
  if (!cellXfs) return result;
  elements(cellXfs, "xf").forEach((node, index) => { if (dateFormat(Number(node.getAttribute("numFmtId") ?? 0), custom.get(Number(node.getAttribute("numFmtId") ?? 0)))) result.add(index); });
  return result;
}

function textValue(node: Element): string { return node.textContent ?? ""; }

function cellValue(cell: Element, shared: string[], dateStyles: Set<number>): string {
  const formula = first(cell, "f");
  const valueNode = first(cell, "v");
  if (formula && (!valueNode || !textValue(valueNode))) fail("Excel formulas must include a cached value; recalculation is disabled.");
  const type = cell.getAttribute("t") ?? "n";
  if (type === "inlineStr") return textValue(first(cell, "is") ?? cell);
  if (type === "s") {
    const index = Number(textValue(valueNode ?? cell));
    if (!Number.isSafeInteger(index) || index < 0 || index >= shared.length) fail("Excel shared-string index is invalid.");
    return shared[index];
  }
  if (type === "str") return textValue(valueNode ?? cell);
  if (type === "b") return textValue(valueNode ?? cell) === "1" ? "1" : "0";
  if (type === "d") {
    const value = textValue(valueNode ?? cell);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) fail("Excel date cells must use a complete ISO date.");
    return value;
  }
  const value = textValue(valueNode ?? cell);
  if (!value) return "";
  return dateStyles.has(Number(cell.getAttribute("s") ?? 0)) ? excelDate(value) : decimalString(value);
}

function validateRows(rows: string[][]): ParsedSalesCSV {
  const headers = rows.shift()?.map((header) => header.trim()) ?? [];
  if (!headers.length || headers.some((header) => !header) || new Set(headers).size !== headers.length) fail("Excel headers must be nonempty and unique.");
  if (!rows.length) fail("Excel worksheet must include at least one data row.");
  const width = headers.length;
  if (width > MAX_EXCEL_COLUMNS || rows.some((row) => row.length !== width)) fail("Every Excel row must have the same number of columns as the header.");
  return { headers, records: rows };
}

function parseWorksheet(document: XMLDocument, shared: string[], dateStyles: Set<number>, context: ActiveContext): string[][] {
  const bound = dimension(first(document, "dimension")?.getAttribute("ref") ?? null);
  if (bound && (bound.rows > MAX_EXCEL_ROWS + 1 || bound.columns > MAX_EXCEL_COLUMNS)) fail("Excel worksheet dimensions exceed 10000 rows or 50 columns.");
  const rows = new Map<number, string[]>();
  let maxColumn = 0;
  for (const rowNode of elements(document, "row")) {
    checkActive(context);
    const rowNumber = Number(rowNode.getAttribute("r"));
    if (!Number.isSafeInteger(rowNumber) || rowNumber < 1 || rowNumber > MAX_EXCEL_ROWS + 1) fail("Excel worksheet row count exceeds 10000 data rows.");
    const row: string[] = [];
    for (const cell of elements(rowNode, "c")) {
      const reference = cell.getAttribute("r");
      if (!reference) fail("Excel worksheet cell is missing its reference.");
      const column = columnIndex(reference);
      if (column >= MAX_EXCEL_COLUMNS) fail("Excel worksheet column count exceeds 50 columns.");
      row[column] = cellValue(cell, shared, dateStyles);
      maxColumn = Math.max(maxColumn, column + 1);
    }
    rows.set(rowNumber - 1, row);
  }
  if (bound && bound.columns !== maxColumn && maxColumn > bound.columns) fail("Excel worksheet cells exceed its declared dimension.");
  const lastRow = Math.max(...rows.keys(), -1);
  if (lastRow < 1) fail("Excel worksheet must include a header and at least one data row.");
  if (lastRow > MAX_EXCEL_ROWS) fail("Excel worksheet has too many rows.");
  const width = Math.max(maxColumn, bound?.columns ?? 0);
  if (width < 1 || width > MAX_EXCEL_COLUMNS) fail("Excel worksheet must contain at most 50 columns.");
  const matrix: string[][] = [];
  for (let index = 0; index <= lastRow; index++) matrix.push(Array.from({ length: width }, (_, column) => rows.get(index)?.[column] ?? ""));
  return matrix;
}

export async function parseSalesExcelBytes(input: Uint8Array, options: ExcelParseOptions = {}): Promise<ParsedSalesExcel> {
  if (input.byteLength > MAX_EXCEL_BYTES) fail("Excel file size must not exceed 4 MiB.");
  const context: ActiveContext = { signal: options.signal, deadlineAt: Date.now() + (options.deadlineMs ?? 5_000) };
  checkActive(context);
  const entries = parseZipDirectory(input, context);
  const byName = new Map(entries.map((entry) => [entry.name, entry]));
  const read = async (name: string): Promise<Uint8Array> => {
    const entry = byName.get(name);
    if (!entry) fail(`Excel workbook is missing ${name}.`);
    return inflateEntry(input, entry, context);
  };
  const workbookPath = "xl/workbook.xml";
  const workbook = xml(await read(workbookPath));
  const relationships = xml(await read("xl/_rels/workbook.xml.rels"));
  const relationshipMap = new Map(elements(relationships, "Relationship").map((node) => [node.getAttribute("Id") ?? "", { path: normalizePath(workbookPath, node.getAttribute("Target") ?? ""), type: node.getAttribute("Type") ?? "" }]));
  const sheet = elements(workbook, "sheet").find((candidate) => {
    if (candidate.getAttribute("state") === "hidden" || candidate.getAttribute("state") === "veryHidden") return false;
    return relationshipMap.get(candidate.getAttribute("r:id") ?? "")?.type.endsWith("/worksheet") ?? false;
  });
  if (!sheet) fail("Excel workbook does not contain a visible worksheet.");
  const sheetPath = relationshipMap.get(sheet.getAttribute("r:id") ?? "")?.path;
  if (!sheetPath) fail("Excel worksheet relationship is missing.");
  const shared = byName.has("xl/sharedStrings.xml") ? elements(xml(await read("xl/sharedStrings.xml")), "si").map(textValue) : [];
  const dateStyles = byName.has("xl/styles.xml") ? parseStyles(xml(await read("xl/styles.xml"))) : new Set<number>();
  const parsed = validateRows(parseWorksheet(xml(await read(sheetPath)), shared, dateStyles, context));
  return { ...parsed, sheet: sheet.getAttribute("name") ?? "Sheet" };
}
