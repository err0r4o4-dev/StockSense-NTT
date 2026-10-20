import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Link } from "react-router-dom";
import { apiRequest, list } from "../lib/api";
import { DataState, Field, Page, fieldClass, useOrganization } from "../app";
import { ReferenceSelect } from "./reference-selects";
import { PurchaseRevisions } from "./approvals/purchase-revisions";

type Item = Record<string, unknown> & { id?: string };
const uuid = z.string().uuid("Enter a UUID from a saved resource.");
const line = z.object({ product_id: uuid, quantity_milli: z.coerce.number().int().positive() });
const actionItem = z.object({
  product_id: uuid,
  quantity_milli: z.coerce.number().int().min(0).default(0),
  rejected_milli: z.coerce.number().int().min(0).default(0),
  rejection_reason: z.string().max(500).optional(),
});

function SubmitButton({ pending, label }: { pending: boolean; label: string }) { return <button className="button" disabled={pending}>{pending ? "Processing…" : label}</button>; }
function FormError({ error }: { error: Error | null }) { return error ? <p className="form-error" role="alert">{error.message}</p> : null; }

function ActionForm({ noun, action, receive }: { noun: "purchase-orders" | "transfers"; action: "submit" | "release" | "cancel" | "receive"; receive?: boolean }) {
  const { organizationId } = useOrganization();
  const client = useQueryClient();
  const schema = z.object({ id: uuid, items: z.array(actionItem).optional() });
  const form = useForm({ resolver: zodResolver(schema) });
  const mutation = useMutation({
    mutationFn: (values: Record<string, unknown>) => {
      const { id, ...body } = values;
      if (receive) {
        const items = (body.items as Array<Record<string, unknown>> | undefined) ?? [];
        if (!items.length) throw new Error("Enter at least one received line item.");
        const item = items[0];
        const accepted = Number(item.quantity_milli ?? 0);
        const rejected = Number(item.rejected_milli ?? 0);
        if (accepted + rejected <= 0) {
          throw new Error("Accepted or rejected quantity must be greater than zero.");
        }
        if (rejected > 0 && (!item.rejection_reason || !String(item.rejection_reason).trim())) {
          throw new Error("A reason is required when recording damaged or rejected goods.");
        }
      }
      return apiRequest(`/${noun}/${id}/${action}`, { method: "POST", body, organizationId });
    },
    onSuccess: () => { form.reset(); client.invalidateQueries(); }
  });

  return (
    <form className="panel form-panel" onSubmit={form.handleSubmit((values) => mutation.mutate(values as Record<string, unknown>))}>
      <h2>{action[0].toUpperCase() + action.slice(1)} {noun === "transfers" ? "transfer" : "order"}</h2>
      <Field label={noun === "transfers" ? "Transfer ID" : "Purchase order ID"} error={form.formState.errors.id?.message as string}>
        <input className={fieldClass} {...form.register("id")} />
      </Field>
      {receive && (
        <>
          <ReferenceSelect resource="products" label="Received product" name="items.0.product_id" register={form.register as never} error={form.formState.errors.items?.[0]?.product_id?.message as string} />
          <Field label="Accepted quantity (thousandths)" error={form.formState.errors.items?.[0]?.quantity_milli?.message as string}>
            <input className={fieldClass} type="number" defaultValue={0} {...form.register("items.0.quantity_milli", { valueAsNumber: true })} />
          </Field>
          <Field label="Damaged / rejected quantity (thousandths)" error={form.formState.errors.items?.[0]?.rejected_milli?.message as string}>
            <input className={fieldClass} type="number" defaultValue={0} {...form.register("items.0.rejected_milli", { valueAsNumber: true })} />
          </Field>
          <Field label="Damage / rejection reason" error={form.formState.errors.items?.[0]?.rejection_reason?.message as string}>
            <input className={fieldClass} type="text" placeholder="e.g. Broken packaging, moisture ingress" {...form.register("items.0.rejection_reason")} />
          </Field>
        </>
      )}
      <FormError error={mutation.error} />
      <SubmitButton pending={mutation.isPending} label={`${action[0].toUpperCase() + action.slice(1)} ${noun === "transfers" ? "transfer" : "order"}`} />
    </form>
  );
}

