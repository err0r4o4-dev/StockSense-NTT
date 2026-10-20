import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { apiRequest, list } from "../lib/api";
import { DataState, Field, Page, RecordTable, fieldClass, useOrganization } from "../app";
import { ReferenceSelect } from "./reference-selects";
import { SimulationResult } from "./simulation-result";
import { InventoryCounts } from "./inventory-counts";

type Item = Record<string, unknown> & { id?: string };
const uuid = z.string().uuid("Enter a UUID from a saved resource.");

function ApiForm({ title, endpoint, schema, fields }: { title: string; endpoint: string; schema: z.ZodObject<z.ZodRawShape>; fields: Array<{ name: string; label: string; type?: string; placeholder?: string; resource?: "branches" | "locations" | "products" | "suppliers" }> }) {
  const { organizationId } = useOrganization(); const client = useQueryClient();
  const form = useForm({ resolver: zodResolver(schema) });
  const mutation = useMutation({ mutationFn: (body: Record<string, unknown>) => apiRequest<Item>(endpoint, { method: "POST", body, organizationId }), onSuccess: () => { form.reset(); client.invalidateQueries(); } });
  return <form className="panel form-panel" onSubmit={form.handleSubmit((values) => mutation.mutate(values))}><div className="panel-heading"><h2>{title}</h2></div>{fields.map((field) => field.resource ? <ReferenceSelect key={field.name} resource={field.resource} label={field.label} name={field.name} register={form.register} error={form.formState.errors[field.name]?.message as string} /> : <Field key={field.name} label={field.label} error={form.formState.errors[field.name]?.message as string}><input className={fieldClass} type={field.type ?? "text"} placeholder={field.placeholder} {...form.register(field.name)} /></Field>)}{mutation.isError && <p className="form-error" role="alert">{(mutation.error as Error).message}</p>}<button className="button" disabled={mutation.isPending}>{mutation.isPending ? "Sending…" : title}</button>{endpoint === "/simulations" && mutation.data && <SimulationResult record={mutation.data} />}</form>;
}

export function Locations() { const { organizationId } = useOrganization(); const branches = useQuery({ queryKey: ["branches", organizationId], enabled: Boolean(organizationId), queryFn: () => list<Item>("/branches", organizationId) }); const locations = useQuery({ queryKey: ["locations", organizationId], enabled: Boolean(organizationId), queryFn: () => list<Item>("/locations", organizationId) }); return <Page title="Branches & locations" description="Model where inventory physically belongs."><div className="two-col"><ApiForm title="Create branch" endpoint="/branches" schema={z.object({ name: z.string().min(1), code: z.string().min(1) })} fields={[{ name: "name", label: "Branch name" }, { name: "code", label: "Branch code" }]} /><ApiForm title="Create location" endpoint="/locations" schema={z.object({ branch_id: uuid, name: z.string().min(1), kind: z.enum(["shelf", "backroom", "warehouse"]) })} fields={[{ name: "branch_id", label: "Branch", resource: "branches" }, { name: "name", label: "Location name" }, { name: "kind", label: "Kind (shelf, backroom, warehouse)" }]} /></div><section className="panel"><h2>Branches</h2><DataState query={branches} empty="No branches">{(items) => <RecordTable items={items} columns={[["name", "Name"], ["code", "Code"]]} />}</DataState></section><section className="panel"><h2>Locations</h2><DataState query={locations} empty="No locations">{(items) => <RecordTable items={items} columns={[["name", "Name"], ["kind", "Kind"], ["branch_id", "Branch"]]} />}</DataState></section></Page>; }


export function Inventory() { const { organizationId } = useOrganization(); const inventory = useQuery({ queryKey: ["inventory", organizationId], enabled: Boolean(organizationId), queryFn: () => list<Item>("/inventory", organizationId) }); const movements = useQuery({ queryKey: ["movements", organizationId], enabled: Boolean(organizationId), queryFn: () => list<Item>("/inventory/movements", organizationId) }); return <Page title="Inventory" description="Adjustments are signed deltas and the ledger remains server-authoritative."><ApiForm title="Record inventory adjustment" endpoint="/inventory/adjustments" schema={z.object({ location_id: uuid, product_id: uuid, quantity_milli: z.coerce.number().int(), reason: z.string().min(3) })} fields={[{ name: "location_id", label: "Location", resource: "locations" }, { name: "product_id", label: "Product", resource: "products" }, { name: "quantity_milli", label: "Signed quantity (thousandths)", type: "number" }, { name: "reason", label: "Reason" }]} /><InventoryCounts /><section className="panel"><h2>Balances</h2><DataState query={inventory} empty="No inventory balances">Receive stock or record a valid adjustment to establish a balance.</DataState></section><section className="panel"><h2>Immutable movement ledger</h2><DataState query={movements} empty="No ledger movements">Ledger movements will appear after inventory operations.</DataState></section></Page>; }

