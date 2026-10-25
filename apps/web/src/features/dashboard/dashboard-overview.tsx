import { useId, type ReactNode } from "react";
import { ArrowRight, BarChart3, Box, CalendarDays, ChartNoAxesCombined, CircleHelp, Coins, Download, MapPin, Package, ShoppingCart, Store, Tags, TriangleAlert, type LucideIcon } from "lucide-react";
import { formatDate, formatNumber, formatQuantity } from "../../i18n/core";
import { useI18n } from "../../i18n/provider";
import { PageAction } from "../../ui/page-actions";
import { StatusBadge } from "../../ui/status-badge";
import { SalesTrend, type SalesObservation } from "./sales-trend";
import { createDashboardReport } from "./dashboard-report";
import "./dashboard.css";

type Snapshot = Record<string, unknown>;
const hasNumber = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value);

function Metric({ label, value, Icon, tone = "mint", note, quantity = false }: { label: string; value?: unknown; Icon: LucideIcon; tone?: string; note?: string; quantity?: boolean }) {
  const { t, locale } = useI18n();
  return <article className={`dashboard-metric ${hasNumber(value) ? "metric" : ""}`} aria-label={t(label)}>
    <span className={`dashboard-metric-icon ${tone}`}><Icon size={24} strokeWidth={1.7} aria-hidden="true" /></span>
    <div className="dashboard-metric-copy"><span className="dashboard-metric-label">{t(label)}</span><strong>{hasNumber(value) ? quantity ? formatQuantity(value, locale) : formatNumber(value, locale) : "—"}</strong>
      <small>{t(hasNumber(value) ? (note ?? "Current organization") : "Data not available yet")}</small>
    </div>
  </article>;
}

function PanelHeading({ title, Icon, href, children }: { title: string; Icon: LucideIcon; href?: string; children?: ReactNode }) {
  const { t } = useI18n();
  return <div className="dashboard-panel-heading"><h2><Icon size={21} strokeWidth={1.8} aria-hidden="true" />{t(title)}</h2>{href && <a className="dashboard-view-all" href={href} aria-label={`${t("View all")}: ${t(title)}`}>{t("View all")}<ArrowRight size={16} aria-hidden="true" /></a>}{children}</div>;
}

function EmptySalesTrend() {
  const { t } = useI18n();
  return <section className="panel dashboard-sales-empty" aria-labelledby="empty-sales-heading">
    <div className="dashboard-panel-heading"><h2 id="empty-sales-heading"><BarChart3 size={22} strokeWidth={1.8} aria-hidden="true" />{t("Sales trend")}</h2><div className="dashboard-periods" role="group" aria-label={t("Chart interval")}>
      {["Daily", "Weekly", "Monthly"].map((period) => <button type="button" key={period} disabled title={t("Sales history is not available yet.")}>{t(period)}</button>)}
    </div></div>
    <div className="dashboard-chart-caption"><strong>—</strong><span>{t("Sales history is not available yet.")}</span></div>
    <div className="dashboard-chart-empty"><BarChart3 size={32} strokeWidth={1.2} aria-hidden="true" /><strong>{t("No sales history yet")}</strong><p>{t("Sales observations will appear here when available.")}</p><a href="/sales/history">{t("View sales imports")}<ArrowRight size={16} aria-hidden="true" /></a></div>
  </section>;
}

type SalesBreakdown = { name: string | null; quantity_milli: number; share_bps: number; sku?: string };
function salesBreakdown(value: unknown): SalesBreakdown[] {
  if (!Array.isArray(value)) return [];
  return value.filter((row): row is SalesBreakdown => !!row && typeof row === "object" && (typeof row.name === "string" || row.name === null) && hasNumber(row.quantity_milli) && row.quantity_milli >= 0 && hasNumber(row.share_bps) && row.share_bps >= 0 && row.share_bps <= 10000 && (row.sku === undefined || typeof row.sku === "string"));
}
function share(value: number, locale: string) {
  return new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 2 }).format(value / 10000);
}

function CategoryPanel({ rows }: { rows: SalesBreakdown[] }) {
  const { t, locale } = useI18n();
  return <section className="panel dashboard-category">
    <PanelHeading title="Sales by category" Icon={Tags}><span className="dashboard-panel-unit">{t("Product units sold")}</span></PanelHeading>
    {rows.length ? <ul className="dashboard-category-breakdown">{rows.map((row, index) => <li key={index}>
      <div><strong>{row.name ?? t("Uncategorized")}</strong><span>{share(row.share_bps, locale)}</span></div>
      <meter min={0} max={10000} value={row.share_bps} aria-label={row.name ?? t("Uncategorized")} />
      <small>{formatQuantity(row.quantity_milli, locale)} {t("Product units sold")}</small>
    </li>)}</ul> : <div className="dashboard-category-content"><div className="dashboard-empty-ring"><div><strong>—</strong><span>{t("Total sales")}</span></div></div>
      <div className="dashboard-category-note"><span className="dashboard-note-icon"><Tags size={23} strokeWidth={1.5} aria-hidden="true" /></span><strong>{t("No category breakdown yet")}</strong><p>{t("Category sales shares will appear when a breakdown is available.")}</p></div>
    </div>}
  </section>;
}

