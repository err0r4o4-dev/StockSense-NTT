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

type Item = Record<string, unknown> & { id?: string };
const uuid = z.string().uuid("Enter a UUID from a saved resource.");

function ApiForm({ title, endpoint, schema, fields }: { title: string; endpoint: string; schema: z.ZodObject<z.ZodRawShape>; fields: Array<{ name: string; label: string; type?: string; inputMode?: "numeric"; placeholder?: string; resource?: "branches" | "locations" | "products" | "suppliers" }> }) {
  const { t: tr } = useI18n();
  const { organizationId } = useOrganization(); const client = useQueryClient();
  const form = useForm({ resolver: zodResolver(schema) });
  const mutation = useMutation({ mutationFn: (body: Record<string, unknown>) => apiRequest<Item>(endpoint, { method: "POST", body, organizationId }), onSuccess: () => { form.reset(); client.invalidateQueries(); } });
  return <form className="panel form-panel" noValidate onSubmit={form.handleSubmit((values) => mutation.mutate(values))}><div className="panel-heading"><h2>{tr(title)}</h2></div>{fields.map((field) => field.resource ? <ReferenceSelect key={field.name} resource={field.resource} label={field.label} name={field.name} register={form.register} error={form.formState.errors[field.name]?.message as string} /> : <Field key={field.name} label={field.label} error={form.formState.errors[field.name]?.message as string}><input className={fieldClass} type={field.type ?? "text"} inputMode={field.inputMode} placeholder={field.placeholder} {...form.register(field.name)} /></Field>)}{mutation.isError && <p className="form-error" role="alert">{<ErrorText error={(mutation.error as Error)} />}</p>}<button className="button" disabled={mutation.isPending}>{mutation.isPending ? tr("Sending…") : title}</button>{endpoint === "/simulations" && mutation.data && <SimulationResult record={mutation.data} />}</form>;
}

export function Locations() {
  const { t: tr } = useI18n(); const { organizationId } = useOrganization(); const branches = useQuery({ queryKey: ["branches", organizationId], enabled: Boolean(organizationId), queryFn: () => list<Item>("/branches", organizationId) }); const locations = useQuery({ queryKey: ["locations", organizationId], enabled: Boolean(organizationId), queryFn: () => list<Item>("/locations", organizationId) }); return <Page title={tr("Branches & locations")} description={tr("Model where inventory physically belongs.")}><div className="two-col"><ApiForm title={tr("Create branch")} endpoint="/branches" schema={z.object({ name: z.string().min(1), code: z.string().min(1) })} fields={[{ name: "name", label: "Branch name" }, { name: "code", label: "Branch code" }]} /><ApiForm title={tr("Create location")} endpoint="/locations" schema={z.object({ branch_id: uuid, name: z.string().min(1), kind: z.enum(["shelf", "backroom", "warehouse"]) })} fields={[{ name: "branch_id", label: "Branch", resource: "branches" }, { name: "name", label: "Location name" }, { name: "kind", label: "Kind (shelf, backroom, warehouse)" }]} /></div><section className="panel"><h2><Text value="Branches" /></h2><DataState query={branches} empty={tr("No branches")}>{(items) => <RecordTable items={items} columns={[["name", "Name"], ["code", "Code"]]} />}</DataState></section><section className="panel"><h2><Text value="Locations" /></h2><DataState query={locations} empty={tr("No locations")}>{(items) => <RecordTable items={items} columns={[["name", "Name"], ["kind", "Kind"], ["branch_id", "Branch"]]} />}</DataState></section></Page>; }


export function Inventory() {
  const { t: tr } = useI18n(); const { organizationId } = useOrganization(); return <Page title={tr("Inventory")} description={tr("Adjustments are signed deltas and the ledger remains server-authoritative.")}><InventoryAdjustment /><InventoryCounts /><InventoryBalances key={`balances-${organizationId}`} organizationId={organizationId} /><InventoryLedger key={`movements-${organizationId}`} organizationId={organizationId} /></Page>; }

export { SalesImport } from "./imports/sales-import";