export function SalesImport() { const { organizationId } = useOrganization(); const schema = z.object({ source: z.string().min(1), source_id: z.string().min(1), branch_id: uuid, product_id: uuid, date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), quantity_milli: z.coerce.number().int() }); const form = useForm({ resolver: zodResolver(schema) }); const mutation = useMutation({ mutationFn: (values: z.infer<typeof schema>) => apiRequest("/sales/import", { method: "POST", organizationId, body: { source: values.source, rows: [{ source_id: values.source_id, branch_id: values.branch_id, product_id: values.product_id, date: values.date, quantity_milli: values.quantity_milli }] } }), onSuccess: () => form.reset() }); return <Page title="Sales import" description="Submit CSV/JSON rows after parsing them in your trusted import workflow. The API validates and deduplicates every source ID."><form className="panel form-panel" onSubmit={form.handleSubmit((values) => mutation.mutate(values))}><Field label="CSV source label" error={form.formState.errors.source?.message as string}><input className={fieldClass} placeholder="October branch export" {...form.register("source")} /></Field><Field label="Source row ID" error={form.formState.errors.source_id?.message as string}><input className={fieldClass} {...form.register("source_id")} /></Field><Field label="Branch ID" error={form.formState.errors.branch_id?.message as string}><input className={fieldClass} {...form.register("branch_id")} /></Field><Field label="Product ID" error={form.formState.errors.product_id?.message as string}><input className={fieldClass} {...form.register("product_id")} /></Field><Field label="Sale date" error={form.formState.errors.date?.message as string}><input className={fieldClass} type="date" {...form.register("date")} /></Field><Field label="Sold quantity (thousandths)" error={form.formState.errors.quantity_milli?.message as string}><input className={fieldClass} type="number" {...form.register("quantity_milli")} /></Field>{mutation.isError && <p className="form-error" role="alert">{(mutation.error as Error).message}</p>}{mutation.isSuccess && <p className="success" role="status">Sales row accepted for server validation.</p>}<button className="button" disabled={mutation.isPending}>{mutation.isPending ? "Sending…" : "Import sales row"}</button></form></Page>; }

function ForecastRows({ items }: { items: Item[] }) { return <RecordTable items={items.map((item) => { const result = item.result as Record<string, unknown> | undefined; return { id: item.id, branch_id: item.branch_id, product_id: item.product_id, model: result?.model, model_version: result?.model_version, metrics: result?.metrics }; })} columns={[["branch_id", "Branch"], ["product_id", "Product"], ["model", "Model"], ["model_version", "Version"], ["metrics", "Metrics"]]} />; }
function RiskRows({ items }: { items: Item[] }) { return <RecordTable items={items.map((item) => { const projection = item.projection as Record<string, unknown> | undefined; return { id: String(item.forecast_id ?? ""), product_name: item.product_name, severity: item.severity, available_milli: Number(item.on_hand_milli ?? 0) - Number(item.reserved_milli ?? 0), first_stockout_day: projection?.first_stockout_day, shortage_milli: projection?.shortage_milli, reason: item.reason }; })} columns={[["product_name", "Product"], ["severity", "Severity"], ["available_milli", "Available"], ["first_stockout_day", "First stockout"], ["shortage_milli", "Shortage"], ["reason", "Reason"]]} />; }
function RecommendationRows({ items }: { items: Item[] }) { return <RecordTable items={items.flatMap((item) => ((item.plans as Array<Record<string, unknown>> | undefined) ?? []).map((plan) => ({ id: `${item.product_id}-${plan.name}-${plan.rank}`, product_id: item.product_id, plan: plan.name, rank: plan.rank, source: plan.source_name ?? plan.supplier_name, transfer_milli: plan.transfer_milli, purchase_milli: plan.purchase_milli, cost_minor: plan.cost_minor, lead_time_days: plan.lead_time_days, timing_feasible: plan.timing_feasible, projection: plan.projection, source_projection: plan.source_projection, reason: plan.reason })))} columns={[["product_id", "Product"], ["plan", "Plan"], ["rank", "Rank"], ["source", "Supply source"], ["transfer_milli", "Transfer"], ["purchase_milli", "Purchase"], ["cost_minor", "Cost"], ["lead_time_days", "Lead time"], ["timing_feasible", "Feasible"], ["projection", "Target projection"], ["source_projection", "Source projection"], ["reason", "Reason"]]} />; }

