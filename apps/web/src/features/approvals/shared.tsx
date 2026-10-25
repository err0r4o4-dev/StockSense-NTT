import { ErrorText } from "../../i18n/error-text";
import { formatDate, formatMoney, type Locale } from "../../i18n/core";
import { StatusBadge } from "../../ui/status-badge";
import { useI18n } from "../../i18n/provider";
import { Text } from "../../i18n/text";
import type { ReactNode } from "react";
import { useQuery, useQueryClient, type UseQueryResult } from "@tanstack/react-query";
import { ApiError, apiRequest } from "../../lib/api";
import { useOrganization } from "../../app";
import { AsyncState, PaginationBar } from "../../ui/operational-primitives";
import { CopyValue, DetailFields, RecordDetails } from "../../ui/table-content";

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
  const { t: tr } = useI18n();
  if (query.isPending) return <AsyncState status="loading" loading={<Text value="Loading operational data…" />} />;
  if (query.isError) return <AsyncState status="error" error={<><strong>{query.error instanceof ApiError && query.error.status === 403 ? tr("Permission required") : tr("Unable to load records")}</strong><p><ErrorText error={query.error} /></p></>} retryLabel={<Text value="Retry" />} onRetry={() => void query.refetch()} />;
  if (!query.data.items.length) return <AsyncState status="empty" empty={tr(empty)} />;
  return <>{children(query.data.items)}</>;
}

export function Pagination({ offset, next, onChange, busy, label }: { offset: number; next: number | null; onChange: (value: number) => void; busy: boolean; label: string }) {
  return <PaginationBar label={label} page={Math.floor(offset / pageSize) + 1} previousDisabled={busy || offset === 0} nextDisabled={busy || next === null} onPrevious={() => onChange(Math.max(0, offset - pageSize))} onNext={() => { if (next !== null) onChange(next); }} previousLabel={<Text value="Previous page" />} nextLabel={<Text value="Next page" />} pageLabel={<Text value="Page" />} />;
}

export function MutationError({ error }: { error: Error | null }) {
  return error ? <p className="form-error" role="alert">{<ErrorText error={error} />}</p> : null;
}

export function dateTime(value: string | null, locale: Locale) {
  if (!value) return "";
  return formatDate(value, locale);
}

export function OrderFacts({ order }: { order: PurchaseOrder }) {
  const { t: tr, locale } = useI18n();
  return <dl className="approval-facts">
    <div><dt><Text value="Receiving location" /></dt><dd>{order.location_name}</dd></div>
    <div><dt><Text value="Order total" /></dt><dd>{formatMoney(order.total_minor, order.currency, locale)}</dd></div>
    <div><dt><Text value="Document" /></dt><dd><Text value="Version" />{" "}{order.version} · <StatusBadge value={order.status} /></dd></div>
    <div><dt><Text value="Expected date" /></dt><dd>{order.expected_date ? formatDate(order.expected_date.slice(0, 10), locale) : tr("Not set")}</dd></div>
    <div><dt>{tr("Technical details")}</dt><dd><RecordDetails title={tr("Order technical details")}><DetailFields fields={[["Order ID", <CopyValue value={order.id} label="Order ID" />], ["Supplier ID", <CopyValue value={order.supplier_id} label="Supplier ID" />], ["Receiving location ID", <CopyValue value={order.location_id} label="Location ID" />]]} /></RecordDetails></dd></div>
  </dl>;
}
