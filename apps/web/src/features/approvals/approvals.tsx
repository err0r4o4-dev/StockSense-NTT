import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Field, Page, fieldClass, useOrganization } from "../../app";
import { apiRequest, list } from "../../lib/api";
import { ApprovalHistory } from "./approval-history";
import { ApprovalPolicies } from "./approval-policies";
import { CollectionState, MutationError, OrderFacts, Pagination, dateTime, useCollection, useRefreshApprovals, type PurchaseOrder, type TransferOrder } from "./shared";

const decisionSchema = z.object({
  action: z.enum(["approve", "reject", "request-changes"]),
  reason: z.string().trim().max(2000, "Use at most 2000 characters."),
}).superRefine((values, context) => {
  if (values.action === "request-changes" && !values.reason) context.addIssue({ code: z.ZodIssueCode.custom, path: ["reason"], message: "Explain the requested changes." });
});

function DecisionForm({ order, onSuccess }: { order: PurchaseOrder; onSuccess: () => void }) {
  const { organizationId } = useOrganization();
  const refresh = useRefreshApprovals();
  const form = useForm<z.infer<typeof decisionSchema>>({ resolver: zodResolver(decisionSchema), defaultValues: { action: "approve", reason: "" } });
  const mutation = useMutation({
    mutationFn: (values: z.infer<typeof decisionSchema>) => apiRequest(`/purchase-orders/${order.id}/${values.action}`, { method: "POST", organizationId, body: { reason: values.reason, version: order.version, step_index: order.approval_step_index } }),
    onSuccess: async () => { onSuccess(); await refresh(); },
  });
  return <form className="form-panel" onSubmit={form.handleSubmit((values) => mutation.mutate(values))}>
    <Field label="Decision"><select className={fieldClass} {...form.register("action")}><option value="approve">Approve current step</option><option value="reject">Reject order</option><option value="request-changes">Request changes</option></select></Field>
    <Field label="Decision reason" error={form.formState.errors.reason?.message}><textarea className={fieldClass} rows={3} maxLength={2000} {...form.register("reason")} /></Field>
    <p className="field-help">A reason is required when requesting changes. The server revalidates role, branch, creator restrictions, expiry, document version and step.</p>
    <MutationError error={mutation.error} />
    <button className="button" disabled={mutation.isPending}>{mutation.isPending ? "Recording…" : "Record decision"}</button>
  </form>;
}

function PurchaseOrderApprovalInbox({ canDecide }: { canDecide: boolean }) {
  const [offset, setOffset] = useState(0);
  const [selected, setSelected] = useState<PurchaseOrder | null>(null);
  const [saved, setSaved] = useState(false);
  const orders = useCollection<PurchaseOrder>("purchase-orders", offset, "status=pending_approval");
  return <>
    <section className="panel">
      <div className="approval-heading"><div><h2>Pending purchase orders</h2><p>All pending orders in your authorized branches, not only requests assigned to your role.</p></div><button className="secondary-button" disabled={orders.isFetching} onClick={() => { setSelected(null); void orders.refetch(); }}>Refresh orders</button></div>
      {saved && <p className="success" role="status">Decision recorded. Supplier release remains a separate action.</p>}
      <CollectionState query={orders} empty="No pending purchase orders.">{(items) => <ul className="approval-order-list">{items.map((order) => <li key={order.id}>
        <div><h3>{order.supplier_name}</h3><p>{order.location_name} · Version {order.version} · Step {order.approval_step_index + 1} of {order.approval_steps?.length ?? 0}</p><p>{order.total_minor.toLocaleString()} {order.currency} minor units</p></div>
        <button className="secondary-button" aria-label={`Review ${order.supplier_name}`} aria-pressed={selected?.id === order.id} onClick={() => { setSelected(order); setSaved(false); }}>Review order</button>
      </li>)}</ul>}</CollectionState>
      {orders.isSuccess && <Pagination label="Pending order pages" offset={offset} next={orders.data.next_offset} busy={orders.isFetching} onChange={(value) => { setSelected(null); setOffset(value); }} />}
    </section>
    {selected && <section className="panel approval-review" aria-label="Order review">
      <h2>Review {selected.supplier_name}</h2><p className="resource-id">Order {selected.id}</p><OrderFacts order={selected} />
      <h3>Ordered items</h3><ul>{selected.items.map((item) => <li className="resource-id" key={item.product_id}>{item.product_id} · {item.quantity_milli.toLocaleString()} thousandths · {item.unit_cost_minor.toLocaleString()} minor units per unit</li>)}</ul>
      <p>Current role: <strong>{selected.approval_steps?.[selected.approval_step_index]?.approver_role.replaceAll("_", " ") ?? "Not set"}</strong></p>
      <p>Approval expires: <time dateTime={selected.approval_expires_at ?? undefined}>{dateTime(selected.approval_expires_at)}</time></p>
      {canDecide ? <DecisionForm key={`${selected.id}:${selected.version}:${selected.approval_step_index}`} order={selected} onSuccess={() => { setSelected(null); setSaved(true); }} /> : <p>Your organization role cannot record approval decisions.</p>}
      <ApprovalHistory key={selected.id} orderId={selected.id} />
    </section>}
  </>;
}


