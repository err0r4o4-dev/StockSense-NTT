import { LiveRefresh } from "../realtime/live-data";
import { ActionDialog, DialogForm, DialogSubmit } from "../../ui/action-dialog";
import { useRetainedRequest } from "../../lib/use-retained-request";
import { Select } from "../../ui/select";
import { useI18n } from "../../i18n/provider";
import { formatDate, formatMoney, formatQuantity } from "../../i18n/core";
import { StatusBadge } from "../../ui/status-badge";
import { Text } from "../../i18n/text";
import { InfoDetails } from "../../ui/info-details";
import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Field, Page, fieldClass, useOrganization } from "../../app";
import { list } from "../../lib/api";
import { ApprovalHistory } from "./approval-history";
import { ApprovalPolicies } from "./approval-policies";
import { CollectionState, MutationError, OrderFacts, Pagination, dateTime, useCollection, useRefreshApprovals, type PurchaseOrder, type TransferOrder } from "./shared";
import { SectionHeader } from "../../ui/operational-primitives";

import { ProductIdentity } from "../products/product-identity";

const decisionSchema = z.object({
  action: z.enum(["approve", "reject", "request-changes"]),
  reason: z.string().trim().max(2000, "Use at most 2000 characters."),
}).superRefine((values, context) => {
  if (values.action === "request-changes" && !values.reason) context.addIssue({ code: z.ZodIssueCode.custom, path: ["reason"], message: "Explain the requested changes." });
});

function DecisionForm({ order, onSuccess }: { order: PurchaseOrder; onSuccess: () => void }) {
  const { t: tr } = useI18n();
  const { organizationId } = useOrganization();
  const refresh = useRefreshApprovals();
  const retained = useRetainedRequest([organizationId, "purchase-decision", order.id]);
  const form = useForm<z.infer<typeof decisionSchema>>({ resolver: zodResolver(decisionSchema), defaultValues: { action: "approve", reason: "" } });
  const mutation = useMutation({
    mutationFn: (values: z.infer<typeof decisionSchema>) => retained.request(`/purchase-orders/${order.id}/${values.action}`, { method: "POST", organizationId, body: { reason: values.reason, version: order.version, step_index: order.approval_step_index } }),
    onSuccess: async () => { onSuccess(); await refresh(); },
  });
  return <DialogForm state={{ dirty: form.formState.isDirty, busy: mutation.isPending || retained.pending || form.formState.isSubmitting, uncertain: retained.uncertain, onDiscard: () => form.reset() }} className="form-panel" data-navigation-dirty={form.formState.isDirty} onSubmit={form.handleSubmit((values) => mutation.mutate(values))}>
    <fieldset disabled={mutation.isPending || retained.locked}><Field label={tr("Decision")}><Select className={fieldClass} {...form.register("action")}><option value="approve"><Text value="Approve current step" /></option><option value="reject"><Text value="Reject order" /></option><option value="request-changes"><Text value="Request changes" /></option></Select></Field>
    <Field label={tr("Decision reason")} error={form.formState.errors.reason?.message}><textarea className={fieldClass} rows={3} maxLength={2000} {...form.register("reason")} /></Field>
    <p className="field-help"><Text value="Add a reason when requesting changes." /></p>
    <InfoDetails summary="About approval decisions"><p><Text value="The role, branch, document version and approval step are checked when saving." /></p></InfoDetails>
    </fieldset><MutationError error={mutation.error} />
    <DialogSubmit className={form.watch("action") === "reject" ? "button button-danger" : "button"} type={retained.locked ? "button" : "submit"} onClick={retained.locked ? () => mutation.mutate(form.getValues()) : undefined} disabled={mutation.isPending || retained.pending}>{mutation.isPending ? tr("Recording…") : retained.locked ? tr("Retry original request") : tr("Record decision")}</DialogSubmit>
  </DialogForm>;
}

