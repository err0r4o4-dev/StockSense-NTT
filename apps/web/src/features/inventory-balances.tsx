import { StatusBadge } from "../ui/status-badge";
import { stockSeverity, riskLabel, stockRiskURL } from "./stock-health/contract";
import "./stock-health/stock-health.css";
import { LiveRefresh } from "./realtime/live-data";
import { useI18n } from "../i18n/provider";
import { Text } from "../i18n/text";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { ApiError, apiRequest } from "../lib/api";
import { formatDate, formatNumber, formatQuantity } from "../i18n/core";
import { RefreshCw, PackageSearch } from "lucide-react";
import { InventoryFilters, emptyInventoryFilter, type InventoryFilter } from "./inventory-filters";
import { PaginationBar, SectionHeader } from "../ui/operational-primitives";

const quantity = z.number().int().safe().min(0).max(1_000_000_000_000);
const balancesSchema = z.object({ items: z.array(z.object({
  organization_id: z.string().uuid(), location_id: z.string().uuid(), product_id: z.string().uuid(), branch_id: z.string().uuid(),
  on_hand_milli: quantity, reserved_milli: quantity, available_milli: quantity,
  updated_at: z.string().datetime({ offset: true }), sku: z.string().min(1), product_name: z.string().min(1), location_name: z.string().min(1),
  kind: z.enum(["shelf", "backroom", "warehouse"]),
  branch_stock_severity: stockSeverity.optional(), branch_stock_reason: z.string().optional(),
  unit: z.string().min(1).optional(), branch_name: z.string().min(1).optional(),
}).refine((item) => item.reserved_milli <= item.on_hand_milli && item.available_milli + item.reserved_milli === item.on_hand_milli)).max(21) });

