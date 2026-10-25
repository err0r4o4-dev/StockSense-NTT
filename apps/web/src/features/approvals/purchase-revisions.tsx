import { ActionDialog, DialogForm, DialogSubmit } from "../../ui/action-dialog";
import { useRetainedRequest } from "../../lib/use-retained-request";
import { useI18n } from "../../i18n/provider";
import { Text } from "../../i18n/text";
import { LiveRefresh } from "../realtime/live-data";
import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { useFieldArray, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Field, fieldClass, useOrganization } from "../../app";
import { WorkflowSubmit } from "../workflow-submit";
import { WorkflowCancel } from "../workflow-cancel";
import { PurchaseRelease } from "../purchase-release";
import { StatusBadge } from "../../ui/status-badge";
import { DocumentProgress } from "../../ui/document-progress";
import { ReferenceSelect } from "../reference-selects";
import { CollectionState, MutationError, OrderFacts, Pagination, useCollection, useRefreshApprovals, type PurchaseOrder } from "./shared";
import { SectionHeader } from "../../ui/operational-primitives";

const draftSchema = z.object({
  supplier_id: z.string().uuid("Enter a UUID from a saved resource."), location_id: z.string().uuid("Enter a UUID from a saved resource."),
  expected_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD."),
  items: z.array(z.object({ product_id: z.string().uuid("Enter a saved product UUID."), quantity_milli: z.string()
    .max(32, "Enter a whole number of thousandths from 1 to 1000000000000.")
    .regex(/^\d+$/, "Enter a whole number of thousandths from 1 to 1000000000000.")
    .transform(Number)
    .refine((quantity) => Number.isSafeInteger(quantity) && quantity >= 1 && quantity <= 1_000_000_000_000, "Enter a whole number of thousandths from 1 to 1000000000000.") })).min(1).max(100),
});

function DraftEditor({ order, onSaved }: { order: PurchaseOrder; onSaved: () => void }) {
  const { t: tr } = useI18n();
  const { organizationId } = useOrganization();
  const refresh = useRefreshApprovals();
  const retained = useRetainedRequest([organizationId, "purchase-revision", order.id]);
  const form = useForm<z.input<typeof draftSchema>, unknown, z.output<typeof draftSchema>>({ resolver: zodResolver(draftSchema), defaultValues: {
    supplier_id: order.supplier_id, location_id: order.location_id, expected_date: order.expected_date.slice(0, 10),
    items: order.items.map((item) => ({ product_id: item.product_id, quantity_milli: String(item.quantity_milli) })),
  } });
  const lines = useFieldArray({ control: form.control, name: "items" });
  const mutation = useMutation({
    mutationFn: (values: z.infer<typeof draftSchema>) => retained.request(`/purchase-orders/${order.id}`, { method: "PATCH", organizationId, body: { ...values, version: order.version } }),
    onSuccess: async () => { onSaved(); await refresh(); },
  });
  return <ActionDialog title={"Edit draft"} triggerLabel={"Edit draft"} triggerIcon={false} initialOpen size="large"><DialogForm state={{ dirty: form.formState.isDirty, busy: mutation.isPending || retained.pending || form.formState.isSubmitting, uncertain: retained.uncertain, onDiscard: () => form.reset() }} data-navigation-dirty={form.formState.isDirty} className="form-panel" noValidate onSubmit={form.handleSubmit((values) => mutation.mutate(values))}>
    <fieldset disabled={mutation.isPending || retained.locked}><h3><Text value="Edit draft · Version" />{" "}{order.version}</h3>
    <p><Text value="Every save reprices against current supplier terms on the server. Previous approvals never authorize the changed draft." /></p>
    <ReferenceSelect resource="suppliers" label={tr("Revision supplier")} name="supplier_id" register={form.register} error={form.formState.errors.supplier_id?.message} current={{ id: order.supplier_id, name: order.supplier_name }} paginated />
    <ReferenceSelect resource="locations" label={tr("Revision receiving location")} name="location_id" register={form.register} error={form.formState.errors.location_id?.message} current={{ id: order.location_id, name: order.location_name }} paginated />
    <Field label={tr("Revision expected date")} error={form.formState.errors.expected_date?.message}><input className={fieldClass} type="date" {...form.register("expected_date")} /></Field>
    {lines.fields.map((line, index) => <fieldset className="approval-step" key={line.id}><legend><Text value="Item" />{" "}{index + 1}</legend>
      <ReferenceSelect resource="products" label={tr("Product {p0}", { p0: index + 1 })} name={`items.${index}.product_id`} register={form.register} error={form.formState.errors.items?.[index]?.product_id?.message} paginated current={line.product_id ? { id: line.product_id, name: tr("Saved product") } : undefined} />
      <Field label={tr("Quantity {p0} (thousandths)", { p0: index + 1 })} error={form.formState.errors.items?.[index]?.quantity_milli?.message}><input className={fieldClass} type="text" inputMode="numeric" {...form.register(`items.${index}.quantity_milli`)} /></Field>
      <button type="button" className="secondary-button" disabled={lines.fields.length === 1 || mutation.isPending} onClick={() => lines.remove(index)}><Text value="Remove item" />{" "}{index + 1}</button>
    </fieldset>)}
    <button type="button" className="secondary-button" disabled={lines.fields.length >= 100 || mutation.isPending} onClick={() => lines.append({ product_id: "", quantity_milli: "1000" })}><Text value="Add line item" /></button>
    </fieldset><MutationError error={mutation.error} />
    <DialogSubmit className="button" type={retained.locked ? "button" : "submit"} onClick={retained.locked ? () => mutation.mutate(form.getValues() as never) : undefined} disabled={mutation.isPending || retained.pending}>{mutation.isPending ? tr("Saving…") : retained.locked ? tr("Retry original request") : tr("Save draft revision")}</DialogSubmit>
  </DialogForm></ActionDialog>;
}

