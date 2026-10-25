import { formatDate, formatQuantity } from "../../i18n/core";
import { useI18n } from "../../i18n/provider";
import { Text } from "../../i18n/text";
import { Component, lazy, Suspense, useState, type ReactNode } from "react";
import { BarChart3, LoaderCircle } from "lucide-react";
import { groupSalesObservations, type SalesPeriod } from "./sales-periods";

export type SalesObservation = Record<string, unknown>;
const Chart = lazy(() => import("./sales-trend-chart"));

class ChartBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    return this.state.failed ? <p role="alert"><Text value="Sales chart could not load. The server observations remain available in the table below. Reload the page to retry the chart." /></p> : this.props.children;
  }
}

export function SalesTrend({ series }: { series: SalesObservation[] }) {
  const { t: tr, locale } = useI18n();
  const [period, setPeriod] = useState<SalesPeriod>("daily");
  if (!series.length) return null;
  const observations = groupSalesObservations(series, period);
  const latest = observations.at(-1);
  return <section className="panel chart-panel" aria-label={tr("Sales history")}>
    <div className="dashboard-panel-heading"><h2><BarChart3 size={22} strokeWidth={1.8} aria-hidden="true" /><Text value="Sales trend" /></h2><div className="dashboard-periods" role="group" aria-label={tr("Chart interval")}>
      {(["daily", "weekly", "monthly"] as const).map((value) => <button type="button" key={value} aria-pressed={period === value} onClick={() => setPeriod(value)}>{tr(value === "daily" ? "Daily" : value === "weekly" ? "Weekly" : "Monthly")}</button>)}
    </div></div>
    <div className="dashboard-chart-caption"><strong>{typeof latest?.quantity_milli === "number" ? formatQuantity(latest.quantity_milli, locale) : "—"}</strong><span>{tr("Latest observation (product units)")}</span></div>
    <div className="dashboard-chart-legend"><Text value="Quantity (product units)" /></div>
    <ChartBoundary><Suspense fallback={<p className="loading-status" role="status"><LoaderCircle className="loading-icon" aria-hidden="true" size={18} /><Text value="Loading sales chart…" /></p>}>{observations.length ? <Chart series={observations} /> : <p role="status"><Text value="No valid sales observations for this interval." /></p>}</Suspense></ChartBoundary>
    <details>
      <summary><Text value="View sales observations" /></summary>
      <div className="table-wrap"><table aria-label={tr("Sales trend observations")}><thead><tr><th scope="col"><Text value="Sale date" /></th><th scope="col"><Text value="Quantity (product units)" /></th></tr></thead><tbody>{series.map((observation, index) => <tr key={index}><td>{observation.date ? formatDate(String(observation.date), locale) : "—"}</td><td>{typeof observation.quantity_milli === "number" ? formatQuantity(observation.quantity_milli, locale) : String(observation.quantity_milli ?? "—")}</td></tr>)}</tbody></table></div>
    </details>
  </section>;
}
