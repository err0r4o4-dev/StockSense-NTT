import { LiveRefresh } from "../realtime/live-data";
import { ActionDialog, DialogForm, DialogLifecycle, DialogSubmit } from "../../ui/action-dialog";
import { useRetainedRequest } from "../../lib/use-retained-request";
import { Select } from "../../ui/select";
import { useI18n } from "../../i18n/provider";
import { formatMoney, type Locale } from "../../i18n/core";
import { Text } from "../../i18n/text";
import { InfoDetails } from "../../ui/info-details";
import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { useFieldArray, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery } from "@tanstack/react-query";
import { z } from "zod";
import { Field, fieldClass, useOrganization } from "../../app";
import { currencyDecimals, moneyText, scaledToInput } from "../../lib/decimal-input";
import { list } from "../../lib/api";
import { CopyValue, DetailFields, RecordDetails } from "../../ui/table-content";
import { ReferenceSelect } from "../reference-selects";
import { CollectionState, MutationError, Pagination, useCollection, useRefreshApprovals } from "./shared";
import { SectionHeader } from "../../ui/operational-primitives";

const expiryMessage = "Enter a whole number from 1 to 720.";
const policySchema = (currency?: string) => z.object({
  name: z.string().trim().min(1, "Enter a policy name."),
  min_amount_minor: moneyText(currency, 0, 9_000_000_000_000_000),
  branch_id: z.union([z.literal(""), z.string().uuid("Enter a UUID from a saved resource.")]),
  category_id: z.union([z.literal(""), z.string().uuid("Enter a UUID from a saved resource.")]),
  risk_level: z.union([z.literal(""), z.enum(["healthy", "warning", "critical"])]),
  expires_after_hours: z.string().max(32, expiryMessage).regex(/^\d+$/, expiryMessage).transform(Number).refine((value) => Number.isSafeInteger(value) && value >= 1 && value <= 720, expiryMessage),
  require_distinct_approvers: z.boolean(),
  steps: z.array(z.object({ approver_role: z.enum(["branch_manager", "purchasing_manager", "organization_admin"]), allow_self_approval: z.boolean() })).min(1).max(10),
});
type PolicyValues = z.infer<ReturnType<typeof policySchema>>;
type Policy = Omit<PolicyValues, "branch_id" | "category_id" | "risk_level"> & {
  id: string;
  version: number;
  active: boolean;
  branch_id: string | null;
  category_id: string | null;
  risk_level: "healthy" | "warning" | "critical" | null;
  approver_role: PolicyValues["steps"][number]["approver_role"];
  allow_self_approval: boolean;
};
type PolicySelection = { policy: Policy; action: "edit" | "deactivate" | "reactivate" };
const defaultStep = { approver_role: "branch_manager" as const, allow_self_approval: false };
function usePolicyCurrency() {
  const { organizationId } = useOrganization();
  const organizations = useQuery({ queryKey: ["organizations"], queryFn: () => list<{ id: string; currency?: string }>("/organizations", ""), retry: false });
  const candidate = organizations.data?.items.find((item) => item.id === organizationId)?.currency;
  try { if (candidate) { currencyDecimals(candidate); return candidate; } } catch { /* Unknown currency does not define a reliable minor-unit scale. */ }
  return undefined;
}

