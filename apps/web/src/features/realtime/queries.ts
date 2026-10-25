import type { QueryClient, QueryKey } from "@tanstack/react-query";
import { ApiError } from "../../lib/api";

const resources = new Set([
  "inventory", "movements", "inventory-counts", "receipts", "imports", "dashboard", "audit",
  "products", "product", "suppliers", "supplier", "supplier-products", "branches", "locations",
  "product-categories", "product-metadata-categories", "product-metadata-barcodes", "product-metadata-units",
  "purchase-orders", "transfers", "dispatch-transfers", "replenishments", "approvals", "approval-policies", "transfer-policies",
  "forecasts", "risks", "stock-health", "stock-alerts", "recommendations", "memberships", "account-settings", "sales-import-references",
]);

export function isServerData(key: QueryKey, organizationId: string): boolean {
  return key[1] === organizationId && resources.has(String(key[0]));
}

export async function revalidateServerData(client: QueryClient, organizationId: string): Promise<void> {
  await client.invalidateQueries({ predicate: (query) => isServerData(query.queryKey, organizationId), refetchType: "none" });
  // Keep read-denial recovery explicit; a push notification cannot release quarantine.
  await client.refetchQueries({ predicate: (query) => isServerData(query.queryKey, organizationId)
    && query.isActive() && !(query.state.error instanceof ApiError && [401, 403].includes(query.state.error.status)) }, { cancelRefetch: true });
}

export async function concealServerData(client: QueryClient, organizationId: string, status: number): Promise<void> {
  const predicate = (query: { queryKey: QueryKey }) => isServerData(query.queryKey, organizationId) || query.queryKey[0] === "organizations";
  await client.cancelQueries({ predicate });
  for (const query of client.getQueryCache().findAll({ predicate })) {
    query.setState({ data: undefined, dataUpdatedAt: 0, error: new ApiError("access_changed", "Current access must be verified", status), status: "error", fetchStatus: "idle", isInvalidated: true });
  }
}

export function viewingOlderPage(client: QueryClient, organizationId: string): boolean {
  return client.getQueryCache().findAll({ predicate: (query) => isServerData(query.queryKey, organizationId)
    && query.isActive() && query.queryKey.slice(2).some((part) => typeof part === "number" && part > 0) }).length > 0;
}
