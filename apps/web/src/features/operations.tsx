import { ErrorText } from "../i18n/error-text";
import { useI18n } from "../i18n/provider";
import { Text } from "../i18n/text";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { apiRequest, list } from "../lib/api";
import { nonnegativeIntegerText } from "../lib/integer-text";
import { DataState, Field, Page, RecordTable, fieldClass, useOrganization } from "../app";
import { ReferenceSelect } from "./reference-selects";
import { SimulationResult } from "./simulation-result";
import { InventoryCounts } from "./inventory-counts";
import { InventoryLedger } from "./inventory-ledger";
import { InventoryBalances } from "./inventory-balances";
import { InventoryAdjustment } from "./inventory-adjustment";
import { LocationDirectories } from "./locations/location-directory";
import { LocationCreation } from "./locations/location-creation";
import { TaskCreationPage } from "../task-creation-page";

type Item = Record<string, unknown> & { id?: string };
const uuid = z.string().uuid("Enter a UUID from a saved resource.");

function ApiForm({ title, endpoint, schema, fields }: { title: string; endpoint: string; schema: z.ZodObject<z.ZodRawShape>; fields: Array<{ name: string; label: string; type?: string; inputMode?: "numeric"; placeholder?: string; resource?: "branches" | "locations" | "products" | "suppliers" }> }) {
  const { t: tr } = useI18n();
  const { organizationId } = useOrganization(); const client = useQueryClient();
  const form = useForm({ resolver: zodResolver(schema) });
  const mutation = useMutation({ mutationFn: (body: Record<string, unknown>) => apiRequest<Item>(endpoint, { method: "POST", body, organizationId }), onSuccess: () => { form.reset(); client.invalidateQueries(); } });
  return <form data-navigation-dirty={form.formState.isDirty} className="panel form-panel" noValidate onSubmit={form.handleSubmit((values) => mutation.mutate(values))}><div className="panel-heading"><h2>{tr(title)}</h2></div>{endpoint === "/simulations" && <p className="field-help"><Text value="Plan simulations do not change stock." /></p>}{fields.map((field) => field.resource ? <ReferenceSelect key={field.name} resource={field.resource} label={field.label} name={field.name} register={form.register} error={form.formState.errors[field.name]?.message as string} /> : <Field key={field.name} label={field.label} error={form.formState.errors[field.name]?.message as string}><input className={fieldClass} type={field.type ?? "text"} inputMode={field.inputMode} placeholder={field.placeholder} {...form.register(field.name)} /></Field>)}{mutation.isError && <p className="form-error" role="alert">{<ErrorText error={(mutation.error as Error)} />}</p>}<button className="button" disabled={mutation.isPending}>{mutation.isPending ? tr("Sending…") : title}</button>{endpoint === "/simulations" && mutation.data && <SimulationResult record={mutation.data} />}</form>;
}

export function Locations({ view }: { view?: string } = {}) {
  const { t: tr } = useI18n();
  return <TaskCreationPage title={view === "branches" ? "Branches" : view === "storage" ? "Storage locations" : tr("Branches & locations")} description={tr("Manage your branches and the places where goods are stored.")} actionLabel={view === "branches" ? "Add branch" : "Add location"} creation={<LocationCreation noun={view === "branches" ? "branch" : view === "storage" ? "location" : undefined} />}>
    <LocationDirectories resource={view === "branches" ? "branches" : view === "storage" ? "locations" : undefined} />
  </TaskCreationPage>;
}


export function Inventory({ view }: { view?: string } = {}) {
  const { t: tr } = useI18n();
  const { organizationId } = useOrganization();
  const description = ({ balances: "Check stock on hand, reservations and availability by branch and location.", movements: "Review when stock changed, who recorded it and the reason for each movement.", adjustments: "Record stock increases or decreases with a reason. Check the product and location before saving.", counts: "Count physical stock, review differences and apply the confirmed count.", "count-history": "Review saved counts and their recorded outcomes." } as Record<string, string>)[view ?? ""] ?? "Track stock on hand, reservations and movements. Choose a task to view, count or adjust stock.";
  return <Page title={view ? ({ balances: "Inventory balances", movements: "Stock movements", adjustments: "Adjust stock", counts: "Count stock", "count-history": "Count history" }[view] ?? "Inventory") : tr("Inventory")} description={tr(description)}>{(!view || view === "adjustments") && <InventoryAdjustment />}{(!view || view === "counts" || view === "count-history") && <InventoryCounts view={view === "counts" ? "counts" : view === "count-history" ? "history" : "all"} />}{(!view || view === "balances") && <InventoryBalances key={`balances-${organizationId}`} organizationId={organizationId} />}{(!view || view === "movements") && <InventoryLedger key={`movements-${organizationId}`} organizationId={organizationId} />}</Page>;
}