function PurchaseOrderApprovalInbox({ canDecide }: { canDecide: boolean }) {
  const { t: tr, locale } = useI18n();
  const [offset, setOffset] = useState(0);
  const [selected, setSelected] = useState<PurchaseOrder | null>(null);
  const [saved, setSaved] = useState(false);
  const [reviewing, setReviewing] = useState(false);
  const orders = useCollection<PurchaseOrder>("purchase-orders", offset, "status=pending_approval");
  return <>
    <section className="panel">
      <SectionHeader title={<Text value="Pending purchase orders" />} description={<Text value="All pending orders in your authorized branches, not only requests assigned to your role." />} actions={<LiveRefresh className="secondary-button" disabled={orders.isFetching} onClick={() => { setSelected(null); void orders.refetch(); }}><Text value="Refresh orders" /></LiveRefresh>} />
      {saved && <p className="success" role="status"><Text value="Decision recorded. Supplier release remains a separate action." /></p>}
      <CollectionState query={orders} empty={tr("No pending purchase orders.")}>{(items) => <ul className="approval-order-list">{items.map((order) => <li key={order.id}>
        <div><h3>{order.supplier_name}</h3><p>{order.location_name} {" "}<Text value="· Version" />{" "}{order.version} {" "}<Text value="· Step" />{" "}{order.approval_step_index + 1} {" "}<Text value="of" />{" "}{order.approval_steps?.length ?? 0}</p><p>{formatMoney(order.total_minor, order.currency, locale)}</p></div>
        <button className="secondary-button" aria-label={tr("Review {p0}", { p0: order.supplier_name })} aria-pressed={selected?.id === order.id} onClick={() => { setSelected(order); setReviewing(true); setSaved(false); }}><Text value="Review order" /></button>
      </li>)}</ul>}</CollectionState>
      {orders.isSuccess && <Pagination label={tr("Pending order pages")} offset={offset} next={orders.data.next_offset} busy={orders.isFetching} onChange={(value) => { setSelected(null); setOffset(value); }} />}
    </section>
    {selected && <ActionDialog title="Review order" size="large" open={reviewing} onOpenChange={setReviewing}><section className="panel approval-review" aria-label={tr("Order review")}>
      <h2><Text value="Review" />{" "}{selected.supplier_name}</h2><OrderFacts order={selected} />
      <h3><Text value="Ordered items" /></h3><ul>{selected.items.map((item) => <li key={item.product_id}><ProductIdentity id={item.product_id} /> · {formatQuantity(item.quantity_milli, locale)} {" "}<Text value="product units ·" />{" "}{formatMoney(item.unit_cost_minor, selected.currency, locale)} {" "}<Text value="per unit" /></li>)}</ul>
      <p><Text value="Current role:" />{" "}<strong>{selected.approval_steps?.[selected.approval_step_index]?.approver_role ? tr(selected.approval_steps[selected.approval_step_index].approver_role) : tr("Not set")}</strong></p>
      <p><Text value="Approval expires:" />{" "}{selected.approval_expires_at ? <time dateTime={selected.approval_expires_at}>{dateTime(selected.approval_expires_at, locale)}</time> : <Text value="Not set" />}</p>
      {canDecide ? <DecisionForm key={`${selected.id}:${selected.version}:${selected.approval_step_index}`} order={selected} onSuccess={() => { setSelected(null); setSaved(true); }} /> : <p><Text value="Your organization role cannot record approval decisions." /></p>}
      <ApprovalHistory key={selected.id} orderId={selected.id} />
    </section></ActionDialog>}
  </>;
}


