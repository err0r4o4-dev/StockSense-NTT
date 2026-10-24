import { z } from "zod";
import { apiRequest } from "../../lib/api";
import type { ParsedSalesCSV, SalesIssue, SalesMapping } from "./csv";

export type ProductReferenceKind = "uuid" | "sku" | "barcode";
export type ProductReferenceIndex = Map<string, string | null>;
const PAGE_SIZE = 500;
const MAX_REFERENCES = 10_000;

export async function loadProductReferences(organizationId: string, kind: Exclude<ProductReferenceKind, "uuid">, signal: AbortSignal): Promise<ProductReferenceIndex> {
  z.string().uuid().parse(organizationId);
  const productSchema = z.object({ organization_id: z.literal(organizationId), id: z.string().uuid(), sku: z.string().min(1) });
  const barcodeSchema = z.object({ organization_id: z.literal(organizationId), product_id: z.string().uuid(), barcode: z.string().min(1) });
  const pageSchema = z.object({ items: z.array(kind === "sku" ? productSchema : barcodeSchema).max(PAGE_SIZE) });
  const index: ProductReferenceIndex = new Map();
  const resource = kind === "sku" ? "products" : "product-barcodes";
  for (let offset = 0; offset <= MAX_REFERENCES; offset += PAGE_SIZE) {
    signal.throwIfAborted();
    // Historical sales may legitimately reference an archived product. The
    // catalog directory defaults to active rows, so imports opt into the full
    // identity index explicitly; barcode/unit collection routes ignore this
    // filter and retain their existing historical behavior.
    const status = kind === "sku" ? "&status=all" : "";
    const response = await apiRequest(`/${resource}?limit=${PAGE_SIZE}&offset=${offset}${status}`, { organizationId, signal });
    signal.throwIfAborted();
    const parsed = pageSchema.safeParse(response);
    if (!parsed.success) throw new Error("Saved product references could not be validated for this organization. Retry or use product UUIDs.");
    if (offset + parsed.data.items.length > MAX_REFERENCES) throw new Error("Product resolution supports at most 10000 saved references. Use saved product UUIDs for this larger catalog.");
    for (const item of parsed.data.items) {
      const reference = "sku" in item ? item.sku : item.barcode;
      const productId = "id" in item ? item.id : item.product_id;
      index.set(reference, index.has(reference) && index.get(reference) !== productId ? null : productId);
    }
    if (parsed.data.items.length < PAGE_SIZE) return index;
  }
  throw new Error("Product resolution supports at most 10000 saved references. Use saved product UUIDs for this larger catalog.");
}

export function resolveProductReferences(parsed: ParsedSalesCSV, mapping: SalesMapping, index: ProductReferenceIndex): { parsed: ParsedSalesCSV; issues: SalesIssue[] } {
  const column = mapping.product_id;
  if (!Number.isInteger(column) || column < 0 || column >= parsed.headers.length) return { parsed, issues: [] };
  const issues: SalesIssue[] = [];
  const records = parsed.records.map((record, position) => {
    const reference = record[column];
    const productId = index.get(reference);
    if (!productId) issues.push({ row: position + 2, field: "product_id", message: productId === null ? "Product reference is ambiguous in the saved catalog. Correct the catalog or use a product UUID." : "Product reference was not found in this organization's saved catalog. Matching is exact, including case and leading zeros." });
    const resolved = [...record];
    if (productId) resolved[column] = productId;
    return resolved;
  });
  return { parsed: { ...parsed, records }, issues };
}
