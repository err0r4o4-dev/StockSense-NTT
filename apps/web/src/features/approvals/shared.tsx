import type { ReactNode } from "react";
import { useQuery, useQueryClient, type UseQueryResult } from "@tanstack/react-query";
import { ApiError, apiRequest } from "../../lib/api";
import { useOrganization } from "../../app";

export const pageSize = 20;
export type Collection<T> = { items: T[]; next_offset: number | null };
export type ApprovalStep = { approver_role: string; allow_self_approval: boolean };

export type TransferOrder = {
  id: string;
  source_location_id: string;
  destination_location_id: string;
  source_name?: string;
  destination_name?: string;
  status: string;
  version: number;
  expected_date?: string | null;
  approval_step_index: number;
  approval_steps: ApprovalStep[] | null;
  approval_expires_at: string | null;
  items: { product_id: string; quantity_milli: number }[];
};

export type PurchaseOrder = {
  id: string;
  supplier_id: string;
  supplier_name: string;
  location_id: string;
  location_name: string;
  status: string;
  version: number;
  total_minor: number;
  currency: string;
  expected_date: string;
  approval_step_index: number;
  approval_steps: ApprovalStep[] | null;
  approval_expires_at: string | null;
  items: { product_id: string; quantity_milli: number; unit_cost_minor: number }[];
};

export function useCollection<T>(resource: string, offset: number, filters = "") {
  const { organizationId } = useOrganization();
  return useQuery({
    queryKey: [resource, organizationId, filters, offset],
    enabled: Boolean(organizationId),
    queryFn: ({ signal }) => apiRequest<Collection<T>>(`/${resource}?${filters ? `${filters}&` : ""}limit=${pageSize}&offset=${offset}`, { organizationId, signal }),
  });
}

export function useRefreshApprovals() {
  const client = useQueryClient();
  const { organizationId } = useOrganization();
  return async () => {
    await Promise.all(["purchase-orders", "transfers", "approvals", "approval-policies", "audit"].map((resource) => client.invalidateQueries({ queryKey: [resource, organizationId] })));
  };
}

export function CollectionState<T>({ query, empty, children }: { query: UseQueryResult<Collection<T>, Error>; empty: string; children: (items: T[]) => ReactNode }) {
  if (query.isPending) return <p className="state" role="status">Loading operational data…</p>;
  if (query.isError) return <div className="state error" role="alert"><div><strong>{query.error instanceof ApiError && query.error.status === 403 ? "Permission required" : "Unable to load records"}</strong><p>{query.error.message}</p></div><button type="button" onClick={() => void query.refetch()}>Retry</button></div>;
  if (!query.data.items.length) return <p className="state empty">{empty}</p>;
  return <>{children(query.data.items)}</>;
}

export function Pagination({ offset, next, onChange, busy, label }: { offset: number; next: number | null; onChange: (value: number) => void; busy: boolean; label: string }) {
  return <nav className="approval-pagination" aria-label={label}>
    <button type="button" disabled={busy || offset === 0} onClick={() => onChange(Math.max(0, offset - pageSize))}>Previous page</button>
    <span>Page {Math.floor(offset / pageSize) + 1}</span>
    <button type="button" disabled={busy || next === null} onClick={() => next !== null && onChange(next)}>Next page</button>
  </nav>;
}

export function MutationError({ error }: { error: Error | null }) {
  return error ? <p className="form-error" role="alert">{error.message}</p> : null;
}

export function dateTime(value: string | null) {
  if (!value) return "Not set";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
}

export function OrderFacts({ order }: { order: PurchaseOrder }) {
  return <dl className="approval-facts">
    <div><dt>Receiving location</dt><dd>{order.location_name}</dd></div>
    <div><dt>Server total</dt><dd>{order.total_minor.toLocaleString()} {order.currency} minor units</dd></div>
    <div><dt>Document</dt><dd>Version {order.version} · {order.status.replaceAll("_", " ")}</dd></div>
    <div><dt>Expected date</dt><dd>{order.expected_date?.slice(0, 10) ?? "Not set"}</dd></div>
  </dl>;
}
