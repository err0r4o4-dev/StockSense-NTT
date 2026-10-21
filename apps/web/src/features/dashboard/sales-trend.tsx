import { Component, lazy, Suspense, type ReactNode } from "react";

export type SalesObservation = Record<string, unknown>;
const Chart = lazy(() => import("./sales-trend-chart"));

class ChartBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    return this.state.failed ? <p role="alert">Sales chart could not load. The server observations remain available in the table below. Reload the page to retry the chart.</p> : this.props.children;
  }
}

export function SalesTrend({ series }: { series: SalesObservation[] }) {
  if (!series.length) return null;
  return <section className="panel chart-panel" aria-label="Sales history">
    <h2>Sales trend</h2>
    <ChartBoundary><Suspense fallback={<p role="status">Loading sales chart…</p>}><Chart series={series} /></Suspense></ChartBoundary>
    <details>
      <summary>View sales observations</summary>
      <div className="table-wrap"><table aria-label="Sales trend observations"><thead><tr><th scope="col">Sale date</th><th scope="col">Quantity (thousandths)</th></tr></thead><tbody>{series.map((observation, index) => <tr key={index}><td>{String(observation.date ?? "—")}</td><td>{String(observation.quantity_milli ?? "—")}</td></tr>)}</tbody></table></div>
    </details>
  </section>;
}