function SalesTable({ branch = false, rows }: { branch?: boolean; rows: SalesBreakdown[] }) {
  const { t, locale } = useI18n();
  const headingId = useId();
  const title = branch ? "Sales by branch" : "Best-selling products";
  return <section className="panel dashboard-ranking" aria-label={t(title)}>
    <PanelHeading title={title} Icon={branch ? MapPin : ChartNoAxesCombined} href={branch ? "/locations/branches" : "/catalog/products"} />
    <div className="dashboard-table-wrap"><table aria-labelledby={headingId}><caption id={headingId} className="visually-hidden">{t(title)}</caption><thead><tr><th scope="col">#</th><th scope="col">{t(branch ? "Branch" : "Product")}</th><th scope="col">{t("Quantity sold")}</th><th scope="col">{t("Share")}</th></tr></thead><tbody>{rows.length ? rows.map((row, index) => <tr key={index}><td>{formatNumber(index + 1, locale)}</td><td><strong>{row.name ?? t("Uncategorized")}</strong>{row.sku && <small className="dashboard-ranking-sku">{row.sku}</small>}</td><td>{formatQuantity(row.quantity_milli, locale)}</td><td>{share(row.share_bps, locale)}</td></tr>) : <tr><td colSpan={4}>
      <div className="dashboard-ranking-empty"><span className="dashboard-note-icon">{branch ? <Store size={24} strokeWidth={1.5} aria-hidden="true" /> : <Package size={24} strokeWidth={1.5} aria-hidden="true" />}</span><p>{t(branch ? "Sales by branch are not available yet." : "Product sales rankings are not available yet.")}</p></div>
    </td></tr>}</tbody></table></div>
  </section>;
}

function InventoryPanel({ data }: { data: Snapshot }) {
  const { t, locale } = useI18n();
  const health = [
    ["critical", data.critical_stock_count],
    ["warning", data.warning_stock_count],
    ["healthy", data.healthy_stock_count],
    ["unknown", data.unknown_stock_count],
  ] as const;
  const healthCounts = health.map(([, value]) => hasNumber(value) ? value : null);
  const hasHealth = healthCounts.some((value) => value !== null);
  const totalHealth = healthCounts.reduce<number>((total, value) => total + (value ?? 0), 0);
  return <section className="panel dashboard-inventory">
    <PanelHeading title="Inventory status" Icon={Box} href="/intelligence/risks" />
    <div className="dashboard-inventory-content"><div className="dashboard-stock-total"><span className="dashboard-stock-icon"><Box size={30} strokeWidth={1.5} aria-hidden="true" /></span><strong>{hasNumber(data.product_count) ? formatNumber(data.product_count, locale) : "—"}</strong><span>{t("Product items")}</span></div>
      <dl className="dashboard-stock-facts">{["total_on_hand_milli", "open_purchase_orders", "movement_count"].map((key) => <div key={key}><dt>{t(key === "total_on_hand_milli" ? "On hand (product units)" : key.replaceAll("_", " "))}</dt><dd>{hasNumber(data[key]) ? key === "total_on_hand_milli" ? formatQuantity(data[key], locale) : formatNumber(data[key], locale) : "—"}</dd></div>)}</dl>
    </div>
    {hasHealth ? <div className="dashboard-stock-health" aria-label={t("Stock health breakdown")}>
      <div className="dashboard-stock-health-bar" role="img" aria-label={t("Stock health evaluated across {p0} product-branch pairs", { p0: formatNumber(totalHealth, locale) })}>
        {health.map(([severity, value]) => hasNumber(value) && value > 0 && <span key={severity} className={`stock-health-segment ${severity}`} style={{ flexBasis: `${totalHealth ? (value / totalHealth) * 100 : 0}%` }} aria-hidden="true" />)}
      </div>
      <ul className="dashboard-stock-health-list">
        {health.map(([severity, value]) => <li key={severity}><StatusBadge value={severity} /><strong>{hasNumber(value) ? formatNumber(value, locale) : "—"}</strong></li>)}
      </ul>
    </div> : <p className="dashboard-stock-note"><CircleHelp size={14} aria-hidden="true" />{t("Stock health breakdown is not available yet.")}</p>}
  </section>;
}

export function DashboardOverview({ data }: { data: Snapshot }) {
  const { t, locale } = useI18n();
  const series = Array.isArray(data.sales_series) ? data.sales_series as SalesObservation[] : [];
  function exportReport() {
    const url = URL.createObjectURL(new Blob([createDashboardReport(data, t)], { type: "text/csv;charset=utf-8" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "stocksense-dashboard.csv";
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return <>
    <PageAction><div className="dashboard-scope" title={t("Dashboard totals cover all available dates and authorized branches.")}><span><CalendarDays size={18} aria-hidden="true" />{t("All time")}</span><span><MapPin size={17} aria-hidden="true" />{t("Accessible branches")}</span></div><button className="button dashboard-export" type="button" onClick={exportReport}><Download size={19} aria-hidden="true" />{t("Export report")}</button></PageAction>
    <div className="dashboard-metrics">
      <Metric label="Total sales" value={series.length ? data.sales_total_milli : undefined} quantity Icon={ShoppingCart} note="Product units sold" />
      <Metric label="product count" value={data.product_count} Icon={Box} tone="blue" note="Product items" />
      <Metric label="branch count" value={data.branch_count} Icon={Store} note="Accessible branches" />
      <Metric label="Gross profit (estimated)" Icon={Coins} />
      <Metric label="Low-stock product-branch pairs" value={data.low_stock_count} Icon={TriangleAlert} tone="amber" note="Critical and warning risks" />
    </div>
    <div className="dashboard-charts">{series.length ? <SalesTrend series={series} /> : <EmptySalesTrend />}<CategoryPanel rows={salesBreakdown(data.sales_by_category)} /></div>
    <div className="dashboard-details"><SalesTable rows={salesBreakdown(data.best_selling_products)} /><SalesTable branch rows={salesBreakdown(data.sales_by_branch)} /><InventoryPanel data={data} /></div>
    <p className="dashboard-data-note">{t("Unavailable metrics are shown as a dash.")}{typeof data.evaluated_at === "string" && <> <span>{t("Updated")}: {formatDate(data.evaluated_at, locale)}</span></>}</p>
  </>;
}