function TransferDecisionForm({ transfer, onSuccess }: { transfer: TransferOrder; onSuccess: () => void }) {
  const { t: tr } = useI18n();
  const { organizationId } = useOrganization();
  const refresh = useRefreshApprovals();
  const retained = useRetainedRequest([organizationId, "transfer-decision", transfer.id]);
  const form = useForm<z.infer<typeof decisionSchema>>({ resolver: zodResolver(decisionSchema), defaultValues: { action: "approve", reason: "" } });
  const mutation = useMutation({
    mutationFn: (values: z.infer<typeof decisionSchema>) => retained.request(`/transfers/${transfer.id}/${values.action}`, { method: "POST", organizationId, body: { reason: values.reason, version: transfer.version, step_index: transfer.approval_step_index } }),
    onSuccess: async () => { onSuccess(); await refresh(); },
  });
  return <DialogForm state={{ dirty: form.formState.isDirty, busy: mutation.isPending || retained.pending || form.formState.isSubmitting, uncertain: retained.uncertain, onDiscard: () => form.reset() }} className="form-panel" data-navigation-dirty={form.formState.isDirty} onSubmit={form.handleSubmit((values) => mutation.mutate(values))}>
    <fieldset disabled={mutation.isPending || retained.locked}><Field label={tr("Decision")}><Select className={fieldClass} {...form.register("action")}><option value="approve"><Text value="Approve current step" /></option><option value="reject"><Text value="Reject transfer" /></option></Select></Field>
    <Field label={tr("Decision reason")} error={form.formState.errors.reason?.message}><textarea className={fieldClass} rows={3} maxLength={2000} {...form.register("reason")} /></Field>
    <p className="field-help"><Text value="Record the decision for the current approval step." /></p>
    <InfoDetails summary="About approval decisions"><p><Text value="The role, branch, document version and approval step are checked when saving." /></p></InfoDetails>
    </fieldset><MutationError error={mutation.error} />
    <DialogSubmit className={form.watch("action") === "reject" ? "button button-danger" : "button"} type={retained.locked ? "button" : "submit"} onClick={retained.locked ? () => mutation.mutate(form.getValues()) : undefined} disabled={mutation.isPending || retained.pending}>{mutation.isPending ? tr("Recording…") : retained.locked ? tr("Retry original request") : tr("Record decision")}</DialogSubmit>
  </DialogForm>;
}

function TransferApprovalInbox({ canDecide }: { canDecide: boolean }) {
  const { t: tr, locale } = useI18n();
  const [offset, setOffset] = useState(0);
  const [selected, setSelected] = useState<TransferOrder | null>(null);
  const [saved, setSaved] = useState(false);
  const [reviewing, setReviewing] = useState(false);
  const transfers = useCollection<TransferOrder>("transfers", offset, "status=pending_approval");
  return <>
    <section className="panel">
      <SectionHeader title={<Text value="Pending transfers" />} description={<Text value="All pending transfers in your authorized branches awaiting supervisor or manager approval." />} actions={<LiveRefresh className="secondary-button" disabled={transfers.isFetching} onClick={() => { setSelected(null); void transfers.refetch(); }}><Text value="Refresh transfers" /></LiveRefresh>} />
      {saved && <p className="success" role="status"><Text value="Transfer decision recorded." /></p>}
      <CollectionState query={transfers} empty={tr("No pending transfers.")}>{(items) => <ul className="approval-order-list">{items.map((transfer) => <li key={transfer.id}>
        <div><h3>{transfer.source_name?.trim() || tr("Location name unavailable")} → {transfer.destination_name?.trim() || tr("Location name unavailable")}</h3><p><Text value="Version" />{" "}{transfer.version} {" "}<Text value="· Step" />{" "}{transfer.approval_step_index + 1} {" "}<Text value="of" />{" "}{transfer.approval_steps?.length ?? 1} · {transfer.items?.length ?? 0} {" "}<Text value="items" /></p>{transfer.expected_date && <p><Text value="Expected:" />{" "}{formatDate(transfer.expected_date, locale)}</p>}</div>
        <button className="secondary-button" aria-label={tr("Review transfer {p0}", { p0: transfer.id })} aria-pressed={selected?.id === transfer.id} onClick={() => { setSelected(transfer); setReviewing(true); setSaved(false); }}><Text value="Review transfer" /></button>
      </li>)}</ul>}</CollectionState>
      {transfers.isSuccess && <Pagination label={tr("Pending transfer pages")} offset={offset} next={transfers.data.next_offset} busy={transfers.isFetching} onChange={(value) => { setSelected(null); setOffset(value); }} />}
    </section>
    {selected && <ActionDialog title="Review transfer" size="large" open={reviewing} onOpenChange={setReviewing}><section className="panel approval-review" aria-label={tr("Transfer review")}>
      <details><summary>{tr("Technical details")}</summary><p className="resource-id">{tr("Transfer ID")}: {selected.id}</p></details>
      <div className="approval-facts">
        <div><span><Text value="Source" /></span><strong>{selected.source_name?.trim() || tr("Location name unavailable")}</strong></div>
        <div><span><Text value="Destination" /></span><strong>{selected.destination_name?.trim() || tr("Location name unavailable")}</strong></div>
        <div><span><Text value="Status" /></span><StatusBadge value={selected.status} /></div>
        <div><span><Text value="Version" /></span><strong>{selected.version}</strong></div>
      </div>
      <h3><Text value="Transfer items" /></h3><ul>{selected.items.map((item) => <li key={item.product_id}><ProductIdentity id={item.product_id} /> · {formatQuantity(item.quantity_milli, locale)} {" "}{tr("product units")}</li>)}</ul>
      <p><Text value="Current role:" />{" "}<strong>{selected.approval_steps?.[selected.approval_step_index]?.approver_role ? tr(selected.approval_steps[selected.approval_step_index].approver_role) : tr("Not set")}</strong></p>
      <p><Text value="Approval expires:" />{" "}{selected.approval_expires_at ? <time dateTime={selected.approval_expires_at}>{dateTime(selected.approval_expires_at, locale)}</time> : <Text value="Not set" />}</p>
      {canDecide ? <TransferDecisionForm key={`${selected.id}:${selected.version}:${selected.approval_step_index}`} transfer={selected} onSuccess={() => { setSelected(null); setSaved(true); }} /> : <p><Text value="Your organization role cannot record approval decisions." /></p>}
      <ApprovalHistory key={selected.id} transferId={selected.id} />
    </section></ActionDialog>}
  </>;
}