function ForecastRows({ items }: { items: Item[] }) { return <RecordTable items={items.map((item) => { const result = item.result as Record<string, unknown> | undefined; return { id: item.id, branch_id: item.branch_id, product_id: item.product_id, model: result?.model, model_version: result?.model_version, metrics: result?.metrics }; })} columns={[["branch_id", "Branch"], ["product_id", "Product"], ["model", "Model"], ["model_version", "Version"], ["metrics", "Metrics"]]} />; }
function RiskRows({ items }: { items: Item[] }) { return <RecordTable items={items.map((item) => { const projection = item.projection as Record<string, unknown> | undefined; return { id: String(item.forecast_id ?? ""), product_name: item.product_name, severity: item.severity, available_milli: Number(item.on_hand_milli ?? 0) - Number(item.reserved_milli ?? 0), first_stockout_day: projection?.first_stockout_day, shortage_milli: projection?.shortage_milli, reason: item.reason }; })} columns={[["product_name", "Product"], ["severity", "Severity"], ["available_milli", "Available"], ["first_stockout_day", "First stockout"], ["shortage_milli", "Shortage"], ["reason", "Reason"]]} />; }
function RecommendationRows({ items }: { items: Item[] }) { return <RecordTable items={items.flatMap((item) => ((item.plans as Array<Record<string, unknown>> | undefined) ?? []).map((plan) => ({ id: `${item.product_id}-${plan.name}-${plan.rank}`, product_id: item.product_id, plan: plan.name, rank: plan.rank, source: plan.source_name ?? plan.supplier_name, transfer_milli: plan.transfer_milli, purchase_milli: plan.purchase_milli, cost_minor: plan.cost_minor, lead_time_days: plan.lead_time_days, timing_feasible: plan.timing_feasible, projection: plan.projection, source_projection: plan.source_projection, reason: plan.reason })))} columns={[["product_id", "Product"], ["plan", "Plan"], ["rank", "Rank"], ["source", "Supply source"], ["transfer_milli", "Transfer"], ["purchase_milli", "Purchase"], ["cost_minor", "Cost"], ["lead_time_days", "Lead time"], ["timing_feasible", "Feasible"], ["projection", "Target projection"], ["source_projection", "Source projection"], ["reason", "Reason"]]} />; }

export function Intelligence() {
  const { t: tr } = useI18n();
  const { organizationId } = useOrganization();
  const [filter, setFilter] = useState({ branch_id: "", product_id: "" });
  const filterForm = useForm<{ branch_id: string; product_id: string }>();
  const filters = filter.branch_id && filter.product_id ? `?branch_id=${encodeURIComponent(filter.branch_id)}&product_id=${encodeURIComponent(filter.product_id)}` : "";
  const forecasts = useQuery({ queryKey: ["forecasts", organizationId], enabled: Boolean(organizationId), queryFn: () => list<Item>("/forecasts", organizationId) });
  const risks = useQuery({ queryKey: ["risks", organizationId, filters], enabled: Boolean(organizationId) && Boolean(filters), queryFn: () => list<Item>(`/risks${filters}`, organizationId) });
  const recommendations = useQuery({ queryKey: ["recommendations", organizationId, filters], enabled: Boolean(organizationId) && Boolean(filters), queryFn: () => list<Item>(`/recommendations${filters}`, organizationId) });
  const optionalReference = z.preprocess((value) => value === "" ? undefined : value, uuid.optional());
  const optionalQuantity = z.preprocess((value) => value === "" ? undefined : value, nonnegativeIntegerText(1_000_000_000_000).optional());
  const optionalArrival = z.preprocess((value) => value === "" ? undefined : value, nonnegativeIntegerText(89).optional());
  return <Page title={tr("Intelligence")} description={tr("Forecasts, risks, and recommendations are served by the worker and API; the browser only presents their evaluated results.")}>
    <ApiForm title={tr("Request forecast")} endpoint="/forecasts" schema={z.object({ branch_id: uuid, product_id: uuid })} fields={[
      { name: "branch_id", label: "Branch", resource: "branches" },
      { name: "product_id", label: "Product", resource: "products" },
    ]} />
    <ApiForm title={tr("Run simulation")} endpoint="/simulations" schema={z.object({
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
    ]} />
    <form className="panel form-panel" onSubmit={filterForm.handleSubmit(setFilter)}>
      <h2><Text value="Risk and recommendation filter" /></h2>
      <ReferenceSelect resource="branches" label={tr("Branch")} name="branch_id" register={filterForm.register} />
      <ReferenceSelect resource="products" label={tr("Product")} name="product_id" register={filterForm.register} />
      <button className="button"><Text value="Load intelligence" /></button>
    </form>
    <section className="panel"><h2><Text value="Forecasts" /></h2><DataState query={forecasts} empty={tr("No forecast available")}>{(items) => <ForecastRows items={items} />}</DataState></section>
    <section className="panel"><h2><Text value="Risks" /></h2>{filters ? <DataState query={risks} empty={tr("No risks detected")}>{(items) => <RiskRows items={items} />}</DataState> : <p><Text value="Select a branch and product to query current risks." /></p>}</section>
    <section className="panel"><h2><Text value="Recommendations" /></h2>{filters ? <DataState query={recommendations} empty={tr("No recommendations available")}>{(items) => <RecommendationRows items={items} />}</DataState> : <p><Text value="Select a branch and product to compare evaluated alternatives." /></p>}</section>
  </Page>;
}