function DispatchTransferForm({ transfers }: { transfers: Item[] }) {
  const { organizationId } = useOrganization();
  const client = useQueryClient();
  const approvedTransfers = transfers.filter((transfer) => transfer.status === "approved" && transfer.id);
  const form = useForm<{ id: string }>({ resolver: zodResolver(z.object({ id: uuid })) });
  const mutation = useMutation({
    mutationFn: ({ id }: { id: string }) => apiRequest(`/transfers/${id}/dispatch`, { method: "POST", body: {}, organizationId }),
    onSuccess: () => { form.reset(); client.invalidateQueries(); },
  });

  if (!approvedTransfers.length) return null;
  return <form className="panel form-panel" onSubmit={form.handleSubmit((values) => mutation.mutate(values))}>
    <h2>Dispatch approved transfer</h2>
    <Field label="Approved transfer" error={form.formState.errors.id?.message}>
      <select className={fieldClass} defaultValue="" {...form.register("id")}>
        <option value="">Choose an approved transfer</option>
        {approvedTransfers.map((transfer) => <option key={String(transfer.id)} value={String(transfer.id)}>{String(transfer.source_name ?? transfer.source_location_id)} → {String(transfer.destination_name ?? transfer.destination_location_id)}</option>)}
      </select>
    </Field>
    <FormError error={mutation.error} />
    <SubmitButton pending={mutation.isPending} label="Dispatch transfer" />
  </form>;
}