export { SalesImport } from "./imports/sales-import";

function ForecastRows({ items }: { items: Item[] }) { return <RecordTable items={items.map((item) => { const result = item.result as Record<string, unknown> | undefined; return { id: item.id, branch_id: item.branch_id, product_id: item.product_id, model: result?.model, model_version: result?.model_version, metrics: result?.metrics }; })} columns={[["branch_id", "Branch"], ["product_id", "Product"], ["model", "Model"], ["model_version", "Version"], ["metrics", "Metrics"]]} />; }
function RiskRows({ items }: { items: Item[] }) { return <RecordTable items={items.map((item) => { const projection = item.projection as Record<string, unknown> | undefined; return { id: String(item.forecast_id ?? ""), product_name: item.product_name, severity: item.severity, available_milli: Number(item.on_hand_milli ?? 0) - Number(item.reserved_milli ?? 0), first_stockout_day: projection?.first_stockout_day, shortage_milli: projection?.shortage_milli, reason: item.reason }; })} columns={[["product_name", "Product"], ["severity", "Severity"], ["available_milli", "Available"], ["first_stockout_day", "First stockout"], ["shortage_milli", "Shortage"], ["reason", "Reason"]]} />; }
function RecommendationRows({ items }: { items: Item[] }) { return <RecordTable items={items.flatMap((item) => ((item.plans as Array<Record<string, unknown>> | undefined) ?? []).map((plan) => ({ id: `${item.product_id}-${plan.name}-${plan.rank}`, product_id: item.product_id, plan: plan.name, rank: plan.rank, source: plan.source_name ?? plan.supplier_name, transfer_milli: plan.transfer_milli, purchase_milli: plan.purchase_milli, cost_minor: plan.cost_minor, lead_time_days: plan.lead_time_days, timing_feasible: plan.timing_feasible, projection: plan.projection, source_projection: plan.source_projection, reason: plan.reason })))} columns={[["product_id", "Product"], ["plan", "Plan"], ["rank", "Rank"], ["source", "Supply source"], ["transfer_milli", "Transfer"], ["purchase_milli", "Purchase"], ["cost_minor", "Cost"], ["lead_time_days", "Lead time"], ["timing_feasible", "Feasible"], ["projection", "Target projection"], ["source_projection", "Source projection"], ["reason", "Reason"]]} />; }