function PolicyForm({ policy, onSaved, onBusy }: {
  policy?: Policy;
  onSaved: (message: string) => void;
  onCancel: () => void;
  onBusy: (busy: boolean) => void;
}) {
  const { t: tr } = useI18n();
  const { organizationId } = useOrganization();
  const currency = usePolicyCurrency();
  const schema = policySchema(currency);
  const refresh = useRefreshApprovals();
  const form = useForm<z.input<typeof schema>, unknown, PolicyValues>({ resolver: zodResolver(schema), defaultValues: policy ? {
    name: policy.name, min_amount_minor: currency ? scaledToInput(policy.min_amount_minor, currencyDecimals(currency)) : "", branch_id: policy.branch_id ?? "", category_id: policy.category_id ?? "", risk_level: policy.risk_level ?? "",
    expires_after_hours: String(policy.expires_after_hours), require_distinct_approvers: policy.require_distinct_approvers,
    steps: policy.steps?.length ? policy.steps : [{ approver_role: policy.approver_role, allow_self_approval: policy.allow_self_approval }],
  } : { name: "", min_amount_minor: currency ? "0" : "", branch_id: "", category_id: "", risk_level: "", expires_after_hours: "24", require_distinct_approvers: true, steps: [{ ...defaultStep }] } });
  const { formState: { isDirty }, getValues, setValue } = form;
  useEffect(() => {
    if (!currency || isDirty) return;
    if (policy) setValue("min_amount_minor", scaledToInput(policy.min_amount_minor, currencyDecimals(currency)), { shouldDirty: false });
    else if (!getValues("min_amount_minor")) setValue("min_amount_minor", "0", { shouldDirty: false });
  }, [currency, getValues, isDirty, policy, setValue]);
  const retained = useRetainedRequest([organizationId, "policy", policy?.id ?? "create"]);
  const steps = useFieldArray({ control: form.control, name: "steps" });
  const mutation = useMutation({
    mutationFn: (values: PolicyValues) => retained.request(policy ? `/approval-policies/${policy.id}` : "/approval-policies", {
      method: policy ? "PATCH" : "POST", organizationId,
      body: { ...values, branch_id: values.branch_id || null, category_id: values.category_id || null, risk_level: values.risk_level || null, ...(policy ? { version: policy.version } : {}) },
    }),
    retry: false,
    onMutate: () => onBusy(true),
    onSuccess: async () => {
      await refresh();
      if (!policy) form.reset();
      onSaved(policy ? "Approval policy updated. Existing requests keep their approval snapshot." : "Approval policy created.");
    },
    onSettled: () => onBusy(false),
  });
  const errors = form.formState.errors;
  return <DialogForm state={{ dirty: form.formState.isDirty, busy: mutation.isPending || retained.pending || form.formState.isSubmitting, uncertain: retained.uncertain, onDiscard: () => form.reset(), success: mutation.isSuccess }} data-navigation-dirty={form.formState.isDirty} className="form-panel approval-policy-form" noValidate onSubmit={form.handleSubmit((values) => mutation.mutate(values))}>
    {policy && <h3>{tr("Edit {p0}", { p0: policy.name })}</h3>}
    {policy && <p><Text value="Reviewed policy version" />{" "}{policy.version}<Text value=". Changes apply only to future submissions. Editing does not change whether the policy is active." /></p>}
    <p><Text value="Policies are evaluated on submission. The highest matching amount threshold wins; branch-specific rules win equal-threshold ties. Existing requests keep their policy snapshot." /></p>
    <fieldset className="approval-policy-fields" disabled={mutation.isPending || retained.locked}>
    <Field label={tr("Policy name")} error={errors.name?.message}><input className={fieldClass} {...form.register("name")} /></Field>
    <div className="two-col">
      <Field label={tr("Minimum amount ({p0})", { p0: currency ?? tr("Currency unavailable") })} error={errors.min_amount_minor?.message}><input className={fieldClass} type="text" inputMode="decimal" disabled={!currency || retained.locked} {...form.register("min_amount_minor")} /></Field>
      <Field label={tr("Expires after (hours)")} error={errors.expires_after_hours?.message}><input className={fieldClass} type="text" inputMode="numeric" {...form.register("expires_after_hours")} /></Field>
    </div>
    <div className="two-col">
      <ReferenceSelect paginated={true} resource="branches" label={tr("Branch (optional)")} name="branch_id" register={form.register} error={errors.branch_id?.message} current={policy?.branch_id ? { id: policy.branch_id, name: policy.branch_id } : undefined} />
      <ReferenceSelect resource="product-categories" label={tr("Product category (optional)")} name="category_id" register={form.register} error={errors.category_id?.message} current={policy?.category_id ? { id: policy.category_id, name: policy.category_id } : undefined} />
    </div>
    <Field label={tr("Risk condition (optional)")} error={errors.risk_level?.message}>
      <Select className={fieldClass} {...form.register("risk_level")}>
        <option value=""><Text value="Any risk level (no restriction)" /></option>
        <option value="healthy"><Text value="Healthy (routine stock)" /></option>
        <option value="warning"><Text value="Warning (below safety stock)" /></option>
        <option value="critical"><Text value="Critical (projected stockout)" /></option>
      </Select>
    </Field>
    <p className="field-help"><Text value="Leave fields empty to apply a policy across the organization." /></p>
    <InfoDetails summary="About approval rules"><ul><li><Text value="Higher thresholds take priority." /></li><li><Text value="Specific category, risk or branch rules break equal-threshold ties." /></li></ul></InfoDetails>
    <label className="checkbox-field"><input type="checkbox" {...form.register("require_distinct_approvers")} /><Text value="Require different people for each approval step" /></label>
    {steps.fields.map((step, index) => <fieldset className="approval-step" key={step.id}>
      <legend><Text value="Step" />{" "}{index + 1}</legend>
      <Field label={tr("Approver role {p0}", { p0: index + 1 })} error={errors.steps?.[index]?.approver_role?.message}><Select className={fieldClass} {...form.register(`steps.${index}.approver_role`)}>
        <option value="branch_manager"><Text value="Branch manager" /></option><option value="purchasing_manager"><Text value="Purchasing manager" /></option><option value="organization_admin"><Text value="Organization admin" /></option>
      </Select></Field>
      <label className="checkbox-field"><input type="checkbox" {...form.register(`steps.${index}.allow_self_approval`)} /><Text value="Allow the creator to approve step" />{" "}{index + 1}</label>
      <button type="button" className="secondary-button" disabled={steps.fields.length === 1 || mutation.isPending} onClick={() => steps.remove(index)}><Text value="Remove step" />{" "}{index + 1}</button>
    </fieldset>)}
    <button type="button" className="secondary-button" disabled={steps.fields.length >= 10 || mutation.isPending} onClick={() => steps.append({ ...defaultStep })}><Text value="Add approval step" /></button>
    </fieldset>{!currency && <p role="alert">{tr("Set an organization currency before saving approval policies. Currency unavailable.")}</p>}<MutationError error={mutation.error} />
    <DialogSubmit className="button" type={retained.locked ? "button" : "submit"} onClick={retained.locked ? () => mutation.mutate(form.getValues() as never) : undefined} disabled={mutation.isPending || retained.pending || (!currency && !retained.locked)}>{mutation.isPending ? policy ? tr("Saving…") : tr("Creating…") : retained.locked ? tr("Retry original request") : policy ? tr("Save policy changes") : tr("Create approval policy")}</DialogSubmit>
  </DialogForm>;
}

