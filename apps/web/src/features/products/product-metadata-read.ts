import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo } from "react";
import { z } from "zod";
import { ApiError, apiRequest } from "../../lib/api";

export type MetadataKind = "barcode" | "unit";
const identity = z.object({ id: z.string().uuid(), organization_id: z.string().uuid(), product_id: z.string().uuid() });
const barcode = identity.extend({ barcode: z.string().min(1).refine((value) => Array.from(value).length <= 128 && !/[\s\p{Cc}]/u.test(value)) });
const unit = identity.extend({ name: z.string().min(1).refine((value) => Array.from(value).length <= 30 && value === value.trim()), conversion_milli: z.number().int().safe().min(1).max(1_000_000_000_000) });
const pages = { barcode: z.object({ items: z.array(barcode).max(21) }), unit: z.object({ items: z.array(unit).max(21) }) };
export const metadataReadKey = (kind: MetadataKind, organizationId: string, productID: string, offset: number) => [`product-metadata-${kind === "barcode" ? "barcodes" : "units"}`, organizationId, productID, offset] as const;

function readPage(value: unknown, kind: MetadataKind, organizationId: string, productID: string) {
  const result = pages[kind].safeParse(value);
  if (!result.success || result.data.items.some((item) => item.organization_id !== organizationId || item.product_id !== productID)
    || new Set(result.data.items.map((item) => item.id)).size !== result.data.items.length) throw new Error("Invalid product metadata page.");
  return result.data;
}

export function useProductMetadataRead(kind: MetadataKind, organizationId: string, productID: string, offset: number) {
  const client = useQueryClient();
  const denialKey = useMemo(() => ["product-metadata-read-denied", organizationId, productID, kind] as const, [organizationId, productID, kind]);
  const denial = useQuery({ queryKey: denialKey, queryFn: () => 0, initialData: 0, enabled: false, gcTime: Infinity });
  const query = useQuery({
    queryKey: metadataReadKey(kind, organizationId, productID, offset), enabled: Boolean(organizationId && productID), retry: false,
    refetchOnWindowFocus: false, refetchOnReconnect: false,
    queryFn: async ({ signal }) => {
      try {
        return readPage(await apiRequest<unknown>(`/product-${kind === "barcode" ? "barcodes" : "units"}?product_id=${encodeURIComponent(productID)}&limit=21&offset=${offset}`, { organizationId, signal }), kind, organizationId, productID);
      } catch (error) {
        if (error instanceof ApiError && (error.status === 401 || error.status === 403)) client.setQueryData<number>(denialKey, (value = 0) => value + 1);
        throw error;
      }
    },
    select: (value) => readPage(value, kind, organizationId, productID),
  });
  useEffect(() => {
    if (query.error instanceof ApiError && (query.error.status === 401 || query.error.status === 403)) client.setQueryData<number>(denialKey, (value = 0) => value + 1);
  }, [client, denialKey, query.error]);
  const ready = () => {
    if (!organizationId || !productID || (client.getQueryData<number>(denialKey) ?? 0) > 0) return false;
    const state = client.getQueryState(metadataReadKey(kind, organizationId, productID, offset));
    if (state?.status !== "success" || state.fetchStatus !== "idle") return false;
    try { readPage(state.data, kind, organizationId, productID); return true; } catch { return false; }
  };
  const retry = async () => {
    const generation = client.getQueryData<number>(denialKey);
    const result = await query.refetch({ cancelRefetch: true });
    const state = client.getQueryState(metadataReadKey(kind, organizationId, productID, offset));
    if (result.status === "success" && state?.status === "success" && state.fetchStatus === "idle" && state.dataUpdatedAt === result.dataUpdatedAt && client.getQueryData<number>(denialKey) === generation) {
      try { readPage(state.data, kind, organizationId, productID); client.setQueryData(denialKey, 0); } catch { /* An invalid current cache cannot release quarantine. */ }
    }
  };
  const busy = query.isPending || query.fetchStatus !== "idle";
  return { data: query.data, busy, visible: query.isSuccess && !busy && denial.data === 0, ready, retry };
}
