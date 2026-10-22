import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo } from "react";
import { ApiError, apiRequest } from "../../lib/api";
import { readSupplierTermsPage, supplierTermsPageSize, type SupplierTerm } from "./supplier-terms-contract";

export const supplierTermsReadKey = (organizationId: string, supplierID: string, offset: number) => ["supplier-products", organizationId, supplierID, offset] as const;

export function useSupplierTermsRead(organizationId: string, supplierID: string, offset: number) {
  const client = useQueryClient();
  const denialKey = useMemo(() => ["supplier-terms-read-denied", organizationId, supplierID] as const, [organizationId, supplierID]);
  const denial = useQuery({ queryKey: denialKey, queryFn: () => 0, initialData: 0, enabled: false, gcTime: Infinity });
  const query = useQuery({
    queryKey: supplierTermsReadKey(organizationId, supplierID, offset), enabled: Boolean(organizationId && supplierID),
    retry: false, refetchOnWindowFocus: false, refetchOnReconnect: false,
    queryFn: async ({ signal }) => {
      try {
        return readSupplierTermsPage(await apiRequest<unknown>(`/supplier-products?supplier_id=${encodeURIComponent(supplierID)}&limit=${supplierTermsPageSize}&offset=${offset}`, { organizationId, signal }), organizationId, supplierID, offset);
      } catch (error) {
        if (error instanceof ApiError && (error.status === 401 || error.status === 403)) client.setQueryData<number>(denialKey, (value = 0) => value + 1);
        throw error;
      }
    },
    select: (value) => readSupplierTermsPage(value, organizationId, supplierID, offset),
  });
  useEffect(() => {
    if (query.error instanceof ApiError && (query.error.status === 401 || query.error.status === 403)) client.setQueryData<number>(denialKey, (value = 0) => value + 1);
  }, [client, denialKey, query.error]);
  const snapshot = () => {
    if (!organizationId || !supplierID || (client.getQueryData<number>(denialKey) ?? 0) > 0) return undefined;
    const state = client.getQueryState(supplierTermsReadKey(organizationId, supplierID, offset));
    if (state?.status !== "success" || state.fetchStatus !== "idle") return undefined;
    try { return readSupplierTermsPage(state.data, organizationId, supplierID, offset); } catch { return undefined; }
  };
  const ready = (chosen?: SupplierTerm) => {
    const current = snapshot();
    return Boolean(current && (!chosen || current.items.some((item) => Object.entries(chosen).every(([key, value]) => item[key as keyof SupplierTerm] === value))));
  };
  const retry = async () => {
    const generation = client.getQueryData<number>(denialKey);
    const result = await query.refetch({ cancelRefetch: true });
    const state = client.getQueryState(supplierTermsReadKey(organizationId, supplierID, offset));
    if (result.status === "success" && state?.status === "success" && state.fetchStatus === "idle" && state.dataUpdatedAt === result.dataUpdatedAt && client.getQueryData<number>(denialKey) === generation) {
      try { readSupplierTermsPage(state.data, organizationId, supplierID, offset); client.setQueryData(denialKey, 0); } catch { /* A changed/invalid read cannot release denial. */ }
    }
  };
  return { data: snapshot(), ready, retry, snapshot, busy: query.isPending || query.fetchStatus !== "idle", denied: denial.data > 0 };
}
