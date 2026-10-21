import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { useFieldArray, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Field, fieldClass, useOrganization } from "../../app";
import { apiRequest } from "../../lib/api";
import { ReferenceSelect } from "../reference-selects";
import { CollectionState, MutationError, OrderFacts, Pagination, useCollection, useRefreshApprovals, type PurchaseOrder } from "./shared";

const draftSchema = z.object({
  supplier_id: z.string().uuid(), location_id: z.string().uuid(),
  expected_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD."),
  items: z.array(z.object({ product_id: z.string().uuid("Enter a saved product UUID."), quantity_milli: z.string()
    .max(32, "Enter a whole number of thousandths from 1 to 1000000000000.")
    .regex(/^\d+$/, "Enter a whole number of thousandths from 1 to 1000000000000.")
    .transform(Number)
    .refine((quantity) => Number.isSafeInteger(quantity) && quantity >= 1 && quantity <= 1_000_000_000_000, "Enter a whole number of thousandths from 1 to 1000000000000.") })).min(1).max(100),
});

function DraftEditor({ order, onSaved }: { order: PurchaseOrder; onSaved: () => void }) {
  const { organizationId } = useOrganization();
  const refresh = useRefreshApprovals();
  const form = useForm<z.input<typeof draftSchema>, unknown, z.output<typeof draftSchema>>({ resolver: zodResolver(draftSchema), defaultValues: {
    supplier_id: order.supplier_id, location_id: order.location_id, expected_date: order.expected_date.slice(0, 10),
    items: order.items.map((item) => ({ product_id: item.product_id, quantity_milli: String(item.quantity_milli) })),
  } });
  const lines = useFieldArray({ control: form.control, name: "items" });
  const mutation = useMutation({
    mutationFn: (values: z.infer<typeof draftSchema>) => apiRequest(`/purchase-orders/${order.id}`, { method: "PATCH", organizationId, body: { ...values, version: order.version } }),
    onSuccess: async () => { onSaved(); await refresh(); },
  });
  return <form className="form-panel" noValidate onSubmit={form.handleSubmit((values) => mutation.mutate(values))}>
    <h3>Edit draft · Version {order.version}</h3>
    <p>Every save reprices against current supplier terms on the server. Previous approvals never authorize the changed draft.</p>
    <ReferenceSelect resource="suppliers" label="Revision supplier" name="supplier_id" register={form.register} error={form.formState.errors.supplier_id?.message} current={{ id: order.supplier_id, name: order.supplier_name }} />
    <ReferenceSelect resource="locations" label="Revision receiving location" name="location_id" register={form.register} error={form.formState.errors.location_id?.message} current={{ id: order.location_id, name: order.location_name }} />
    <Field label="Revision expected date" error={form.formState.errors.expected_date?.message}><input className={fieldClass} type="date" {...form.register("expected_date")} /></Field>
    {lines.fields.map((line, index) => <fieldset className="approval-step" key={line.id}><legend>Item {index + 1}</legend>
      <Field label={`Product ID ${index + 1}`} error={form.formState.errors.items?.[index]?.product_id?.message}><input className={fieldClass} {...form.register(`items.${index}.product_id`)} /></Field>
      <Field label={`Quantity ${index + 1} (thousandths)`} error={form.formState.errors.items?.[index]?.quantity_milli?.message}><input className={fieldClass} type="text" inputMode="numeric" {...form.register(`items.${index}.quantity_milli`)} /></Field>
      <button type="button" className="secondary-button" disabled={lines.fields.length === 1 || mutation.isPending} onClick={() => lines.remove(index)}>Remove item {index + 1}</button>
    </fieldset>)}
    <button type="button" className="secondary-button" disabled={lines.fields.length >= 100 || mutation.isPending} onClick={() => lines.append({ product_id: "", quantity_milli: "1000" })}>Add line item</button>
    <MutationError error={mutation.error} />
    <button className="button" disabled={mutation.isPending}>{mutation.isPending ? "Saving…" : "Save draft revision"}</button>
  </form>;
}

