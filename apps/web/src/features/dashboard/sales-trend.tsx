import { formatDate, formatNumber } from "../../i18n/core";
import { useI18n } from "../../i18n/provider";
import { Text } from "../../i18n/text";
import { Component, lazy, Suspense, type ReactNode } from "react";
import { LoaderCircle } from "lucide-react";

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
  if (!series.length) return null;
  return <section className="panel chart-panel" aria-label={tr("Sales history")}>
    <h2><Text value="Sales trend" /></h2>
    <ChartBoundary><Suspense fallback={<p className="loading-status" role="status"><LoaderCircle className="loading-icon" aria-hidden="true" size={18} /><Text value="Loading sales chart…" /></p>}><Chart series={series} /></Suspense></ChartBoundary>
    <details>
      <summary><Text value="View sales observations" /></summary>
      <div className="table-wrap"><table aria-label={tr("Sales trend observations")}><thead><tr><th scope="col"><Text value="Sale date" /></th><th scope="col"><Text value="Quantity (thousandths)" /></th></tr></thead><tbody>{series.map((observation, index) => <tr key={index}><td>{observation.date ? formatDate(String(observation.date), locale) : "—"}</td><td>{typeof observation.quantity_milli === "number" ? formatNumber(observation.quantity_milli, locale) : String(observation.quantity_milli ?? "—")}</td></tr>)}</tbody></table></div>
    </details>
  </section>;
}
