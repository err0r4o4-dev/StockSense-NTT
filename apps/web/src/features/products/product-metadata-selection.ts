import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo } from "react";
import { z } from "zod";
import { ApiError, apiRequest } from "../../lib/api";
import { productDetailSchema, readCatalogDetail } from "./catalog-detail-contract";

export type MetadataProduct = z.infer<typeof productDetailSchema>;
export type ProductReadContext = { readable: boolean; ready: () => boolean; retry: () => Promise<unknown> };
const pageSchema = z.object({ items: z.array(productDetailSchema).max(21) });

function readProducts(value: unknown, organizationId: string) {
  const result = pageSchema.safeParse(value);
  if (!result.success || result.data.items.some((item) => item.organization_id !== organizationId)
    || new Set(result.data.items.map((item) => item.id)).size !== result.data.items.length) throw new Error("Invalid metadata product page.");
  return result.data;
}

function useSelectionSnapshot<T>({ queryKey, denialKey, endpoint, organizationId, enabled, parse }: { queryKey: readonly unknown[]; denialKey: readonly unknown[]; endpoint: string; organizationId: string; enabled: boolean; parse: (value: unknown) => T }) {
  const client = useQueryClient();
  const denial = useQuery({ queryKey: denialKey, queryFn: () => 0, initialData: 0, enabled: false, gcTime: Infinity });
  const query = useQuery({
    queryKey, enabled, retry: false, refetchOnWindowFocus: false, refetchOnReconnect: false,
    queryFn: async ({ signal }) => {
      try { return parse(await apiRequest<unknown>(endpoint, { organizationId, signal })); }
      catch (error) {
        if (error instanceof ApiError && (error.status === 401 || error.status === 403)) client.setQueryData<number>(denialKey, (value = 0) => value + 1);
        throw error;
      }
    },
    select: parse,
  });
  useEffect(() => {
    if (query.error instanceof ApiError && (query.error.status === 401 || query.error.status === 403)) client.setQueryData<number>(denialKey, (value = 0) => value + 1);
  }, [client, denialKey, query.error]);
  const current = () => {
    if (!enabled || (client.getQueryData<number>(denialKey) ?? 0) > 0) return undefined;
    const state = client.getQueryState(queryKey);
    if (state?.status !== "success" || state.fetchStatus !== "idle") return undefined;
    try { return parse(state.data); } catch { return undefined; }
  };
  const retry = async () => {
    if (!enabled) return;
    const generation = client.getQueryData<number>(denialKey);
    const result = await query.refetch({ cancelRefetch: true });
    const state = client.getQueryState(queryKey);
    if (result.status === "success" && state?.status === "success" && state.fetchStatus === "idle" && state.dataUpdatedAt === result.dataUpdatedAt && client.getQueryData<number>(denialKey) === generation) {
      try { parse(state.data); client.setQueryData(denialKey, 0); } catch { /* Invalid current snapshots cannot clear a prior denial. */ }
    }
    return result;
  };
  const busy = enabled && (query.isPending || query.fetchStatus !== "idle");
  return { data: query.data, busy, visible: enabled && query.isSuccess && !busy && denial.data === 0, retry, current, ready: () => current() !== undefined };
}

export function useMetadataProducts(organizationId: string, search: string, offset: number) {
  const denialKey = useMemo(() => ["metadata-product-list-denied", organizationId] as const, [organizationId]);
  const page = useSelectionSnapshot({ queryKey: ["products", organizationId, "metadata", search, offset], denialKey, endpoint: `/products?${new URLSearchParams({ search, limit: "21", offset: String(offset) })}`, organizationId, enabled: Boolean(organizationId), parse: (value) => readProducts(value, organizationId) });
  return { ...page, choice: (id: string) => page.current()?.items.slice(0, 20).find((item) => item.id === id) };
}

export function useMetadataSelectedProduct(organizationId: string, id: string) {
  const denialKey = useMemo(() => ["metadata-selected-product-denied", organizationId, id] as const, [organizationId, id]);
  return useSelectionSnapshot({ queryKey: ["product", organizationId, id], denialKey, endpoint: `/products/${encodeURIComponent(id)}`, organizationId, enabled: Boolean(organizationId && id), parse: (value) => readCatalogDetail(value, productDetailSchema, organizationId, id) });
}