function RecallForm({ order, onSaved }: { order: PurchaseOrder; onSaved: () => void }) {
  const { organizationId } = useOrganization();
  const refresh = useRefreshApprovals();
  const form = useForm<{ reason: string }>({ resolver: zodResolver(z.object({ reason: z.string().trim().min(1, "Explain why this order needs revision.").max(2000) })), defaultValues: { reason: "" } });
  const mutation = useMutation({
    mutationFn: (values: { reason: string }) => apiRequest(`/purchase-orders/${order.id}/recall`, { method: "POST", organizationId, body: { ...values, version: order.version } }),
    onSuccess: async () => { onSaved(); await refresh(); },
  });
  return <form className="form-panel" onSubmit={form.handleSubmit((values) => mutation.mutate(values))}>
    <h3>Recall to draft</h3><p>Recall invalidates the current approvals and increments the document version. Released orders cannot be recalled.</p>
    <Field label="Recall reason" error={form.formState.errors.reason?.message}><textarea className={fieldClass} rows={3} maxLength={2000} {...form.register("reason")} /></Field>
    <MutationError error={mutation.error} />
    <button className="button" disabled={mutation.isPending}>{mutation.isPending ? "Recalling…" : "Recall to draft"}</button>
  </form>;
}

function RevisionWorkspace() {
  const [offset, setOffset] = useState(0);
  const [selected, setSelected] = useState<PurchaseOrder | null>(null);
  const [message, setMessage] = useState("");
  const orders = useCollection<PurchaseOrder>("purchase-orders", offset);
  return <section className="panel" aria-label="Purchase revisions">
    <div className="approval-heading"><div><h2>Revise saved orders</h2><p>Edit drafts or recall unreleased orders for another approval cycle.</p></div><button className="secondary-button" disabled={orders.isFetching} onClick={() => { setSelected(null); void orders.refetch(); }}>Reload orders</button></div>
    {message && <p className="success" role="status">{message}</p>}
    <CollectionState query={orders} empty="No saved purchase orders.">{(items) => <ul className="approval-order-list">{items.map((order) => <li key={order.id}>
      <div><h3>{order.supplier_name}</h3><p>{order.location_name} · {order.status.replaceAll("_", " ")} · Version {order.version}</p><p className="resource-id">{order.id}</p></div>
      {(order.status === "draft" || ["pending_approval", "approved", "rejected"].includes(order.status)) && <button className="secondary-button" aria-label={`${order.status === "draft" ? "Edit" : "Recall"} ${order.supplier_name}`} onClick={() => { setSelected(order); setMessage(""); }}>{order.status === "draft" ? "Edit draft" : "Recall order"}</button>}
    </li>)}</ul>}</CollectionState>
    {orders.isSuccess && <Pagination label="Saved order pages" offset={offset} next={orders.data.next_offset} busy={orders.isFetching} onChange={(value) => { setSelected(null); setOffset(value); }} />}
    {selected && <section className="approval-revision" aria-label="Selected revision"><h2>{selected.supplier_name}</h2><OrderFacts order={selected} />
      <button type="button" className="secondary-button" onClick={() => setSelected(null)}>Close revision</button>
      {selected.status === "draft" ? <DraftEditor key={`${selected.id}:${selected.version}`} order={selected} onSaved={() => { setSelected(null); setMessage("Draft revision saved. Submit it for a new approval."); }} /> : <RecallForm key={`${selected.id}:${selected.version}`} order={selected} onSaved={() => { setSelected(null); setMessage("Order recalled. Review the new draft before submitting again."); }} />}
    </section>}
  </section>;
}

export function PurchaseRevisions() {
  const { organizationId } = useOrganization();
  return organizationId ? <RevisionWorkspace key={organizationId} /> : null;
}