function RecallForm({ order, onSaved }: { order: PurchaseOrder; onSaved: () => void }) {
  const { t: tr } = useI18n();
  const { organizationId } = useOrganization();
  const refresh = useRefreshApprovals();
  const retained = useRetainedRequest([organizationId, "purchase-recall", order.id]);
  const form = useForm<{ reason: string }>({ resolver: zodResolver(z.object({ reason: z.string().trim().min(1, "Explain why this order needs revision.").max(2000) })), defaultValues: { reason: "" } });
  const mutation = useMutation({
    mutationFn: (values: { reason: string }) => retained.request(`/purchase-orders/${order.id}/recall`, { method: "POST", organizationId, body: { ...values, version: order.version } }),
    onSuccess: async () => { onSaved(); await refresh(); },
  });
  return <ActionDialog title="Recall to draft" triggerLabel="Recall to draft" triggerIcon={false} initialOpen size="small"><DialogForm state={{ dirty: form.formState.isDirty, busy: mutation.isPending || retained.pending || form.formState.isSubmitting, uncertain: retained.uncertain, onDiscard: () => form.reset() }} data-navigation-dirty={form.formState.isDirty} className="form-panel" onSubmit={form.handleSubmit((values) => mutation.mutate(values))}>
    <fieldset disabled={mutation.isPending || retained.locked}><h3><Text value="Recall to draft" /></h3><p><Text value="Recall invalidates the current approvals and increments the document version. Released orders cannot be recalled." /></p>
    <Field label={tr("Recall reason")} error={form.formState.errors.reason?.message}><textarea className={fieldClass} rows={3} maxLength={2000} {...form.register("reason")} /></Field>
    </fieldset><MutationError error={mutation.error} />
    <DialogSubmit className="button" type={retained.locked ? "button" : "submit"} onClick={retained.locked ? () => mutation.mutate(form.getValues() as never) : undefined} disabled={mutation.isPending || retained.pending}>{mutation.isPending ? tr("Recalling…") : retained.locked ? tr("Retry original request") : tr("Recall to draft")}</DialogSubmit>
  </DialogForm></ActionDialog>;
}

function RevisionWorkspace({ actions }: { actions: boolean }) {
  const { t: tr } = useI18n();
  const [offset, setOffset] = useState(0);
  const [selected, setSelected] = useState<PurchaseOrder | null>(null);
  const [message, setMessage] = useState("");
  const orders = useCollection<PurchaseOrder>("purchase-orders", offset);
  const current = actions ? (orders.isSuccess ? orders.data.items.find((order) => order.id === selected?.id) : undefined) : selected;
  return <section className="panel" aria-label={tr("Purchase revisions")}>
    <SectionHeader title={<Text value="Revise saved orders" />} description={<Text value="Edit drafts or recall unreleased orders for another approval cycle." />} actions={<LiveRefresh className="secondary-button" disabled={orders.isFetching} onClick={() => { setSelected(null); void orders.refetch(); }}><Text value="Reload orders" /></LiveRefresh>} />
    {message && <p className="success" role="status">{tr(message)}</p>}
    <CollectionState query={orders} empty={tr("No saved purchase orders.")}>{(items) => <ul className="approval-order-list">{items.map((order) => <li key={order.id}>
      <div><h3>{order.supplier_name}</h3><p>{order.location_name} · <StatusBadge value={order.status} /> {" "}<Text value="· Version" />{" "}{order.version}</p><p className="resource-id">{order.id}</p></div>
      {(actions || order.status === "draft" || ["pending_approval", "approved", "rejected"].includes(order.status)) && <button className="secondary-button" aria-label={tr("{p0} {p1}", { p0: actions ? "Open document" : order.status === "draft" ? "Edit" : "Recall", p1: order.supplier_name })} onClick={() => { setSelected(order); setMessage(""); }}>{actions ? tr("Open document") : order.status === "draft" ? tr("Edit draft") : tr("Recall order")}</button>}
    </li>)}</ul>}</CollectionState>
    {orders.isSuccess && <Pagination label={tr("Saved order pages")} offset={offset} next={orders.data.next_offset} busy={orders.isFetching} onChange={(value) => { setSelected(null); setOffset(value); }} />}
    {current && <section hidden={actions && orders.isFetching} className="approval-revision" aria-label={tr("Selected revision")}><h2>{current.supplier_name}</h2><DocumentProgress kind="purchase" status={current.status} /><OrderFacts order={current} />
      <button type="button" className="secondary-button" onClick={() => setSelected(null)}><Text value="Close revision" /></button>
      {current.status === "draft" ? <DraftEditor key={`${current.id}:${current.version}`} order={current} onSaved={() => { setSelected(null); setMessage("Draft revision saved. Submit it for a new approval."); }} /> : ["pending_approval", "approved", "rejected"].includes(current.status) ? <RecallForm key={`${current.id}:${current.version}`} order={current} onSaved={() => { setSelected(null); setMessage("Order recalled. Review the new draft before submitting again."); }} /> : null}
      {actions && <div className="document-actions">{current.status === "draft" && <WorkflowSubmit noun="purchase-orders" documentId={current.id} />}{current.status === "approved" && <PurchaseRelease documentId={current.id} />}{["draft", "pending_approval", "approved", "rejected"].includes(current.status) && <WorkflowCancel noun="purchase-orders" documentId={current.id} />}</div>}
    </section>}
  </section>;
}

export function PurchaseRevisions({ actions = false }: { actions?: boolean } = {}) {
  const { organizationId } = useOrganization();
  return organizationId ? <RevisionWorkspace key={organizationId} actions={actions} /> : null;
}