function TransferDecisionForm({ transfer, onSuccess }: { transfer: TransferOrder; onSuccess: () => void }) {
  const { organizationId } = useOrganization();
  const refresh = useRefreshApprovals();
  const form = useForm<z.infer<typeof decisionSchema>>({ resolver: zodResolver(decisionSchema), defaultValues: { action: "approve", reason: "" } });
  const mutation = useMutation({
    mutationFn: (values: z.infer<typeof decisionSchema>) => apiRequest(`/transfers/${transfer.id}/${values.action}`, { method: "POST", organizationId, body: { reason: values.reason, version: transfer.version, step_index: transfer.approval_step_index } }),
    onSuccess: async () => { onSuccess(); await refresh(); },
  });
  return <form className="form-panel" onSubmit={form.handleSubmit((values) => mutation.mutate(values))}>
    <Field label="Decision"><select className={fieldClass} {...form.register("action")}><option value="approve">Approve current step</option><option value="reject">Reject transfer</option></select></Field>
    <Field label="Decision reason" error={form.formState.errors.reason?.message}><textarea className={fieldClass} rows={3} maxLength={2000} {...form.register("reason")} /></Field>
    <p className="field-help">The server revalidates role, branch, creator restrictions, expiry, document version and step.</p>
    <MutationError error={mutation.error} />
    <button className="button" disabled={mutation.isPending}>{mutation.isPending ? "Recording…" : "Record decision"}</button>
  </form>;
}

