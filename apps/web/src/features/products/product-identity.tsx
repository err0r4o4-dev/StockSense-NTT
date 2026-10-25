import { useQueries, useQueryClient } from "@tanstack/react-query";
import { useOrganization } from "../../app";
import { useI18n } from "../../i18n/provider";
import { ApiError, apiRequest } from "../../lib/api";
import { TableIdentity } from "../../ui/table-content";
import { productDetailSchema, readCatalogDetail } from "./catalog-detail-contract";
import { useMetadataSelectedProduct } from "./product-metadata-selection";

export function ProductIdentity({ id }: { id: string }) {
  const { organizationId } = useOrganization();
  const { t } = useI18n();
  const product = useMetadataSelectedProduct(organizationId, id);
  const saved = product.visible ? product.data : undefined;
  return <TableIdentity primary={saved?.name ?? t(product.busy ? "Loading product details…" : "Product details unavailable")} secondary={saved ? `${saved.sku} · ${saved.unit}` : undefined} />;
}

/** Resolve only products in the selected document, deduplicated in the shared detail cache. */
export function useDocumentProductLabels(ids: string[]) {
  const { organizationId } = useOrganization();
  const client = useQueryClient();
  const unique = [...new Set(ids)].slice(0, 100);
  const denialKeys = unique.map((id) => ["metadata-selected-product-denied", organizationId, id]);
  const denials = useQueries({ queries: denialKeys.map((queryKey) => ({ queryKey, queryFn: () => 0, initialData: 0, enabled: false, gcTime: Infinity })) });
  const queries = useQueries({ queries: unique.map((id, index) => ({
    queryKey: ["product", organizationId, id], enabled: Boolean(organizationId && id) && denials[index].data === 0, retry: false, staleTime: 30_000,
    refetchOnWindowFocus: false, refetchOnReconnect: false,
    queryFn: async ({ signal }: { signal: AbortSignal }) => {
      try { return await apiRequest<unknown>(`/products/${encodeURIComponent(id)}`, { organizationId, signal }); }
      catch (error) {
        if (error instanceof ApiError && [401, 403].includes(error.status)) client.setQueryData<number>(denialKeys[index], (value = 0) => value + 1);
        throw error;
      }
    },
    select: (value: unknown) => readCatalogDetail(value, productDetailSchema, organizationId, id),
  })) });
  return new Map(queries.flatMap((query, index) => denials[index].data === 0 && query.isSuccess && query.fetchStatus === "idle" ? [[unique[index], `${query.data.name} (${query.data.sku}) · ${query.data.unit}`] as const] : []));
}
