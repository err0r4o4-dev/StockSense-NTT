import { ChartNoAxesCombined, RotateCcw, Search } from "lucide-react";
import { useRetainedRequest } from "../lib/use-retained-request";
import { ActionDialog, DialogForm, DialogLifecycle, DialogSubmit } from "../ui/action-dialog";
import { ErrorText } from "../i18n/error-text";
import { useI18n } from "../i18n/provider";
import { Text } from "../i18n/text";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { list } from "../lib/api";
import { DataState, Field, Page, RecordTable, fieldClass, useOrganization } from "../app";
import { ReferenceSelect } from "./reference-selects";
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
  const form = useForm({ resolver: zodResolver(schema), defaultValues: Object.fromEntries(fields.map((field) => [field.name, ""])) });
  const retained = useRetainedRequest([organizationId, "forecast-request"]);
  const mutation = useMutation({ mutationFn: (body: Record<string, unknown>) => retained.request<Item>(endpoint, { method: "POST", body, organizationId }), onSuccess: () => { form.reset(); void client.invalidateQueries(); } });
  return <ActionDialog placement="page" icon={ChartNoAxesCombined} variant="primary" title={title} triggerLabel={title}><DialogForm state={{ dirty: form.formState.isDirty, busy: mutation.isPending || retained.pending || form.formState.isSubmitting, uncertain: retained.uncertain, onDiscard: () => form.reset(), success: mutation.isSuccess }} data-navigation-dirty={form.formState.isDirty} className="panel form-panel" noValidate onSubmit={form.handleSubmit((values) => { if (retained.locked || mutation.isPending) return; mutation.mutate(values); })}><fieldset disabled={retained.locked}>{fields.map((field) => field.resource ? <ReferenceSelect key={field.name} resource={field.resource} label={field.label} name={field.name} register={form.register} error={form.formState.errors[field.name]?.message as string} /> : <Field key={field.name} label={field.label} error={form.formState.errors[field.name]?.message as string}><input className={fieldClass} type={field.type ?? "text"} inputMode={field.inputMode} placeholder={field.placeholder} {...form.register(field.name)} /></Field>)}</fieldset>{mutation.isError && <p className="form-error" role="alert">{<ErrorText error={(mutation.error as Error)} />}</p>}<DialogSubmit className="button" type={retained.locked ? "button" : "submit"} onClick={retained.locked ? () => mutation.mutate(form.getValues()) : undefined} disabled={mutation.isPending || retained.pending}>{mutation.isPending ? tr("Sending…") : retained.locked ? tr("Retry original request") : title}</DialogSubmit></DialogForm></ActionDialog>;
}

export function Locations({ view }: { view?: string } = {}) {
  const { t: tr } = useI18n();
  if (!view) return <Page title={tr("Branches & locations")} description={tr("Manage your branches and the places where goods are stored.")} actions={<>
    <ActionDialog title="Add branch" triggerLabel="Add branch"><LocationCreation noun="branch" /></ActionDialog>
    <ActionDialog title="Add location" triggerLabel="Add location"><LocationCreation noun="location" /></ActionDialog>
  </>}><LocationDirectories /></Page>;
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
  const explanationRequest = useRetainedRequest([organizationId, "forecast-explanation", filter.branch_id, filter.product_id]);
  const explanation = useMutation({ mutationFn: () => explanationRequest.request<Item>("/forecast-explanations", { method: "POST", body: filter, organizationId }) });
  return <Page title={view ? ({forecasts: "Demand forecasts", risks: "Risks and recommendations"}[view] ?? "Intelligence") : tr("Intelligence")} description={tr("Forecast demand, review stock risks and compare replenishment plans before taking action.")}>
    {(!view || view === "forecasts") && <ApiForm key={organizationId} title={tr("Request forecast")} endpoint="/forecasts" schema={z.object({ branch_id: uuid, product_id: uuid })} fields={[
      { name: "branch_id", label: "Branch", resource: "branches" },
      { name: "product_id", label: "Product", resource: "products" },
    ]} />}
    {(!view || view === "risks") && <form data-navigation-safe className="panel form-panel inventory-filter-form workspace-filter-form" onSubmit={filterForm.handleSubmit((values) => { setFilter(values); explanation.reset(); })}>
      <h2><Text value="Risk and recommendation filter" /></h2>
      <ReferenceSelect resource="branches" label={tr("Branch")} name="branch_id" register={filterForm.register} />
      <ReferenceSelect resource="products" label={tr("Product")} name="product_id" register={filterForm.register} />
      <div className="form-actions"><button className="button"><Search size={17} aria-hidden="true" /><Text value="Apply filters" /></button><button type="button" className="secondary-button" onClick={() => { filterForm.reset({ branch_id: "", product_id: "" }); setFilter({ branch_id: "", product_id: "" }); explanation.reset(); }}><RotateCcw size={16} aria-hidden="true" /><Text value="Clear filters" /></button></div>
    </form>}
    {(!view || view === "risks") && (filters ? <ActionDialog key={`${organizationId}:${filters}`} title="Explain current forecast" triggerLabel="Explain current forecast" triggerIcon={false} size="small">
      <DialogLifecycle dirty={false} busy={explanation.isPending || explanationRequest.pending} uncertain={explanationRequest.uncertain} success={explanation.isSuccess} />
      <dl><dt>{tr("Branch")}</dt><dd className="resource-id">{filter.branch_id}</dd><dt>{tr("Product")}</dt><dd className="resource-id">{filter.product_id}</dd></dl>
      {explanation.isError && <p className="form-error" role="alert"><ErrorText error={explanation.error as Error} /></p>}
      <DialogSubmit type="button" className="button" disabled={explanation.isPending || explanationRequest.pending} onClick={() => explanation.mutate()}>{explanation.isPending ? tr("Requesting explanation…") : explanationRequest.locked ? tr("Retry original request") : tr("Explain current forecast")}</DialogSubmit>
    </ActionDialog> : <button type="button" className="secondary-button" disabled>{tr("Explain current forecast")}</button>)}
    {(!view || view === "forecasts") && <section className="panel"><h2><Text value="Forecasts" /></h2><DataState query={forecasts} empty={tr("No forecast available")}>{(items) => <ForecastRows items={items} />}</DataState></section>}
    {(!view || view === "risks") && <section className="panel"><h2><Text value="Risks" /></h2>{filters ? <DataState query={risks} empty={tr("No risks detected")}>{(items) => <RiskRows items={items} />}</DataState> : <p><Text value="Select a branch and product to query current risks." /></p>}</section>}
    {(!view || view === "risks") && <section className="panel"><h2><Text value="Recommendations" /></h2>{filters ? <DataState query={recommendations} empty={tr("No recommendations available")}>{(items) => <RecommendationRows items={items} />}</DataState> : <p><Text value="Select a branch and product to compare evaluated alternatives." /></p>}</section>}
    {explanation.data && <section className="panel"><h2><Text value="AI explanation" /></h2><p><Text value="This explanation selects already-computed facts; it does not set quantities or approve actions." /></p><pre className="code-block">{JSON.stringify(explanation.data, null, 2)}</pre></section>}
  </Page>;
}
