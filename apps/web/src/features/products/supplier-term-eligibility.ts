import { useQuery, useQueryClient } from "@tanstack/react-query";
import { currentCatalogDetailReady, productDetailSchema, readCatalogDetail, supplierDetailSchema } from "./catalog-detail-contract";
import { useMetadataSelectedProduct } from "./product-metadata-selection";
import { apiRequest } from "../../lib/api";

// Saved terms and active choice pages are historical snapshots. Starting a new
// replacement requires current details; original replay keeps its own gates.
export function useSupplierTermEligibility(organizationId: string, supplierID: string, productID: string) {
  const client = useQueryClient();
  // SupplierDetails owns the network read and its explicit retry control.
  useQuery({
    queryKey: ["supplier", organizationId, supplierID], enabled: false,
    queryFn: ({ signal }) => apiRequest<unknown>(`/suppliers/${encodeURIComponent(supplierID)}`, { organizationId, signal }),
    select: (value) => readCatalogDetail(value, supplierDetailSchema, organizationId, supplierID),
  });
  const product = useMetadataSelectedProduct(organizationId, productID);
  const supplierActive = () => currentCatalogDetailReady(client.getQueryState(["supplier", organizationId, supplierID]), supplierDetailSchema, organizationId, supplierID, { activeOnly: true });
  const ready = (id: string) => Boolean(id && id === productID && supplierActive() && product.ready()
    && currentCatalogDetailReady(client.getQueryState(["product", organizationId, id]), productDetailSchema, organizationId, id, { activeOnly: true }));
  return { supplierActive, ready, product };
}
