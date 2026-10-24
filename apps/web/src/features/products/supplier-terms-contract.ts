import { z } from "zod";

export const persistedSupplierTerms = z.object({ id: z.string().uuid(), organization_id: z.string().uuid(), supplier_id: z.string().uuid(), product_id: z.string().uuid(), unit_cost_minor: z.number().int().safe().min(0).max(1_000_000_000), moq_milli: z.number().int().safe().min(1).max(1_000_000_000_000), pack_milli: z.number().int().safe().min(1).max(1_000_000_000_000) });
const displayedSupplierTerm = persistedSupplierTerms.extend({ product_name: z.string().min(1), sku: z.string().min(1) });
export type SupplierTerm = z.infer<typeof displayedSupplierTerm>;
export const supplierTermsPageSize = 20;
export const supplierTermsMaximumOffset = 100_000;
const pageSchema = z.object({ items: z.array(displayedSupplierTerm).max(supplierTermsPageSize), next_offset: z.number().int().safe().min(0).nullable() });

export function readSupplierTermsPage(value: unknown, organizationId: string, supplierID: string, offset: number) {
  const result = pageSchema.safeParse(value);
  if (!result.success || result.data.items.some((item) => item.organization_id !== organizationId || item.supplier_id !== supplierID || item.id !== item.product_id)
    || new Set(result.data.items.map((item) => item.product_id)).size !== result.data.items.length
    || (result.data.next_offset !== null && (result.data.items.length !== supplierTermsPageSize || result.data.next_offset !== offset + supplierTermsPageSize))) throw new Error("Invalid saved supplier terms page.");
  return result.data;
}
