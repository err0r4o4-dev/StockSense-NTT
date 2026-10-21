import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Link } from "react-router-dom";
import { apiRequest, list } from "../lib/api";
import { DataState, Field, Page, fieldClass, useOrganization } from "../app";
import { ReferenceSelect } from "./reference-selects";
import { PurchaseRevisions } from "./approvals/purchase-revisions";
import { GoodsReceiptsHistory } from "./goods-receipt-history";
import { GoodsReceiptForm } from "./goods-receipt-form";
import { TransferDispatch } from "./transfer-dispatch";
import { PurchaseRelease } from "./purchase-release";
import { WorkflowCancel } from "./workflow-cancel";
import { WorkflowSubmit } from "./workflow-submit";

export { GoodsReceiptsHistory } from "./goods-receipt-history";

type Item = Record<string, unknown> & { id?: string };
const uuid = z.string().uuid("Enter a UUID from a saved resource.");
const quantityText = (minimum: number) => z.string()
  .max(32, "Enter a whole number of thousandths within the supported quantity bounds.")
  .regex(/^\d+$/, "Enter a whole number of thousandths within the supported quantity bounds.")
  .transform(Number)
  .refine((quantity) => Number.isSafeInteger(quantity) && quantity >= minimum && quantity <= 1_000_000_000_000, "Enter a whole number of thousandths within the supported quantity bounds.");
const line = z.object({ product_id: uuid, quantity_milli: quantityText(1) });

function SubmitButton({ pending, label }: { pending: boolean; label: string }) { return <button className="button" disabled={pending}>{pending ? "Processing…" : label}</button>; }
function FormError({ error }: { error: Error | null }) { return error ? <p className="form-error" role="alert">{error.message}</p> : null; }

