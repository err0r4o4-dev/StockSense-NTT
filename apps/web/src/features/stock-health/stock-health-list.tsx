import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useI18n } from "../../i18n/provider";
import { formatDate, formatNumber, formatQuantity } from "../../i18n/core";
import { StatusBadge } from "../../ui/status-badge";
import { PaginationBar } from "../../ui/operational-primitives";
import { DetailFields, RecordDetails } from "../../ui/table-content";
import { readStockHealth, riskLabel, type StockHealth } from "./contract";
import "./stock-health.css";

export function StockHealthList({ organizationId, filter, onSelect }: { organizationId: string; filter: { branch_id: string; product_id: string }; onSelect: (item: StockHealth) => void }) {
  const { t, locale } = useI18n();
  const [offset, setOffset] = useState(0);
  const query = useQuery({ queryKey: ["stock-health", organizationId, filter.branch_id, filter.product_id, offset], enabled: Boolean(organizationId), retry: false,
    queryFn: ({ signal }) => readStockHealth(organizationId, filter, offset, signal) });
  if (!organizationId) return <p>{t("Select an organization to inspect stock risks.")}</p>;
  if (query.isPending || query.isFetching) return <p role="status">{t("Loading stock health…")}</p>;
  if (query.isError || !query.data) return <div role="alert"><p>{t("Unable to load stock health. Retry to verify current access.")}</p><button type="button" className="secondary-button" onClick={() => void query.refetch()}>{t("Retry stock health")}</button></div>;
  const { items, summary, next_offset } = query.data;
  return <>
    <p className="stock-health-scope">{t("Assessed per product and branch across all storage locations.")} {t("Unassessed stock is not counted as healthy.")}</p>
    <ul className="stock-health-summary">{(["critical", "warning", "healthy", "unknown"] as const).map((severity) => <li key={severity}><StatusBadge value={severity} /><strong>{formatNumber(summary[`${severity}_stock_count`], locale)}</strong></li>)}</ul>
    {!items.length ? <p>{t("No stock or forecast records match these filters.")}</p> : <div className="table-wrap" role="region" tabIndex={0} aria-label={t("Stock risks")}><table className="stock-health-table"><caption className="visually-hidden">{t("Stock risks")}</caption><thead><tr>{["Product", "Branch", "Severity", "On hand", "Reserved", "Safety stock", "First stockout", "Shortage", "Actions"].map((label) => <th scope="col" key={label}>{t(label)}</th>)}</tr></thead>
      <tbody>{items.map((item) => <tr key={`${item.branch_id}:${item.product_id}`} className="stock-risk-row" data-severity={item.severity} aria-label={t(riskLabel[item.severity])}>
        <td><strong className="table-primary">{item.product_name}</strong><span className="table-secondary">{item.sku}</span></td><td>{item.branch_name}</td><td><StatusBadge value={item.severity} /></td>
        <td className="numeric-cell">{formatQuantity(item.on_hand_milli, locale)}</td><td className="numeric-cell">{formatQuantity(item.reserved_milli, locale)}</td><td className="numeric-cell">{formatQuantity(item.safety_stock_milli, locale)}</td>
        <td>{item.stockout_date ? formatDate(item.stockout_date, locale) : t(item.projection ? "No projected stockout" : "Not assessed")}</td><td className="numeric-cell">{item.projection ? formatQuantity(item.projection.shortage_milli, locale) : "—"}</td>
        <td><div className="stock-risk-actions"><RecordDetails title="Stock risk details"><DetailFields fields={[["Product", item.product_name], ["Branch", item.branch_name], ["Available", formatQuantity(item.available_milli, locale)], ["Safety stock", formatQuantity(item.safety_stock_milli, locale)], ["Reason", t(item.reason)], ["Assessment basis", t(item.assessment_basis === "forecast" ? "Current seven-day forecast" : "Current stock threshold; forecast unavailable")], ["Evaluated at", formatDate(item.evaluated_at, locale)]]} /></RecordDetails><button type="button" className="secondary-button" onClick={() => onSelect(item)}>{t("View replenishment plans")}</button></div></td>
      </tr>)}</tbody></table></div>}
    <PaginationBar label={t("Stock risk pages")} previousLabel={t("Previous page")} nextLabel={t("Next page")} pageLabel={t("Page")} page={offset / 20 + 1} previousDisabled={offset === 0} nextDisabled={next_offset === null} onPrevious={() => setOffset(Math.max(0, offset - 20))} onNext={() => { if (next_offset !== null) setOffset(next_offset); }} />
  </>;
}
