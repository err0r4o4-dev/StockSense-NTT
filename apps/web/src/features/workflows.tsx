import { Plus } from "lucide-react";
import { PageAction } from "../ui/page-actions";
import { ActionDialog, DialogForm, DialogLifecycle, DialogSubmit } from "../ui/action-dialog";
import { RoutedActionDialog } from "../ui/routed-action-dialog";
import { useRetainedRequest } from "../lib/use-retained-request";
import { ErrorText } from "../i18n/error-text";
import { useI18n } from "../i18n/provider";
import { Text } from "../i18n/text";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Link } from "react-router-dom";
import { apiRequest, list } from "../lib/api";
import { DataState, Field, Page, fieldClass, useOrganization } from "../app";
import { ReferenceSelect } from "./reference-selects";
import { PurchaseRevisions } from "./approvals/purchase-revisions";
import { GoodsReceiptsHistory } from "./goods-receipt-history";
import { GoodsReceiptForm } from "./goods-receipt-form";
import { TransferList } from "./transfer-list";
import { TransferDispatch } from "./transfer-dispatch";
import { PurchaseRelease } from "./purchase-release";
import { WorkflowCancel } from "./workflow-cancel";
import { WorkflowSubmit } from "./workflow-submit";
import { StatusBadge } from "../ui/status-badge";
import { PaginationBar } from "../ui/operational-primitives";

export { GoodsReceiptsHistory } from "./goods-receipt-history";

type Item = Record<string, unknown> & { id?: string };
const uuid = z.string().uuid("Enter a UUID from a saved resource.");
const quantityText = (minimum: number) => z.string()
  .max(32, "Enter a whole number of thousandths within the supported quantity bounds.")
  .regex(/^\d+$/, "Enter a whole number of thousandths within the supported quantity bounds.")
  .transform(Number)
  .refine((quantity) => Number.isSafeInteger(quantity) && quantity >= minimum && quantity <= 1_000_000_000_000, "Enter a whole number of thousandths within the supported quantity bounds.");
const line = z.object({ product_id: uuid, quantity_milli: quantityText(1) });

function SubmitButton({ pending, label }: { pending: boolean; label: string }) {
  const { t: tr } = useI18n(); return <DialogSubmit className="button" disabled={pending}>{pending ? tr("Processing…") : tr(label)}</DialogSubmit>; }
function FormError({ error }: { error: Error | null }) { return error ? <p className="form-error" role="alert">{<ErrorText error={error} />}</p> : null; }

