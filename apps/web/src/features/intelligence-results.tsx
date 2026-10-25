import { useI18n } from "../i18n/provider";
import { formatDate, formatMoney, formatNumber, formatQuantity } from "../i18n/core";
import { RecordTable } from "../ui/record-table";
import { CopyValue, DetailFields, RecordDetails } from "../ui/table-content";

type Item = Record<string, unknown> & { id?: string };
const record = (value: unknown): Item => value !== null && typeof value === "object" && !Array.isArray(value) ? value as Item : {};
const rows = (value: unknown): Item[] => Array.isArray(value) ? value.map(record) : [];
const strings = (value: unknown): string[] => Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];

export function ForecastRows({ items }: { items: Item[] }) {
  const { t, locale } = useI18n();
  return <>{items.map((item, index) => {
    const result = record(item.result);
    const points = rows(result.points).filter((point) => typeof point.date === "string" && Number.isSafeInteger(point.quantity_milli));
    return <article key={item.id ?? index} className="forecast-result">
      <h3>{String(item.product_name ?? t("Product details unavailable"))}</h3>
      <p>{String(item.branch_name ?? t("Branch context unavailable"))}</p>
      <DetailFields fields={[["Model", String(result.model ?? "—")], ["Version", String(result.model_version ?? "—")], ["Generated at", typeof result.generated_at === "string" ? formatDate(result.generated_at, locale) : "—"], ["Training rows", typeof result.training_rows === "number" ? formatNumber(result.training_rows, locale) : "—"]]} />
      {points.length ? <RecordTable label="Daily demand forecast" items={points.map((point) => ({ forecast_date: point.date, quantity_milli: point.quantity_milli }))} columns={[["forecast_date", "Date"], ["quantity_milli", "Forecast demand (product units)"]]} /> : <p>{t("No forecast points were returned.")}</p>}
      {strings(result.limitations).length > 0 && <><h4>{t("Limitations")}</h4><ul>{strings(result.limitations).map((limitation, i) => <li key={i}>{t(limitation)}</li>)}</ul></>}
      <RecordDetails title="Forecast details"><DetailFields fields={[["Forecast ID", <CopyValue value={String(item.id ?? "")} label="Forecast ID" />], ["Product ID", <CopyValue value={String(item.product_id ?? "")} label="Product ID" />], ["Branch ID", <CopyValue value={String(item.branch_id ?? "")} label="Branch ID" />]]} /><RecordTable items={[record(result.metrics)]} columns={Object.keys(record(result.metrics)).map((key) => [key, key])} label="Metrics" /></RecordDetails>
    </article>;
  })}</>;
}

export function RecommendationRows({ items, currency }: { items: Item[]; currency?: string }) {
  const { t, locale } = useI18n();
  return <RecordTable items={items.flatMap((item) => rows(item.plans).map((plan) => ({ id: `${item.product_id}-${plan.name}-${plan.rank}`, product: item.product_name ?? t("Selected product"), product_id: item.product_id, plan: plan.name, rank: plan.rank, source: plan.source_name ?? plan.supplier_name, transfer_milli: plan.transfer_milli, purchase_milli: plan.purchase_milli, cost: currency && /^[A-Z]{3}$/.test(currency) && Number.isSafeInteger(plan.cost_minor) ? formatMoney(Number(plan.cost_minor), currency, locale) : t("Currency unavailable"), cost_minor: plan.cost_minor, currency, lead_time_days: plan.lead_time_days, timing_feasible: plan.timing_feasible, projection: plan.projection, source_projection: plan.source_projection, reason: plan.reason })))} columns={[["product", "Product"], ["plan", "Plan"], ["rank", "Rank"], ["source", "Supply source"], ["transfer_milli", "Transfer"], ["purchase_milli", "Purchase"], ["cost", "Cost"], ["lead_time_days", "Lead time"], ["timing_feasible", "Feasible"], ["projection", "Target projection"], ["source_projection", "Source projection"], ["reason", "Reason"]]} detailColumns={[["product_id", "Product ID"], ["cost_minor", "Cost (minor units)"], ["currency", "Currency"], ["projection", "Target projection"], ["source_projection", "Source projection"], ["reason", "Reason"]]} />;
}

const factLabels: Record<string, string> = { forecast_total_milli: "Total forecast demand", on_hand_milli: "On hand", reserved_milli: "Reserved", safety_stock_milli: "Safety stock", shortage_milli: "Shortage" };
export function ForecastExplanation({ data }: { data: Item }) {
  const { t, locale } = useI18n();
  const explanation = record(data.explanation);
  const facts = record(data.facts);
  const selected = [...new Set(strings(explanation.fact_ids))].filter((key) => Object.hasOwn(factLabels, key) && Number.isSafeInteger(facts[key]));
  return <section className="panel"><h2>{t("AI explanation")}</h2><p>{t("This explanation selects already-computed facts; it does not set quantities or approve actions.")}</p>
    {selected.length ? <DetailFields fields={selected.map((key) => [factLabels[key], formatQuantity(Number(facts[key]), locale)])} /> : <p>{t("No supported explanation facts were returned.")}</p>}
    {strings(explanation.caveat_codes).length > 0 && <><h3>{t("Limitations")}</h3><ul>{strings(explanation.caveat_codes).map((code) => <li key={code}>{t(code.replaceAll("_", " "))}</li>)}</ul></>}
    <RecordDetails title="Explanation provenance"><DetailFields fields={[["Forecast ID", <CopyValue value={String(data.forecast_id ?? "")} label="Forecast ID" />], ...Object.entries(explanation).filter(([, value]) => typeof value === "string" || typeof value === "number").map(([key, value]): [string, string] => [key.replaceAll("_", " "), String(value)])]} /></RecordDetails>
  </section>;
}
