import { formatNumber } from "../i18n/core";
import { useI18n } from "../i18n/provider";
import { Text } from "../i18n/text";
type Projection = { ending_milli?: number; first_stockout_day?: number; shortage_milli?: number };
type EvaluatedResult = {
  baseline_projection?: Projection;
  projection?: Projection;
  source_projection?: Projection | null;
  constraints_validated?: boolean;
  timing_policy_validated?: boolean;
  timing_feasible?: boolean | null;
  cost_minor?: number | null;
  limitations?: string[];
};

export function SimulationResult({ record }: { record: Record<string, unknown> }) {
  const { t: tr, locale } = useI18n();
  const result = record.result as EvaluatedResult | undefined;
  if (!result) return null;
  const projections = [["Baseline", result.baseline_projection], ["Proposed scenario", result.projection], ["Source after transfer", result.source_projection]] as const;
  return <section className="scenario-result" aria-label={tr("Simulation result")}>
    <h3><Text value="Scenario comparison" /></h3>
    <p><Text value="No stock, reservation, or order was created. Quantities below are thousandths of the base unit." /></p>
    <p>{result.constraints_validated ? tr("Configured constraints validated") : tr("Not all operational constraints are validated")}</p>
    <p>{!result.timing_policy_validated ? tr("Timing not validated") : result.timing_feasible ? tr("Timing meets configured lead times") : tr("Timing conflicts with configured lead times")}</p>
    <p>{result.cost_minor == null ? tr("Cost not evaluated") : tr("{p0} minor units", { p0: result.cost_minor })}</p>
    <div className="table-wrap"><table><thead><tr><th scope="col"><Text value="Scenario" /></th><th scope="col"><Text value="Ending stock" /></th><th scope="col"><Text value="First stockout day" /></th><th scope="col"><Text value="Shortage" /></th></tr></thead>
      <tbody>{projections.filter(([, projection]) => projection).map(([label, projection]) => <tr key={label}><th scope="row">{tr(label)}</th><td>{projection?.ending_milli == null ? tr("Not evaluated") : formatNumber(projection.ending_milli, locale)}</td><td>{projection?.first_stockout_day === -1 ? tr("None in horizon") : projection?.first_stockout_day ?? tr("Not evaluated")}</td><td>{projection?.shortage_milli == null ? tr("Not evaluated") : formatNumber(projection.shortage_milli, locale)}</td></tr>)}</tbody>
    </table></div>
    {result.limitations?.length ? <ul>{result.limitations.map((limitation) => <li key={limitation}>{tr(limitation)}</li>)}</ul> : null}
  </section>;
}