function OrganizationPurchaseOrders({ view }: { view?: string }) {
  const { t: tr } = useI18n();
  const { organizationId } = useOrganization();
  const client = useQueryClient();
  const schema = z.object({ supplier_id: uuid, location_id: uuid, expected_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD."), items: z.array(line).min(1) });
  const form = useForm<z.input<typeof schema>, unknown, z.output<typeof schema>>({ resolver: zodResolver(schema), defaultValues: { supplier_id: "", location_id: "", expected_date: "", items: [{ product_id: "", quantity_milli: "" }] } });
  const retained = useRetainedRequest([organizationId, "create", "purchase-orders"]);
  const create = useMutation({ mutationFn: (values: z.infer<typeof schema>) => retained.request("/purchase-orders", { method: "POST", body: values, organizationId }), onSuccess: () => { form.reset(); client.invalidateQueries(); } });
  return <Page title={view ? ({list: "Purchase order list", new: "Create purchase order", receive: "Receive purchase order", receipts: "Purchase receipt history"}[view] ?? "Purchase orders") : tr("Purchase orders")} description={tr("Create purchase orders, track approvals and receive goods from your suppliers.")}>
    <p><Link to="/approvals"><Text value="Open the approval inbox" /></Link> {" "}<Text value="to approve, reject, or request changes on a saved document." /></p>
    {view === "list" && <PageAction><Link className="button task-create-trigger" to="/purchase-orders/new"><Plus size={18} aria-hidden="true" /><Text value="Create purchase order" /></Link></PageAction>}
    {view === "new" && create.isSuccess && <p className="success" role="status"><Text value="Document created. Open the list to continue." /> <Link to="/purchase-orders/list"><Text value="Purchase order list" /></Link></p>}
    {(!view || view === "new") && <RoutedActionDialog placement="page" title="Create purchase order" triggerLabel="Create purchase order" direct={view === "new"} returnTo="/purchase-orders/list" size="large"><DialogForm state={{ dirty: form.formState.isDirty, busy: create.isPending || retained.pending || form.formState.isSubmitting, uncertain: retained.uncertain, onDiscard: () => form.reset(), success: create.isSuccess }} data-navigation-dirty={form.formState.isDirty} className="panel form-panel" noValidate onSubmit={form.handleSubmit((values) => create.mutate(values))}>
      <fieldset disabled={create.isPending || retained.locked}>
      <ReferenceSelect resource="suppliers" label={tr("Supplier")} name="supplier_id" register={form.register} error={form.formState.errors.supplier_id?.message as string} paginated />
      <ReferenceSelect resource="locations" label={tr("Receiving location")} name="location_id" register={form.register} error={form.formState.errors.location_id?.message as string} paginated />
      <Field label={tr("Expected date")} error={form.formState.errors.expected_date?.message as string}><input className={fieldClass} type="date" {...form.register("expected_date")} /></Field>
      <ReferenceSelect resource="products" label={tr("Product")} name="items.0.product_id" register={form.register} error={form.formState.errors.items?.[0]?.product_id?.message as string} paginated />
      <Field label={tr("Quantity (thousandths)")} error={form.formState.errors.items?.[0]?.quantity_milli?.message as string}><input className={fieldClass} type="text" inputMode="numeric" {...form.register("items.0.quantity_milli")} /></Field>
      </fieldset><FormError error={create.error} />{retained.locked ? <DialogSubmit type="button" className="button" disabled={create.isPending || retained.pending} onClick={() => create.mutate(form.getValues() as never)}><Text value="Retry original request" /></DialogSubmit> : <SubmitButton pending={create.isPending} label={tr("Create purchase order")} />}
    </DialogForm></RoutedActionDialog>}
    {(!view || view === "list" || view === "new") && <PurchaseRevisions actions={Boolean(view)} />}
    {!view && <div className="action-grid"><WorkflowSubmit noun="purchase-orders" /><PurchaseRelease /><WorkflowCancel noun="purchase-orders" /></div>}
    {(!view || view === "receive") && <GoodsReceiptForm noun="purchase-orders" selectDocument={Boolean(view)} />}
    {(!view || view === "receipts") && <GoodsReceiptsHistory documentType={view ? "purchase" : undefined} />}
  </Page>;
}

export function PurchaseOrders({ view }: { view?: string } = {}) {
  const { organizationId } = useOrganization();
  return <OrganizationPurchaseOrders key={`${organizationId}:${view}`} view={view} />;
}

function OrganizationTransfers({ view }: { view?: string } = {}) {
  const { t: tr } = useI18n();
  const { organizationId } = useOrganization();
  const client = useQueryClient();
  const transfers = useQuery({ queryKey: ["transfers", organizationId], enabled: Boolean(organizationId) && !view, queryFn: () => list<Item>("/transfers", organizationId) });
  const schema = z.object({ source_location_id: uuid, destination_location_id: uuid, items: z.array(line).min(1), draft: z.boolean().default(false) });
  const form = useForm<z.input<typeof schema>, unknown, z.output<typeof schema>>({ resolver: zodResolver(schema), defaultValues: { source_location_id: "", destination_location_id: "", items: [{ product_id: "", quantity_milli: "" }], draft: false } });
  const retained = useRetainedRequest([organizationId, "create", "transfers"]);
  const create = useMutation({ mutationFn: (values: z.infer<typeof schema>) => retained.request("/transfers", { method: "POST", body: values, organizationId }), onSuccess: () => { form.reset(); client.invalidateQueries(); } });
  const saveAsDraft = form.watch("draft");
  return <Page title={view ? ({list: "Transfer list", new: "Create transfer", dispatch: "Dispatch transfers", receive: "Receive transfers", receipts: "Transfer receipt history"}[view] ?? "Transfers") : tr("Transfers")} description={tr("Move goods between locations, track dispatches and confirm receipts. Goods in transit are not available for sale.")}>
    <p><Link to="/approvals"><Text value="Open the approval inbox" /></Link> {" "}<Text value="to review and approve pending transfer requests." /></p>
    {view === "list" && <PageAction><Link className="button task-create-trigger" to="/transfers/new"><Plus size={18} aria-hidden="true" /><Text value="Create transfer" /></Link></PageAction>}
    {view === "new" && create.isSuccess && <p className="success" role="status"><Text value="Document created. Open the list to continue." /> <Link to="/transfers/list"><Text value="Transfer list" /></Link></p>}
    {(!view || view === "new") && <RoutedActionDialog placement="page" title="Create transfer" triggerLabel="Create transfer" direct={view === "new"} returnTo="/transfers/list" size="large"><DialogForm state={{ dirty: form.formState.isDirty, busy: create.isPending || retained.pending || form.formState.isSubmitting, uncertain: retained.uncertain, onDiscard: () => form.reset(), success: create.isSuccess }} data-navigation-dirty={form.formState.isDirty} className="panel form-panel" noValidate onSubmit={form.handleSubmit((values) => create.mutate(values))}>
      <fieldset disabled={create.isPending || retained.locked}>
      <ReferenceSelect resource="locations" label={tr("Source location")} name="source_location_id" register={form.register} error={form.formState.errors.source_location_id?.message as string} paginated />
      <ReferenceSelect resource="locations" label={tr("Destination location")} name="destination_location_id" register={form.register} error={form.formState.errors.destination_location_id?.message as string} paginated />
      <ReferenceSelect resource="products" label={tr("Product")} name="items.0.product_id" register={form.register} error={form.formState.errors.items?.[0]?.product_id?.message as string} paginated />
      <Field label={tr("Quantity (thousandths)")} error={form.formState.errors.items?.[0]?.quantity_milli?.message as string}><input className={fieldClass} type="text" inputMode="numeric" {...form.register("items.0.quantity_milli")} /></Field>
      <Field label={tr("Save as draft")}><input type="checkbox" {...form.register("draft")} /></Field>
      <p className="field-help"><Text value="Submitted transfers need a matching approval policy. Drafts do not reserve stock." /></p>
      </fieldset><FormError error={create.error} />{retained.locked ? <DialogSubmit type="button" className="button" disabled={create.isPending || retained.pending} onClick={() => create.mutate(form.getValues() as never)}><Text value="Retry original request" /></DialogSubmit> : <SubmitButton pending={create.isPending} label={saveAsDraft ? tr("Save transfer draft") : tr("Create transfer")} />}
    </DialogForm></RoutedActionDialog>}
    {!view && <div className="action-grid"><WorkflowSubmit noun="transfers" /><WorkflowCancel noun="transfers" /></div>}
    {(!view || view === "dispatch") && <TransferDispatch />}
    {(!view || view === "receive") && <GoodsReceiptForm noun="transfers" selectDocument={Boolean(view)} />}
    {(view === "list" || view === "new") && <TransferList key={organizationId} />}
    {!view && <section className="panel">
      <h2><Text value="Transfers" /></h2>
      <DataState query={transfers} empty={tr("No transfers")}><Text value="Create a draft or submit a transfer for approval." /></DataState>
      {Boolean(transfers.data?.items?.length) && (
        <div className="receipt-list">
          {transfers.data?.items.map((t) => (
            <div key={String(t.id)} className="receipt-card">
              <div className="receipt-header">
                <div>
                  <strong><Text value="Transfer" />{" "}{String(t.id)}</strong>
                  <StatusBadge value={String(t.status)} />
                  {t.status === "pending_approval" && (
                    <span className="step-badge"><Text value="Step" />{" "}{Number(t.approval_step_index ?? 0) + 1}</span>
                  )}
                </div>
                <span className="receipt-type">{String(t.source_name ?? t.source_location_id)} → {String(t.destination_name ?? t.destination_location_id)}</span>
              </div>
            </div>
          ))}
        </div>
      )}
    </section>}
    {(!view || view === "receipts") && <GoodsReceiptsHistory documentType={view ? "transfer" : undefined} />}
  </Page>;
}

function OrganizationReplenishments({ view }: { view?: string } = {}) {
  const { t: tr } = useI18n();
  const { organizationId } = useOrganization();
  const client = useQueryClient();
  const [offset, setOffset] = useState(0);
  const rows = useQuery({ queryKey: ["replenishments", organizationId, offset], enabled: Boolean(organizationId) && (!view || view === "list" || view === "new"), queryFn: ({ signal }) => apiRequest<{ items: Item[] }>(`/replenishments?limit=21&offset=${offset}`, { organizationId, signal }) });
  const schema = z.object({ source_location_id: uuid, destination_location_id: uuid, items: z.array(line).min(1) });
  const form = useForm<z.input<typeof schema>, unknown, z.output<typeof schema>>({ resolver: zodResolver(schema), defaultValues: { source_location_id: "", destination_location_id: "", items: [{ product_id: "", quantity_milli: "" }] } });
  const retained = useRetainedRequest([organizationId, "create", "replenishments"]);
  const create = useMutation({ mutationFn: (values: z.infer<typeof schema>) => retained.request("/replenishments", { method: "POST", body: values, organizationId }), onSuccess: () => { form.reset(); void client.invalidateQueries(); } });
  return <Page title={view === "new" ? "Create replenishment" : view === "list" ? "Replenishment list" : tr("Replenishments")} description={tr("Confirm a proposed replenishment only after reviewing the real source and destination.")}>
    {view === "list" && <PageAction><Link className="button task-create-trigger" to="/replenishments/new"><Plus size={18} aria-hidden="true" /><Text value="Create replenishment" /></Link></PageAction>}
    {view === "new" && create.isSuccess && <p className="success" role="status"><Text value="Document created. Open the list to continue." /> <Link to="/replenishments/list"><Text value="Replenishment list" /></Link></p>}
    {(!view || view === "new") && <RoutedActionDialog placement="page" title="Create replenishment" triggerLabel="Create replenishment" direct={view === "new"} returnTo="/replenishments/list" size="large"><DialogForm state={{ dirty: form.formState.isDirty, busy: create.isPending || retained.pending || form.formState.isSubmitting, uncertain: retained.uncertain, onDiscard: () => form.reset(), success: create.isSuccess }} data-navigation-dirty={form.formState.isDirty} className="panel form-panel" noValidate onSubmit={form.handleSubmit((values) => create.mutate(values))}>
      <fieldset disabled={create.isPending || retained.locked}>
      <ReferenceSelect resource="locations" label={tr("Source location")} name="source_location_id" register={form.register} error={form.formState.errors.source_location_id?.message as string} paginated />
      <ReferenceSelect resource="locations" label={tr("Destination location")} name="destination_location_id" register={form.register} error={form.formState.errors.destination_location_id?.message as string} paginated />
      <ReferenceSelect resource="products" label={tr("Product")} name="items.0.product_id" register={form.register} error={form.formState.errors.items?.[0]?.product_id?.message as string} paginated />
      <Field label={tr("Quantity (thousandths)")} error={form.formState.errors.items?.[0]?.quantity_milli?.message as string}><input className={fieldClass} type="text" inputMode="numeric" {...form.register("items.0.quantity_milli")} /></Field>
      </fieldset><FormError error={create.error} />{retained.locked ? <DialogSubmit type="button" className="button" disabled={create.isPending || retained.pending} onClick={() => create.mutate(form.getValues() as never)}><Text value="Retry original request" /></DialogSubmit> : <SubmitButton pending={create.isPending} label={tr("Create replenishment")} />}
    </DialogForm></RoutedActionDialog>}
    {(!view || view === "list" || view === "new") && <section className="panel"><h2><Text value="Replenishment tasks" /></h2>
      <DataState query={rows} empty={tr("No replenishment tasks")}>{(items) => <div>{items.slice(0, 20).map((row) => <div className="count-row" key={String(row.id)}>
        <div><strong>{String(row.source_name ?? row.source_location_id)} → {String(row.destination_name ?? row.destination_location_id)}</strong><p className="resource-id">{String(row.id)}</p><StatusBadge value={String(row.status ?? "draft")} /></div>
        <div className="count-actions"><ReplenishmentAction row={row} operation="confirm" /><ReplenishmentAction row={row} operation="cancel" /></div>
      </div>)}</div>}</DataState>
      {rows.isSuccess && <PaginationBar label={tr("Replenishment tasks")} page={Math.floor(offset / 20) + 1} previousDisabled={rows.isFetching || offset === 0} nextDisabled={rows.isFetching || rows.data.items.length <= 20 || offset >= 100000} onPrevious={() => setOffset(Math.max(0, offset - 20))} onNext={() => setOffset(Math.min(100000, offset + 20))} previousLabel={<Text value="Previous page" />} nextLabel={<Text value="Next page" />} pageLabel={<Text value="Page" />} />}
    </section>}
  </Page>;
}

function ReplenishmentAction({ row, operation }: { row: Item; operation: "confirm" | "cancel" }) {
  const { organizationId } = useOrganization();
  const { t } = useI18n();
  const client = useQueryClient();
  const retained = useRetainedRequest([organizationId, "replenishment-action", row.id, operation]);
  const mutation = useMutation({ mutationFn: () => retained.request(`/replenishments/${String(row.id)}/${operation}`, { method: "POST", organizationId, body: {} }), onSuccess: () => client.invalidateQueries({ queryKey: ["replenishments", organizationId] }) });
  const label = operation === "confirm" ? "Confirm" : "Cancel";
  if (row.status !== "reserved") return <button disabled>{t(label)}</button>;
  return <ActionDialog title={label} triggerLabel={label} triggerIcon={false} size="small">
    <DialogLifecycle dirty={false} busy={mutation.isPending || retained.pending} uncertain={retained.uncertain} success={mutation.isSuccess} />
    <p>{String(row.source_name ?? row.source_location_id)} → {String(row.destination_name ?? row.destination_location_id)}</p>
    <p className="resource-id">{String(row.id)}</p>
    <FormError error={mutation.error} />
    <DialogSubmit type="button" className={operation === "cancel" ? "button button-danger" : "button"} disabled={mutation.isPending || retained.pending} onClick={() => mutation.mutate()}>{t(retained.locked ? "Retry original request" : label)}</DialogSubmit>
  </ActionDialog>;
}

export function Transfers({ view }: { view?: string } = {}) { const { organizationId } = useOrganization(); return <OrganizationTransfers key={`${organizationId}:${view}`} view={view} />; }
export function Replenishments({ view }: { view?: string } = {}) { const { organizationId } = useOrganization(); return <OrganizationReplenishments key={`${organizationId}:${view}`} view={view} />; }
