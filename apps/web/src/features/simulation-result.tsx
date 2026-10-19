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
  const result = record.result as EvaluatedResult | undefined;
  if (!result) return null;
  const projections = [["Baseline", result.baseline_projection], ["Proposed scenario", result.projection], ["Source after transfer", result.source_projection]] as const;
  return <section className="scenario-result" aria-label="Simulation result">
    <h3>Scenario comparison</h3>
    <p>No stock, reservation, or order was created. Quantities below are thousandths of the base unit.</p>
    <p>{result.constraints_validated ? "Configured constraints validated" : "Not all operational constraints are validated"}</p>
    <p>{!result.timing_policy_validated ? "Timing not validated" : result.timing_feasible ? "Timing meets configured lead times" : "Timing conflicts with configured lead times"}</p>
    <p>{result.cost_minor == null ? "Cost not evaluated" : `${result.cost_minor} minor units`}</p>
    <div className="table-wrap"><table><thead><tr><th scope="col">Scenario</th><th scope="col">Ending stock</th><th scope="col">First stockout day</th><th scope="col">Shortage</th></tr></thead>
      <tbody>{projections.filter(([, projection]) => projection).map(([label, projection]) => <tr key={label}><th scope="row">{label}</th><td>{projection?.ending_milli ?? "Not evaluated"}</td><td>{projection?.first_stockout_day === -1 ? "None in horizon" : projection?.first_stockout_day ?? "Not evaluated"}</td><td>{projection?.shortage_milli ?? "Not evaluated"}</td></tr>)}</tbody>
    </table></div>
    {result.limitations?.length ? <ul>{result.limitations.map((limitation) => <li key={limitation}>{limitation}</li>)}</ul> : null}
  </section>;
}