function PolicyStateForm({ selection, onSaved, onBusy }: {
  selection: PolicySelection;
  onSaved: (message: string) => void;
  onCancel: () => void;
  onBusy: (busy: boolean) => void;
}) {
  const { t: tr } = useI18n();
  const { organizationId } = useOrganization();
  const refresh = useRefreshApprovals();
  const { policy, action } = selection;
  const deactivate = action === "deactivate";
  const retained = useRetainedRequest([organizationId, "policy-state", policy.id, action]);
  const mutation = useMutation({
    mutationFn: () => retained.request(`/approval-policies/${policy.id}/${action}`, { method: "POST", organizationId, body: { version: policy.version } }),
    retry: false,
    onMutate: () => onBusy(true),
    onSuccess: async () => {
      await refresh();
      onSaved(deactivate ? "Policy deactivated. Existing requests keep their approval snapshot." : "Policy reactivated. Future submissions can match this policy.");
    },
    onSettled: () => onBusy(false),
  });
  return <section className="panel" aria-label={tr("Policy status confirmation")}><DialogLifecycle dirty={false} busy={mutation.isPending || retained.pending} uncertain={retained.uncertain} />
    <h2>{deactivate ? tr("Deactivate") : tr("Reactivate")} {policy.name}?</h2>
    <p><Text value="Reviewed policy version" />{" "}{policy.version}. {deactivate ? tr("Future submissions require another matching active policy; otherwise submission is blocked.") : tr("Future submissions can match this policy again.")} {" "}<Text value="Already-submitted requests keep their approval snapshot and decision history." /></p>
    <MutationError error={mutation.error} />
    <div className="approval-sections">
      <DialogSubmit type="button" className={deactivate ? "button button-danger" : "button"} disabled={mutation.isPending || retained.pending} onClick={() => mutation.mutate()}>{mutation.isPending ? tr("Saving…") : retained.locked ? tr("Retry original request") : deactivate ? tr("Confirm deactivation") : tr("Confirm reactivation")}</DialogSubmit>
    </div>
  </section>;
}

