import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo } from "react";
import { z } from "zod";
import { ApiError, apiRequest } from "../../lib/api";

export const categoryReadKey = (organizationId: string, offset: number) => ["product-metadata-categories", organizationId, offset] as const;
const category = z.object({ id: z.string().uuid(), organization_id: z.string().uuid(), name: z.string().min(1).max(120) }).passthrough();
const page = z.object({ items: z.array(category).max(21) });
export type ReadCategory = z.infer<typeof category>;

export function readCategoryPage(value: unknown, organizationId: string) {
  const parsed = page.safeParse(value);
  if (!parsed.success || parsed.data.items.some((item) => item.organization_id !== organizationId)
    || new Set(parsed.data.items.map((item) => item.id)).size !== parsed.data.items.length) throw new Error("Invalid category metadata page.");
  return parsed.data;
}

export function useCategoryMetadataRead(organizationId: string, offset: number) {
  const client = useQueryClient();
  const denialKey = useMemo(() => ["product-metadata-category-read-denied", organizationId] as const, [organizationId]);
  const denial = useQuery({ queryKey: denialKey, queryFn: () => 0, initialData: 0, enabled: false, gcTime: Infinity });
  const deny = () => client.setQueryData<number>(denialKey, (value = 0) => value + 1);
  const query = useQuery({
    queryKey: categoryReadKey(organizationId, offset), enabled: Boolean(organizationId), retry: false,
    refetchOnWindowFocus: false, refetchOnReconnect: false,
    queryFn: async ({ signal }) => {
      try {
        return readCategoryPage(await apiRequest<unknown>(`/product-categories?limit=21&offset=${offset}`, { organizationId, signal }), organizationId);
      } catch (error) {
        if (error instanceof ApiError && (error.status === 401 || error.status === 403)) deny();
        throw error;
      }
    },
    select: (value) => readCategoryPage(value, organizationId),
  });
  const denied = denial.data > 0;
  useEffect(() => {
    if (query.error instanceof ApiError && (query.error.status === 401 || query.error.status === 403)) client.setQueryData<number>(denialKey, (value = 0) => value + 1);
  }, [client, denialKey, query.error]);
  const retry = async () => {
    const generation = client.getQueryData<number>(denialKey);
    const result = await query.refetch({ cancelRefetch: true });
    const state = client.getQueryState(categoryReadKey(organizationId, offset));
    if (result.status === "success" && state?.status === "success" && state.fetchStatus === "idle" && state.dataUpdatedAt === result.dataUpdatedAt && client.getQueryData<number>(denialKey) === generation) {
      try { readCategoryPage(state.data, organizationId); client.setQueryData(denialKey, 0); } catch { /* Keep denied reads quarantined after malformed recovery. */ }
    }
    return result;
  };
  const ready = (chosen?: { id: string; name?: string }) => {
    if (!organizationId || (client.getQueryData<number>(denialKey) ?? 0) > 0) return false;
    const state = client.getQueryState(categoryReadKey(organizationId, offset));
    if (state?.status !== "success" || state.fetchStatus !== "idle") return false;
    try {
      const current = readCategoryPage(state.data, organizationId).items;
      return !chosen || current.some((item) => item.id === chosen.id && (chosen.name === undefined || item.name === chosen.name));
    } catch { return false; }
  };
  const busy = query.isPending || query.fetchStatus !== "idle";
  return { query, data: query.data, busy, denied, visible: query.isSuccess && !busy && !denied, retry, ready };
}
