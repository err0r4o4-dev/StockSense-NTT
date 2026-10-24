import { z } from "zod";

const savedRecord = z.object({ id: z.string().uuid(), organization_id: z.string().uuid(), name: z.string().min(1), created_at: z.string().datetime({ offset: true }), archived_at: z.string().datetime({ offset: true }).nullable().optional(), lifecycle_version: z.number().int().safe().min(1).optional() });
export const productDetailSchema = savedRecord.extend({ sku: z.string().min(1), unit: z.string().min(1), safety_stock_milli: z.number().int().safe().min(0).max(1_000_000_000_000), category_id: z.string().uuid().nullable().optional() });
export const supplierDetailSchema = savedRecord.extend({ lead_time_days: z.number().int().safe().min(0).max(365) });

export function readCatalogDetail<T extends { id: string; organization_id: string }>(value: unknown, schema: z.ZodType<T>, organizationId: string, id: string): T {
  const result = schema.safeParse(value);
  if (!result.success || result.data.id !== id || result.data.organization_id !== organizationId) throw new Error("Unable to load this data");
  return result.data;
}

export function currentCatalogDetailReady<T extends { id: string; organization_id: string; archived_at?: string | null }>(state: { status: string; fetchStatus: string; data: unknown } | undefined, schema: z.ZodType<T>, organizationId: string, id: string, { activeOnly = false }: { activeOnly?: boolean } = {}): boolean {
  if (state?.status !== "success" || state.fetchStatus !== "idle") return false;
  try { return !readCatalogDetail(state.data, schema, organizationId, id).archived_at || !activeOnly; } catch { return false; }
}