export function InventoryBalances({ organizationId }: { organizationId: string }) {
  const { t: tr, locale } = useI18n();
  const client = useQueryClient();
  const [offset, setOffset] = useState(0);
  const [filter, setFilter] = useState<InventoryFilter>(emptyInventoryFilter);
  const params = new URLSearchParams();
  if (filter.search) params.set("search", filter.search);
  if (filter.branch_id) params.set("branch_id", filter.branch_id);
  if (filter.location_id) params.set("location_id", filter.location_id);
  if (filter.sort !== "sku") params.set("sort", filter.sort);
  const filters = params.toString();
  const queryKey = (page: number) => ["inventory", organizationId, page, filters];
  const query = useQuery({
    queryKey: queryKey(offset), enabled: Boolean(organizationId), retry: false,
    refetchOnWindowFocus: false, refetchOnReconnect: false,
    queryFn: async ({ signal }) => {
      const parsed = balancesSchema.safeParse(await apiRequest<unknown>(`/inventory?limit=21&offset=${offset}${filters ? `&${filters}` : ""}`, { organizationId, signal }));
      if (!parsed.success || parsed.data.items.some((item) => item.organization_id !== organizationId)
          || parsed.data.items.some((item) => (filter.branch_id && item.branch_id !== filter.branch_id) || (filter.location_id && item.location_id !== filter.location_id))
          || new Set(parsed.data.items.map((item) => `${item.product_id}:${item.location_id}`)).size !== parsed.data.items.length) throw new Error("Invalid balance snapshot.");
      return parsed.data.items;
    },
  });
  const refresh = () => {
    setOffset(0);
    void client.invalidateQueries({ queryKey: queryKey(0), exact: true, refetchType: "all" });
  };
  const items = query.data?.slice(0, 20) ?? [];
  const denied = query.error instanceof ApiError && query.error.status === 403;
  return <section className="panel inventory-workspace" aria-label={tr("Inventory balance snapshot")}>
    <SectionHeader title={<Text value="Stock by location" />} description={<Text value="Available stock excludes reserved goods and goods in transit." />} actions={organizationId && <LiveRefresh type="button" className="secondary-button" disabled={query.isFetching} onClick={refresh}><RefreshCw size={16} aria-hidden="true" /><Text value="Refresh latest balances" /></LiveRefresh>} />
    {!organizationId ? <p><Text value="Select an organization to inspect saved balances." /></p> : <>
      <InventoryFilters onApply={(value) => { setFilter(value); setOffset(0); }} />
      {query.isFetching || query.isPending ? <div className="table-loading" role="status"><span className="loading-line" /><span className="loading-line" /><span className="loading-line" /><p><Text value="Loading saved balances…" /></p></div>
        : query.isError ? <div className="form-error" role="alert"><p>{denied ? tr("Inventory balances are not permitted for your current membership.") : tr("Unable to load saved balances. Try again or contact your administrator.")}</p><button className="secondary-button" onClick={() => void query.refetch()}><Text value="Retry balances" /></button></div>
          : <>
            {!items.length ? <div className="state empty"><PackageSearch aria-hidden="true" size={28} /><strong>{tr(filters ? "No stock matches these filters." : "No stock records on this page.")}</strong><p><Text value="Receive goods or record a stock adjustment to add stock. You can also clear filters, refresh or return to the previous page." /></p></div> : <>
              <p className="table-range" aria-live="polite">{tr("Showing records {p0}–{p1}", { p0: formatNumber(offset + 1, locale), p1: formatNumber(offset + items.length, locale) })}</p>
              <div className="table-wrap inventory-table-wrap" role="region" tabIndex={0} aria-label={tr("Scroll saved inventory balances")}><table className="inventory-table" aria-label={tr("Saved inventory balances")}><thead><tr>{["Product / SKU", "Branch / location", "Branch stock risk", "On hand", "Reserved", "Available", "Unit", "Updated", "Details"].map((label, index) => <th scope="col" key={label} className={`${[3, 4, 5].includes(index) ? "numeric-cell " : ""}${[1, 3, 4, 6, 7].includes(index) ? "inventory-optional" : ""}`}>{tr(label)}</th>)}</tr></thead><tbody>{items.map((item) => <tr key={`${item.product_id}:${item.location_id}`} className="stock-risk-row" data-severity={item.branch_stock_severity ?? "unknown"} aria-label={tr(riskLabel[item.branch_stock_severity ?? "unknown"])}>
                <td><strong className="table-primary">{item.product_name}</strong><span className="table-secondary">{item.sku}</span><span className="mobile-stock-context">{item.location_name} · {item.unit ?? tr("Unit not provided")}</span></td>
                <td className="inventory-optional"><strong className="table-primary">{item.branch_name ?? tr("Branch name not provided")}</strong><span className="table-secondary">{item.location_name} · {tr(item.kind)}</span></td>
                <td><StatusBadge value={item.branch_stock_severity ?? "unknown"} /></td>
                <td className="numeric-cell inventory-optional">{formatQuantity(item.on_hand_milli, locale)}</td><td className="numeric-cell inventory-optional">{formatQuantity(item.reserved_milli, locale)}</td><td className="numeric-cell available-cell">{formatQuantity(item.available_milli, locale)}</td><td className="inventory-optional">{item.unit ?? "—"}</td><td className="inventory-optional"><time dateTime={item.updated_at}>{formatDate(item.updated_at, locale)}</time></td>
                <td><details className="record-details"><summary>{tr("View details")}</summary><dl>
                  <div><dt>{tr("On hand")}</dt><dd>{formatQuantity(item.on_hand_milli, locale)}</dd></div><div><dt>{tr("Reserved")}</dt><dd>{formatQuantity(item.reserved_milli, locale)}</dd></div><div><dt>{tr("Available")}</dt><dd>{formatQuantity(item.available_milli, locale)}</dd></div>
                  <div><dt>{tr("Branch / location")}</dt><dd>{item.branch_name ?? item.branch_id} / {item.location_name}</dd></div><div><dt>{tr("Unit")}</dt><dd>{item.unit ?? tr("Unit not provided")}</dd></div><div><dt>{tr("Updated")}</dt><dd>{formatDate(item.updated_at, locale)}</dd></div>
                  <div><dt>{tr("Branch stock risk")}</dt><dd>{tr(item.branch_stock_reason ?? "Stock risk not assessed")}</dd></div>
                  <div><dt>{tr("Product ID")}</dt><dd className="resource-id">{item.product_id}</dd></div><div><dt>{tr("Location ID")}</dt><dd className="resource-id">{item.location_id}</dd></div><div><dt>{tr("Branch ID")}</dt><dd className="resource-id">{item.branch_id}</dd></div>
                </dl><a href={stockRiskURL(item)}>{tr("View stock risk")}</a></details></td>
              </tr>)}</tbody></table></div>
            </>}
            <PaginationBar label={tr("Balance pages")} page={Math.floor(offset / 20) + 1} previousDisabled={offset === 0} nextDisabled={(query.data?.length ?? 0) <= 20 || offset >= 100_000} onPrevious={() => setOffset(Math.max(0, offset - 20))} onNext={() => setOffset(Math.min(100_000, offset + 20))} previousLabel={<Text value="Newer balances" />} nextLabel={<Text value="Older balances" />} />
            {offset >= 100_000 && <p><Text value="The server offset limit is reached. This view cannot browse further balances." /></p>}
          </>}
      <details className="data-notes"><summary><Text value="About these quantities" /></summary><p><Text value="Quantities are shown in product units, with up to three decimal places. Available stock is supplied by the system. Results may move between pages as stock changes; no total count or complete export is provided." /></p></details>
    </>}
  </section>;
}