export function Intelligence() {
  const { organizationId } = useOrganization();
  const [filter, setFilter] = useState({ branch_id: "", product_id: "" });
  const filterForm = useForm<{ branch_id: string; product_id: string }>();
  const filters = filter.branch_id && filter.product_id ? `?branch_id=${encodeURIComponent(filter.branch_id)}&product_id=${encodeURIComponent(filter.product_id)}` : "";
  const forecasts = useQuery({ queryKey: ["forecasts", organizationId], enabled: Boolean(organizationId), queryFn: () => list<Item>("/forecasts", organizationId) });
  const risks = useQuery({ queryKey: ["risks", organizationId, filters], enabled: Boolean(organizationId) && Boolean(filters), queryFn: () => list<Item>(`/risks${filters}`, organizationId) });
  const recommendations = useQuery({ queryKey: ["recommendations", organizationId, filters], enabled: Boolean(organizationId) && Boolean(filters), queryFn: () => list<Item>(`/recommendations${filters}`, organizationId) });
  const optionalReference = z.preprocess((value) => value === "" ? undefined : value, uuid.optional());
  return <Page title="Intelligence" description="Forecasts, risks, and recommendations are served by the worker and API; the browser only presents their evaluated results.">
    <ApiForm title="Request forecast" endpoint="/forecasts" schema={z.object({ branch_id: uuid, product_id: uuid })} fields={[
      { name: "branch_id", label: "Branch", resource: "branches" },
      { name: "product_id", label: "Product", resource: "products" },
    ]} />
    <ApiForm title="Run simulation" endpoint="/simulations" schema={z.object({
      branch_id: uuid, product_id: uuid,
      transfer_milli: z.coerce.number().int().nonnegative(), purchase_milli: z.coerce.number().int().nonnegative(),
      arrival_day: z.coerce.number().int().min(0).max(89),
      supplier_id: optionalReference, source_location_id: optionalReference,
    })} fields={[
      { name: "branch_id", label: "Branch", resource: "branches" },
      { name: "product_id", label: "Product", resource: "products" },
      { name: "supplier_id", label: "Supplier context (optional)", resource: "suppliers" },
      { name: "source_location_id", label: "Source context (optional)", resource: "locations" },
      { name: "transfer_milli", label: "Hypothetical transfer (thousandths)", type: "number" },
      { name: "purchase_milli", label: "Hypothetical purchase (thousandths)", type: "number" },
      { name: "arrival_day", label: "Arrival day", type: "number" },
    ]} />
    <form className="panel form-panel" onSubmit={filterForm.handleSubmit(setFilter)}>
      <h2>Risk and recommendation filter</h2>
      <ReferenceSelect resource="branches" label="Branch" name="branch_id" register={filterForm.register} />
      <ReferenceSelect resource="products" label="Product" name="product_id" register={filterForm.register} />
      <button className="button">Load intelligence</button>
    </form>
    <section className="panel"><h2>Forecasts</h2><DataState query={forecasts} empty="No forecast available">{(items) => <ForecastRows items={items} />}</DataState></section>
    <section className="panel"><h2>Risks</h2>{filters ? <DataState query={risks} empty="No risks detected">{(items) => <RiskRows items={items} />}</DataState> : <p>Select a branch and product to query current risks.</p>}</section>
    <section className="panel"><h2>Recommendations</h2>{filters ? <DataState query={recommendations} empty="No recommendations available">{(items) => <RecommendationRows items={items} />}</DataState> : <p>Select a branch and product to compare evaluated alternatives.</p>}</section>
  </Page>;
}