function ApprovalInbox({ canDecide }: { canDecide: boolean }) {
  const [inboxKind, setInboxKind] = useState<"purchase" | "transfer">("purchase");
  return <>
    <div className="approval-inbox-selector" style={{ display: "flex", gap: "0.5rem", marginBottom: "1rem" }}>
      <button type="button" className={inboxKind === "purchase" ? "button" : "secondary-button"} aria-pressed={inboxKind === "purchase"} onClick={() => setInboxKind("purchase")}><Text value="Purchase orders" /></button>
      <button type="button" className={inboxKind === "transfer" ? "button" : "secondary-button"} aria-pressed={inboxKind === "transfer"} onClick={() => setInboxKind("transfer")}><Text value="Transfers" /></button>
    </div>
    {inboxKind === "purchase" ? <PurchaseOrderApprovalInbox canDecide={canDecide} /> : <TransferApprovalInbox canDecide={canDecide} />}
  </>;
}

function OrganizationApprovals({ view }: { view?: string }) {
  const { t: tr } = useI18n();
  const { organizationId } = useOrganization();
  const [localSection, setSection] = useState("inbox");
  const section = view ?? localSection;
  const organizations = useQuery({ queryKey: ["organizations"], queryFn: () => list<{ id: string; role: string }>("/organizations", "") });
  const role = organizations.data?.items.find((organization) => organization.id === organizationId)?.role;
  return <Page title={view ? ({inbox: "Pending approvals", history: "Approval history", policies: "Approval policies"}[view] ?? "Approvals") : tr("Approvals")} description={tr("Review purchase requests, preserve decision history, and configure ordered approval policies.")}>
    {!view && <nav className="approval-sections" aria-label={tr("Approval sections")}>{[["inbox", "Inbox"], ["history", "History"], ["policies", "Policies"]].map(([value, label]) => <button key={value} type="button" aria-pressed={section === value} onClick={() => setSection(value)}>{tr(label)}</button>)}</nav>}
    {section === "inbox" && <ApprovalInbox canDecide={Boolean(role && ["organization_admin", "purchasing_manager", "branch_manager"].includes(role))} />}
    {section === "history" && <section className="panel"><ApprovalHistory /></section>}
    {section === "policies" && <ApprovalPolicies canManage={role === "organization_admin"} />}
  </Page>;
}

export function Approvals({ view }: { view?: string } = {}) {
  const { t: tr } = useI18n();
  const { organizationId } = useOrganization();
  return organizationId ? <OrganizationApprovals key={`${organizationId}:${view}`} view={view} /> : <Page title={view ? ({inbox: "Pending approvals", history: "Approval history", policies: "Approval policies"}[view] ?? "Approvals") : tr("Approvals")} description={tr("Choose an organization to review its approval requests.")}>{null}</Page>;
}