export function GoodsReceiptsHistory() {
  const { organizationId } = useOrganization();
  const receipts = useQuery({
    queryKey: ["receipts", organizationId],
    enabled: Boolean(organizationId),
    queryFn: () => list<Item>("/receipts", organizationId),
  });

  return (
    <section className="panel">
      <h2>Goods receipts history</h2>
      <DataState query={receipts} empty="No goods receipts recorded yet.">
        {(items) => (
          <div className="receipts-list">
            {items.map((receipt) => {
              const lines = ((receipt.items as Array<Record<string, unknown>> | undefined) ?? []);
              return (
                <div key={String(receipt.id)} className="panel" style={{ marginBottom: "1rem", border: "1px solid var(--border-subtle, #ccc)" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                    <strong>Receipt {String(receipt.id).slice(0, 8)}…</strong>
                    <span className="badge">{String(receipt.document_type ?? "").toUpperCase()}</span>
                    <small>{String(receipt.created_at ?? "").slice(0, 10)}</small>
                  </div>
                  <p style={{ margin: "0.25rem 0", fontSize: "0.9rem" }}>
                    Document: <code>{String(receipt.document_id)}</code> | Receiver: {String(receipt.actor)}
                  </p>
                  <table className="record-table" style={{ width: "100%", marginTop: "0.5rem" }}>
                    <thead>
                      <tr>
                        <th>Product ID</th>
                        <th>Accepted (milli)</th>
                        <th>Damaged / Rejected</th>
                        <th>Rejection Reason</th>
                      </tr>
                    </thead>
                    <tbody>
                      {lines.map((l, idx) => (
                        <tr key={idx}>
                          <td><code>{String(l.product_id).slice(0, 8)}…</code></td>
                          <td>{Number(l.accepted_milli ?? l.quantity_milli ?? 0).toLocaleString()}</td>
                          <td>{Number(l.rejected_milli ?? 0).toLocaleString()}</td>
                          <td>{l.rejection_reason ? String(l.rejection_reason) : "—"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              );
            })}
          </div>
        )}
      </DataState>
    </section>
  );
}

function OrganizationPurchaseOrders() {
  const { organizationId } = useOrganization();
  const client = useQueryClient();
  const schema = z.object({ supplier_id: uuid, location_id: uuid, expected_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD."), items: z.array(line).min(1) });
  const form = useForm({ resolver: zodResolver(schema) });
  const create = useMutation({ mutationFn: (values: z.infer<typeof schema>) => apiRequest("/purchase-orders", { method: "POST", body: values, organizationId }), onSuccess: () => { form.reset(); client.invalidateQueries(); } });
  return <Page title="Purchase orders" description="Prices and totals are sourced server-side from supplier-product terms.">
    <p><Link to="/approvals">Open the approval inbox</Link> to approve, reject, or request changes on a saved document.</p>
    <form className="panel form-panel" onSubmit={form.handleSubmit((values) => create.mutate(values))}>
      <h2>Create purchase order</h2>
      <ReferenceSelect resource="suppliers" label="Supplier" name="supplier_id" register={form.register} error={form.formState.errors.supplier_id?.message as string} />
      <ReferenceSelect resource="locations" label="Receiving location" name="location_id" register={form.register} error={form.formState.errors.location_id?.message as string} />
      <Field label="Expected date" error={form.formState.errors.expected_date?.message as string}><input className={fieldClass} type="date" {...form.register("expected_date")} /></Field>
      <ReferenceSelect resource="products" label="Product" name="items.0.product_id" register={form.register} error={form.formState.errors.items?.[0]?.product_id?.message as string} />
      <Field label="Quantity (thousandths)" error={form.formState.errors.items?.[0]?.quantity_milli?.message as string}><input className={fieldClass} type="number" {...form.register("items.0.quantity_milli")} /></Field>
      <FormError error={create.error} /><SubmitButton pending={create.isPending} label="Create purchase order" />
    </form>
    <PurchaseRevisions />
    <div className="action-grid"><ActionForm noun="purchase-orders" action="submit" /><ActionForm noun="purchase-orders" action="release" /><ActionForm noun="purchase-orders" action="cancel" /><ActionForm noun="purchase-orders" action="receive" receive /></div>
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
  const form = useForm({ resolver: zodResolver(schema) });
  const create = useMutation({ mutationFn: (values: z.infer<typeof schema>) => apiRequest("/transfers", { method: "POST", body: values, organizationId }), onSuccess: () => { form.reset(); client.invalidateQueries(); } });
  const saveAsDraft = form.watch("draft");
  return <Page title="Transfers" description="Submitted transfers require approval before stock is reserved; in-transit quantities are not sellable.">
    <p><Link to="/approvals">Open the approval inbox</Link> to review and approve pending transfer requests.</p>
    <form className="panel form-panel" onSubmit={form.handleSubmit((values) => create.mutate(values))}>
      <h2>Create transfer</h2>
      <ReferenceSelect resource="locations" label="Source location" name="source_location_id" register={form.register} error={form.formState.errors.source_location_id?.message as string} />
      <ReferenceSelect resource="locations" label="Destination location" name="destination_location_id" register={form.register} error={form.formState.errors.destination_location_id?.message as string} />
      <ReferenceSelect resource="products" label="Product" name="items.0.product_id" register={form.register} error={form.formState.errors.items?.[0]?.product_id?.message as string} />
      <Field label="Quantity (thousandths)" error={form.formState.errors.items?.[0]?.quantity_milli?.message as string}><input className={fieldClass} type="number" {...form.register("items.0.quantity_milli")} /></Field>
      <Field label="Save as draft"><input type="checkbox" {...form.register("draft")} /></Field>
      <p className="field-help">Submitted transfers need a matching approval policy. Drafts do not reserve stock.</p>
      <FormError error={create.error} /><SubmitButton pending={create.isPending} label={saveAsDraft ? "Save transfer draft" : "Create transfer"} />
    </form>
    <div className="action-grid"><ActionForm noun="transfers" action="submit" /><ActionForm noun="transfers" action="cancel" /><DispatchTransferForm transfers={transfers.data?.items ?? []} /><ActionForm noun="transfers" action="receive" receive /></div>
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

export function Replenishments() { const { organizationId } = useOrganization(); const client = useQueryClient(); const rows = useQuery({ queryKey: ["replenishments", organizationId], enabled: Boolean(organizationId), queryFn: () => list<Item>("/replenishments", organizationId) }); const schema = z.object({ source_location_id: uuid, destination_location_id: uuid, items: z.array(line).min(1) }); const form = useForm({ resolver: zodResolver(schema) }); const create = useMutation({ mutationFn: (values: z.infer<typeof schema>) => apiRequest("/replenishments", { method: "POST", body: values, organizationId }), onSuccess: () => { form.reset(); client.invalidateQueries(); } }); const action = useMutation({ mutationFn: ({ id, operation }: { id: string; operation: "confirm" | "cancel" }) => apiRequest(`/replenishments/${id}/${operation}`, { method: "POST", body: {}, organizationId }), onSuccess: () => client.invalidateQueries() }); return <Page title="Replenishments" description="Confirm a proposed replenishment only after reviewing the real source and destination."><form className="panel form-panel" onSubmit={form.handleSubmit((values) => create.mutate(values))}><h2>Create replenishment</h2><ReferenceSelect resource="locations" label="Source location" name="source_location_id" register={form.register} error={form.formState.errors.source_location_id?.message as string} /><ReferenceSelect resource="locations" label="Destination location" name="destination_location_id" register={form.register} error={form.formState.errors.destination_location_id?.message as string} /><ReferenceSelect resource="products" label="Product" name="items.0.product_id" register={form.register} error={form.formState.errors.items?.[0]?.product_id?.message as string} /><Field label="Quantity (thousandths)" error={form.formState.errors.items?.[0]?.quantity_milli?.message as string}><input className={fieldClass} type="number" {...form.register("items.0.quantity_milli")} /></Field><FormError error={create.error} /><SubmitButton pending={create.isPending} label="Create replenishment" /></form><section className="panel"><h2>Replenishment tasks</h2><DataState query={rows} empty="No replenishment tasks">Create a task when a replenishment decision is ready.</DataState>{rows.data?.items.map((row) => <div className="count-row" key={String(row.id)}><span>{String(row.status ?? "draft")}</span><div className="count-actions"><button onClick={() => action.mutate({ id: String(row.id), operation: "confirm" })}>Confirm</button><button onClick={() => action.mutate({ id: String(row.id), operation: "cancel" })}>Cancel</button></div></div>)}</section></Page>; }

export function Audit() { const { organizationId } = useOrganization(); const audit = useQuery({ queryKey: ["audit", organizationId], enabled: Boolean(organizationId), queryFn: () => list<Item>("/audit", organizationId) }); return <Page title="Audit trail" description="Read-only operational history returned by the API."><section className="panel"><DataState query={audit} empty="No audit events">Authorized actions will appear here once records exist.</DataState></section></Page>; }