export function Intelligence({ view }: { view?: string } = {}) {
  const { t: tr } = useI18n();
  const { organizationId } = useOrganization();
  const [filter, setFilter] = useState({ branch_id: "", product_id: "" });
  const filterForm = useForm<{ branch_id: string; product_id: string }>();
  const filters = filter.branch_id && filter.product_id ? `?branch_id=${encodeURIComponent(filter.branch_id)}&product_id=${encodeURIComponent(filter.product_id)}` : "";
  const forecasts = useQuery({ queryKey: ["forecasts", organizationId], enabled: Boolean(organizationId) && (!view || view === "forecasts"), queryFn: () => list<Item>("/forecasts", organizationId) });
  const risks = useQuery({ queryKey: ["risks", organizationId, filters], enabled: Boolean(organizationId) && Boolean(filters), queryFn: () => list<Item>(`/risks${filters}`, organizationId) });
  const recommendations = useQuery({ queryKey: ["recommendations", organizationId, filters], enabled: Boolean(organizationId) && Boolean(filters), queryFn: () => list<Item>(`/recommendations${filters}`, organizationId) });
  const explanation = useMutation({ mutationFn: () => apiRequest<Item>("/forecast-explanations", { method: "POST", body: filter, organizationId }) });
  const optionalReference = z.preprocess((value) => value === "" ? undefined : value, uuid.optional());
  const optionalQuantity = z.preprocess((value) => value === "" ? undefined : value, nonnegativeIntegerText(1_000_000_000_000).optional());
  const optionalArrival = z.preprocess((value) => value === "" ? undefined : value, nonnegativeIntegerText(89).optional());
  return <Page title={view ? ({forecasts: "Demand forecasts", risks: "Risks and recommendations", simulations: "Simulate a plan"}[view] ?? "Intelligence") : tr("Intelligence")} description={tr("Forecast demand, review stock risks and compare replenishment plans before taking action.")}>
    {(!view || view === "forecasts") && <ApiForm title={tr("Request forecast")} endpoint="/forecasts" schema={z.object({ branch_id: uuid, product_id: uuid })} fields={[
      { name: "branch_id", label: "Branch", resource: "branches" },
      { name: "product_id", label: "Product", resource: "products" },
    ]} />}
    {(!view || view === "simulations") && <ApiForm title={tr("Run simulation")} endpoint="/simulations" schema={z.object({
      branch_id: uuid, product_id: uuid,
      transfer_milli: nonnegativeIntegerText(1_000_000_000_000), purchase_milli: nonnegativeIntegerText(1_000_000_000_000),
      arrival_day: nonnegativeIntegerText(89), transfer_arrival_day: optionalArrival, purchase_arrival_day: optionalArrival,
      safety_stock_milli: optionalQuantity,
      supplier_id: optionalReference, source_location_id: optionalReference,
    })} fields={[
      { name: "branch_id", label: "Branch", resource: "branches" },
      { name: "product_id", label: "Product", resource: "products" },
      { name: "supplier_id", label: "Supplier context (optional)", resource: "suppliers" },
      { name: "source_location_id", label: "Source context (optional)", resource: "locations" },
      { name: "transfer_milli", label: "Hypothetical transfer (thousandths)", inputMode: "numeric" },
      { name: "purchase_milli", label: "Hypothetical purchase (thousandths)", inputMode: "numeric" },
      { name: "arrival_day", label: "Arrival day", inputMode: "numeric" },
      { name: "transfer_arrival_day", label: "Transfer arrival day (optional)", inputMode: "numeric" },
      { name: "purchase_arrival_day", label: "Purchase arrival day (optional)", inputMode: "numeric" },
      { name: "safety_stock_milli", label: "Scenario safety stock (optional, thousandths)", inputMode: "numeric" },
    ]} />}
    {(!view || view === "risks") && <form data-navigation-safe className="panel form-panel" onSubmit={filterForm.handleSubmit(setFilter)}>
      <h2><Text value="Risk and recommendation filter" /></h2>
      <ReferenceSelect resource="branches" label={tr("Branch")} name="branch_id" register={filterForm.register} />
      <ReferenceSelect resource="products" label={tr("Product")} name="product_id" register={filterForm.register} />
      <button className="button"><Text value="Load intelligence" /></button>
      <button className="button button-secondary" type="button" disabled={!filters || explanation.isPending} onClick={() => explanation.mutate()}>{explanation.isPending ? tr("Requesting explanation…") : tr("Explain current forecast")}</button>
    </form>}
    {(!view || view === "forecasts") && <section className="panel"><h2><Text value="Forecasts" /></h2><DataState query={forecasts} empty={tr("No forecast available")}>{(items) => <ForecastRows items={items} />}</DataState></section>}
    {(!view || view === "risks") && <section className="panel"><h2><Text value="Risks" /></h2>{filters ? <DataState query={risks} empty={tr("No risks detected")}>{(items) => <RiskRows items={items} />}</DataState> : <p><Text value="Select a branch and product to query current risks." /></p>}</section>}
    {(!view || view === "risks") && <section className="panel"><h2><Text value="Recommendations" /></h2>{filters ? <DataState query={recommendations} empty={tr("No recommendations available")}>{(items) => <RecommendationRows items={items} />}</DataState> : <p><Text value="Select a branch and product to compare evaluated alternatives." /></p>}</section>}
    {explanation.data && <section className="panel"><h2><Text value="AI explanation" /></h2><p><Text value="This explanation selects already-computed facts; it does not set quantities or approve actions." /></p><pre className="code-block">{JSON.stringify(explanation.data, null, 2)}</pre></section>}
    {explanation.isError && <p className="form-error" role="alert"><ErrorText error={explanation.error as Error} /></p>}
  </Page>;
}