function OrganizationPurchaseOrders() {
  const { organizationId } = useOrganization();
  const client = useQueryClient();
  const schema = z.object({ supplier_id: uuid, location_id: uuid, expected_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD."), items: z.array(line).min(1) });
  const form = useForm<z.input<typeof schema>, unknown, z.output<typeof schema>>({ resolver: zodResolver(schema) });
  const create = useMutation({ mutationFn: (values: z.infer<typeof schema>) => apiRequest("/purchase-orders", { method: "POST", body: values, organizationId }), onSuccess: () => { form.reset(); client.invalidateQueries(); } });
  return <Page title="Purchase orders" description="Prices and totals are sourced server-side from supplier-product terms.">
    <p><Link to="/approvals">Open the approval inbox</Link> to approve, reject, or request changes on a saved document.</p>
    <form className="panel form-panel" noValidate onSubmit={form.handleSubmit((values) => create.mutate(values))}>
      <h2>Create purchase order</h2>
      <ReferenceSelect resource="suppliers" label="Supplier" name="supplier_id" register={form.register} error={form.formState.errors.supplier_id?.message as string} />
      <ReferenceSelect resource="locations" label="Receiving location" name="location_id" register={form.register} error={form.formState.errors.location_id?.message as string} />
      <Field label="Expected date" error={form.formState.errors.expected_date?.message as string}><input className={fieldClass} type="date" {...form.register("expected_date")} /></Field>
      <ReferenceSelect resource="products" label="Product" name="items.0.product_id" register={form.register} error={form.formState.errors.items?.[0]?.product_id?.message as string} />
      <Field label="Quantity (thousandths)" error={form.formState.errors.items?.[0]?.quantity_milli?.message as string}><input className={fieldClass} type="text" inputMode="numeric" {...form.register("items.0.quantity_milli")} /></Field>
      <FormError error={create.error} /><SubmitButton pending={create.isPending} label="Create purchase order" />
    </form>
    <PurchaseRevisions />
    <div className="action-grid"><WorkflowSubmit noun="purchase-orders" /><PurchaseRelease /><WorkflowCancel noun="purchase-orders" /></div>
    <GoodsReceiptForm noun="purchase-orders" />
    <GoodsReceiptsHistory />
  </Page>;
}

export function PurchaseOrders() {
  const { organizationId } = useOrganization();
  return <OrganizationPurchaseOrders key={organizationId} />;
}

export function Transfers() {
  const { organizationId } = useOrganization();
  const client = useQueryClient();
  const transfers = useQuery({ queryKey: ["transfers", organizationId], enabled: Boolean(organizationId), queryFn: () => list<Item>("/transfers", organizationId) });
  const schema = z.object({ source_location_id: uuid, destination_location_id: uuid, items: z.array(line).min(1), draft: z.boolean().default(false) });
  const form = useForm<z.input<typeof schema>, unknown, z.output<typeof schema>>({ resolver: zodResolver(schema) });
  const create = useMutation({ mutationFn: (values: z.infer<typeof schema>) => apiRequest("/transfers", { method: "POST", body: values, organizationId }), onSuccess: () => { form.reset(); client.invalidateQueries(); } });
  const saveAsDraft = form.watch("draft");
  return <Page title="Transfers" description="Submitted transfers require approval before stock is reserved; in-transit quantities are not sellable.">
    <p><Link to="/approvals">Open the approval inbox</Link> to review and approve pending transfer requests.</p>
    <form className="panel form-panel" noValidate onSubmit={form.handleSubmit((values) => create.mutate(values))}>
      <h2>Create transfer</h2>
      <ReferenceSelect resource="locations" label="Source location" name="source_location_id" register={form.register} error={form.formState.errors.source_location_id?.message as string} />
      <ReferenceSelect resource="locations" label="Destination location" name="destination_location_id" register={form.register} error={form.formState.errors.destination_location_id?.message as string} />
      <ReferenceSelect resource="products" label="Product" name="items.0.product_id" register={form.register} error={form.formState.errors.items?.[0]?.product_id?.message as string} />
      <Field label="Quantity (thousandths)" error={form.formState.errors.items?.[0]?.quantity_milli?.message as string}><input className={fieldClass} type="text" inputMode="numeric" {...form.register("items.0.quantity_milli")} /></Field>
      <Field label="Save as draft"><input type="checkbox" {...form.register("draft")} /></Field>
      <p className="field-help">Submitted transfers need a matching approval policy. Drafts do not reserve stock.</p>
      <FormError error={create.error} /><SubmitButton pending={create.isPending} label={saveAsDraft ? "Save transfer draft" : "Create transfer"} />
    </form>
    <div className="action-grid"><WorkflowSubmit noun="transfers" /><WorkflowCancel noun="transfers" /></div>
    <TransferDispatch />
    <GoodsReceiptForm noun="transfers" />
    <section className="panel">
      <h2>Transfers</h2>
      <DataState query={transfers} empty="No transfers">Create a draft or submit a transfer for approval.</DataState>
      {Boolean(transfers.data?.items?.length) && (
        <div className="receipt-list">
          {transfers.data?.items.map((t) => (
            <div key={String(t.id)} className="receipt-card">
              <div className="receipt-header">
                <div>
                  <strong>Transfer {String(t.id)}</strong>
                  <span className={`status-pill status-${String(t.status)}`}>{String(t.status)}</span>
                  {t.status === "pending_approval" && (
                    <span className="step-badge">Step {Number(t.approval_step_index ?? 0) + 1}</span>
                  )}
                </div>
                <span className="receipt-type">{String(t.source_name ?? t.source_location_id)} → {String(t.destination_name ?? t.destination_location_id)}</span>
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
    <GoodsReceiptsHistory />
  </Page>;
}

export function Replenishments() { const { organizationId } = useOrganization(); const client = useQueryClient(); const rows = useQuery({ queryKey: ["replenishments", organizationId], enabled: Boolean(organizationId), queryFn: () => list<Item>("/replenishments", organizationId) }); const schema = z.object({ source_location_id: uuid, destination_location_id: uuid, items: z.array(line).min(1) }); const form = useForm<z.input<typeof schema>, unknown, z.output<typeof schema>>({ resolver: zodResolver(schema) }); const create = useMutation({ mutationFn: (values: z.infer<typeof schema>) => apiRequest("/replenishments", { method: "POST", body: values, organizationId }), onSuccess: () => { form.reset(); client.invalidateQueries(); } }); const action = useMutation({ mutationFn: ({ id, operation }: { id: string; operation: "confirm" | "cancel" }) => apiRequest(`/replenishments/${id}/${operation}`, { method: "POST", body: {}, organizationId }), onSuccess: () => client.invalidateQueries() }); return <Page title="Replenishments" description="Confirm a proposed replenishment only after reviewing the real source and destination."><form className="panel form-panel" noValidate onSubmit={form.handleSubmit((values) => create.mutate(values))}><h2>Create replenishment</h2><ReferenceSelect resource="locations" label="Source location" name="source_location_id" register={form.register} error={form.formState.errors.source_location_id?.message as string} /><ReferenceSelect resource="locations" label="Destination location" name="destination_location_id" register={form.register} error={form.formState.errors.destination_location_id?.message as string} /><ReferenceSelect resource="products" label="Product" name="items.0.product_id" register={form.register} error={form.formState.errors.items?.[0]?.product_id?.message as string} /><Field label="Quantity (thousandths)" error={form.formState.errors.items?.[0]?.quantity_milli?.message as string}><input className={fieldClass} type="text" inputMode="numeric" {...form.register("items.0.quantity_milli")} /></Field><FormError error={create.error} /><SubmitButton pending={create.isPending} label="Create replenishment" /></form><section className="panel"><h2>Replenishment tasks</h2><DataState query={rows} empty="No replenishment tasks">Create a task when a replenishment decision is ready.</DataState>{rows.data?.items.map((row) => <div className="count-row" key={String(row.id)}><span>{String(row.status ?? "draft")}</span><div className="count-actions"><button onClick={() => action.mutate({ id: String(row.id), operation: "confirm" })}>Confirm</button><button onClick={() => action.mutate({ id: String(row.id), operation: "cancel" })}>Cancel</button></div></div>)}</section></Page>; }