export function ApprovalPolicies({ canManage }: { canManage: boolean }) {
  const { t: tr, locale } = useI18n();
  const currency = usePolicyCurrency();
  const [offset, setOffset] = useState(0);
  const [selection, setSelection] = useState<PolicySelection | null>(null);
  const [saved, setSaved] = useState("");
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);
  const policies = useCollection<Policy>("approval-policies", offset);
  const onSaved = (message: string) => { setSelection(null); setSaved(message); };
  const select = (policy: Policy, action: PolicySelection["action"]) => { setSaved(""); setSelection({ policy, action }); setEditing(true); };
  return <>
    <section className="panel">
      <SectionHeader title={<Text value="Configured policies" />} actions={<LiveRefresh className="secondary-button" disabled={busy || policies.isFetching} onClick={() => { setSelection(null); setSaved(""); void policies.refetch(); }}><Text value="Refresh policies" /></LiveRefresh>} />
      {saved && <p className="success" role="status">{tr(saved)}</p>}
      <CollectionState query={policies} empty={tr("No approval policies configured.")}>{(items) => <ul className="approval-policy-list">{items.map((policy) => <li key={policy.id}>
        <h3>{policy.name}</h3>
        <p>{policy.active ? tr("Active") : tr("Inactive")} {" "}<Text value="· Policy version" />{" "}{policy.version}</p>
        <p><Text value="From" />{" "}{currency ? formatMoney(policy.min_amount_minor, currency, locale as Locale) : tr("Currency unavailable")} {" "}· {tr("Expires after")} {policy.expires_after_hours} {" "}<Text value="hours ·" />{" "}{policy.require_distinct_approvers ? tr("Distinct approvers") : tr("Repeated approvers allowed")}</p>
        <p>{policy.branch_id ? tr("Branch-specific") : tr("Organization-wide")}{policy.category_id ? ` · ${tr("Category-specific")}` : ""}{policy.risk_level ? ` · ${tr(({ healthy: "Healthy (routine stock)", warning: "Warning (below safety stock)", critical: "Critical (projected stockout)" } as Record<string, string>)[policy.risk_level])}` : ""}</p>
        {(policy.branch_id || policy.category_id) && <RecordDetails title={tr("Technical details")}><DetailFields fields={[...(policy.branch_id ? [["Branch ID", <CopyValue value={policy.branch_id} label="Branch ID" />] as [string, ReactNode]] : []), ...(policy.category_id ? [["Category ID", <CopyValue value={policy.category_id} label="Category ID" />] as [string, ReactNode]] : [])]} /></RecordDetails>}
        <ol>{(policy.steps?.length ? policy.steps : [{ approver_role: policy.approver_role, allow_self_approval: policy.allow_self_approval }]).map((step, index) => <li key={index}>{tr(step.approver_role)} · {step.allow_self_approval ? tr("Creator may approve") : tr("Creator cannot approve")}</li>)}</ol>
        {canManage && <div className="approval-sections">
          <button className="secondary-button" disabled={busy || !Number.isInteger(policy.version)} aria-label={tr("Edit {p0}", { p0: policy.name })} onClick={() => select(policy, "edit")}><Text value="Edit policy" /></button>
          <button className="secondary-button" disabled={busy || !Number.isInteger(policy.version)} aria-label={tr("{p0} {p1}", { p0: policy.active ? "Deactivate" : "Reactivate", p1: policy.name })} onClick={() => select(policy, policy.active ? "deactivate" : "reactivate")}>{policy.active ? tr("Deactivate") : tr("Reactivate")} {" "}<Text value="policy" /></button>
        </div>}
      </li>)}</ul>}</CollectionState>
      {policies.isSuccess && <Pagination label={tr("Policy pages")} offset={offset} next={policies.data.next_offset} onChange={(value) => { setSelection(null); setOffset(value); }} busy={busy || policies.isFetching} />}
    </section>
    {canManage ? <>
      <ActionDialog placement="page" title="Create approval policy" triggerLabel="Create approval policy" size="large"><PolicyForm onSaved={onSaved} onCancel={() => undefined} onBusy={setBusy} /></ActionDialog>
      {selection && <ActionDialog key={`${selection.policy.id}:${selection.policy.version}:${selection.action}`} title={selection.action === "edit" ? "Edit policy" : "Policy status confirmation"} size={selection.action === "edit" ? "large" : "small"} open={editing} onOpenChange={setEditing}>
        {selection.action === "edit" ? <PolicyForm policy={selection.policy} onSaved={onSaved} onCancel={() => setEditing(false)} onBusy={setBusy} /> : <PolicyStateForm selection={selection} onSaved={onSaved} onCancel={() => setEditing(false)} onBusy={setBusy} />}
      </ActionDialog>}
    </> : <p><Text value="Only organization administrators can create approval policies." /></p>}
  </>;
}