function TransferApprovalInbox({ canDecide }: { canDecide: boolean }) {
  const [offset, setOffset] = useState(0);
  const [selected, setSelected] = useState<TransferOrder | null>(null);
  const [saved, setSaved] = useState(false);
  const transfers = useCollection<TransferOrder>("transfers", offset, "status=pending_approval");
  return <>
    <section className="panel">
      <div className="approval-heading"><div><h2>Pending transfers</h2><p>All pending transfers in your authorized branches awaiting supervisor or manager approval.</p></div><button className="secondary-button" disabled={transfers.isFetching} onClick={() => { setSelected(null); void transfers.refetch(); }}>Refresh transfers</button></div>
      {saved && <p className="success" role="status">Transfer decision recorded. Approved transfers may now be dispatched.</p>}
      <CollectionState query={transfers} empty="No pending transfers.">{(items) => <ul className="approval-order-list">{items.map((transfer) => <li key={transfer.id}>
        <div><h3>{transfer.source_name ?? transfer.source_location_id} → {transfer.destination_name ?? transfer.destination_location_id}</h3><p>Version {transfer.version} · Step {transfer.approval_step_index + 1} of {transfer.approval_steps?.length ?? 1} · {transfer.items?.length ?? 0} items</p>{transfer.expected_date && <p>Expected: {transfer.expected_date}</p>}</div>
        <button className="secondary-button" aria-label={`Review transfer ${transfer.id}`} aria-pressed={selected?.id === transfer.id} onClick={() => { setSelected(transfer); setSaved(false); }}>Review transfer</button>
      </li>)}</ul>}</CollectionState>
      {transfers.isSuccess && <Pagination label="Pending transfer pages" offset={offset} next={transfers.data.next_offset} busy={transfers.isFetching} onChange={(value) => { setSelected(null); setOffset(value); }} />}
    </section>
    {selected && <section className="panel approval-review" aria-label="Transfer review">
      <h2>Review transfer</h2><p className="resource-id">Transfer {selected.id}</p>
      <div className="approval-facts">
        <div><span>Source</span><strong>{selected.source_name ?? selected.source_location_id}</strong></div>
        <div><span>Destination</span><strong>{selected.destination_name ?? selected.destination_location_id}</strong></div>
        <div><span>Status</span><span className={`status-pill status-${selected.status}`}>{selected.status}</span></div>
        <div><span>Version</span><strong>{selected.version}</strong></div>
      </div>
      <h3>Transfer items</h3><ul>{selected.items.map((item) => <li className="resource-id" key={item.product_id}>{item.product_id} · {item.quantity_milli.toLocaleString()} thousandths</li>)}</ul>
      <p>Current role: <strong>{selected.approval_steps?.[selected.approval_step_index]?.approver_role.replaceAll("_", " ") ?? "Not set"}</strong></p>
      <p>Approval expires: <time dateTime={selected.approval_expires_at ?? undefined}>{dateTime(selected.approval_expires_at)}</time></p>
      {canDecide ? <TransferDecisionForm key={`${selected.id}:${selected.version}:${selected.approval_step_index}`} transfer={selected} onSuccess={() => { setSelected(null); setSaved(true); }} /> : <p>Your organization role cannot record approval decisions.</p>}
      <ApprovalHistory key={selected.id} transferId={selected.id} />
    </section>}
  </>;
}

function ApprovalInbox({ canDecide }: { canDecide: boolean }) {
  const [inboxKind, setInboxKind] = useState<"purchase" | "transfer">("purchase");
  return <>
    <div className="approval-inbox-selector" style={{ display: "flex", gap: "0.5rem", marginBottom: "1rem" }}>
      <button type="button" className={inboxKind === "purchase" ? "button" : "secondary-button"} aria-pressed={inboxKind === "purchase"} onClick={() => setInboxKind("purchase")}>Purchase orders</button>
      <button type="button" className={inboxKind === "transfer" ? "button" : "secondary-button"} aria-pressed={inboxKind === "transfer"} onClick={() => setInboxKind("transfer")}>Transfers</button>
    </div>
    {inboxKind === "purchase" ? <PurchaseOrderApprovalInbox canDecide={canDecide} /> : <TransferApprovalInbox canDecide={canDecide} />}
  </>;
}

function OrganizationApprovals() {
  const { organizationId } = useOrganization();
  const [section, setSection] = useState("inbox");
  const organizations = useQuery({ queryKey: ["organizations"], queryFn: () => list<{ id: string; role: string }>("/organizations", "") });
  const role = organizations.data?.items.find((organization) => organization.id === organizationId)?.role;
  return <Page title="Approvals" description="Review purchase requests, preserve decision history, and configure ordered approval policies.">
    <nav className="approval-sections" aria-label="Approval sections">{[["inbox", "Inbox"], ["history", "History"], ["policies", "Policies"]].map(([value, label]) => <button key={value} type="button" aria-pressed={section === value} onClick={() => setSection(value)}>{label}</button>)}</nav>
    {section === "inbox" && <ApprovalInbox canDecide={Boolean(role && ["organization_admin", "purchasing_manager", "branch_manager"].includes(role))} />}
    {section === "history" && <section className="panel"><ApprovalHistory /></section>}
    {section === "policies" && <ApprovalPolicies canManage={role === "organization_admin"} />}
  </Page>;
}

export function Approvals() {
  const { organizationId } = useOrganization();
  return organizationId ? <OrganizationApprovals key={organizationId} /> : <Page title="Approvals" description="Choose an organization to review its approval requests.">{null}</Page>;
}
