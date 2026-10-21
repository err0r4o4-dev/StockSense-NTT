import { useState } from "react";
import { useFieldArray, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation } from "@tanstack/react-query";
import { z } from "zod";
import { Field, fieldClass, useOrganization } from "../../app";
import { apiRequest } from "../../lib/api";
import { nonnegativeIntegerText } from "../../lib/integer-text";
import { ReferenceSelect } from "../reference-selects";
import { CollectionState, MutationError, Pagination, useCollection, useRefreshApprovals } from "./shared";

const expiryMessage = "Enter a whole number from 1 to 720.";
const policySchema = z.object({
  name: z.string().trim().min(1, "Enter a policy name."),
  min_amount_minor: nonnegativeIntegerText(9_000_000_000_000_000),
  branch_id: z.union([z.literal(""), z.string().uuid()]),
  category_id: z.union([z.literal(""), z.string().uuid()]),
  risk_level: z.union([z.literal(""), z.enum(["healthy", "warning", "critical"])]),
  expires_after_hours: z.string().max(32, expiryMessage).regex(/^\d+$/, expiryMessage).transform(Number).refine((value) => Number.isSafeInteger(value) && value >= 1 && value <= 720, expiryMessage),
  require_distinct_approvers: z.boolean(),
  steps: z.array(z.object({ approver_role: z.enum(["branch_manager", "purchasing_manager", "organization_admin"]), allow_self_approval: z.boolean() })).min(1).max(10),
});
type PolicyValues = z.infer<typeof policySchema>;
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

function PolicyForm({ policy, onSaved, onCancel, onBusy }: {
  policy?: Policy;
  onSaved: (message: string) => void;
  onCancel: () => void;
  onBusy: (busy: boolean) => void;
}) {
  const { organizationId } = useOrganization();
  const refresh = useRefreshApprovals();
  const form = useForm<z.input<typeof policySchema>, unknown, PolicyValues>({ resolver: zodResolver(policySchema), defaultValues: policy ? {
    name: policy.name, min_amount_minor: String(policy.min_amount_minor), branch_id: policy.branch_id ?? "", category_id: policy.category_id ?? "", risk_level: policy.risk_level ?? "",
    expires_after_hours: String(policy.expires_after_hours), require_distinct_approvers: policy.require_distinct_approvers,
    steps: policy.steps?.length ? policy.steps : [{ approver_role: policy.approver_role, allow_self_approval: policy.allow_self_approval }],
  } : { name: "", min_amount_minor: "0", branch_id: "", category_id: "", risk_level: "", expires_after_hours: "24", require_distinct_approvers: true, steps: [{ ...defaultStep }] } });
  const steps = useFieldArray({ control: form.control, name: "steps" });
  const mutation = useMutation({
    mutationFn: (values: PolicyValues) => apiRequest(policy ? `/approval-policies/${policy.id}` : "/approval-policies", {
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
  return <form className="form-panel approval-policy-form" noValidate onSubmit={form.handleSubmit((values) => mutation.mutate(values))}>
    <h2>{policy ? `Edit ${policy.name}` : "Create approval policy"}</h2>
    {policy && <p>Reviewed policy version {policy.version}. Changes apply only to future submissions. Editing does not change whether the policy is active.</p>}
    <p>Policies are evaluated on submission. The highest matching amount threshold wins; branch-specific rules win equal-threshold ties. Existing requests keep their policy snapshot.</p>
    <fieldset className="approval-policy-fields" disabled={mutation.isPending}>
    <Field label="Policy name" error={errors.name?.message}><input className={fieldClass} {...form.register("name")} /></Field>
    <div className="two-col">
      <Field label="Minimum amount (minor units)" error={errors.min_amount_minor?.message}><input className={fieldClass} type="text" inputMode="numeric" {...form.register("min_amount_minor")} /></Field>
      <Field label="Expires after (hours)" error={errors.expires_after_hours?.message}><input className={fieldClass} type="text" inputMode="numeric" {...form.register("expires_after_hours")} /></Field>
    </div>
    <div className="two-col">
      <ReferenceSelect paginated={true} resource="branches" label="Branch (optional)" name="branch_id" register={form.register} error={errors.branch_id?.message} current={policy?.branch_id ? { id: policy.branch_id, name: policy.branch_id } : undefined} />
      <ReferenceSelect resource="product-categories" label="Product category (optional)" name="category_id" register={form.register} error={errors.category_id?.message} current={policy?.category_id ? { id: policy.category_id, name: policy.category_id } : undefined} />
    </div>
    <Field label="Risk condition (optional)" error={errors.risk_level?.message}>
      <select className={fieldClass} {...form.register("risk_level")}>
        <option value="">Any risk level (no restriction)</option>
        <option value="healthy">Healthy (routine stock)</option>
        <option value="warning">Warning (below safety stock)</option>
        <option value="critical">Critical (projected stockout)</option>
      </select>
    </Field>
    <p className="field-help">Leave branch, category, or risk empty for an organization-wide policy matching all products and conditions. The highest threshold wins; category-, risk-, and branch-specific rules win equal-threshold ties.</p>
    <label className="checkbox-field"><input type="checkbox" {...form.register("require_distinct_approvers")} />Require different people for each approval step</label>
    {steps.fields.map((step, index) => <fieldset className="approval-step" key={step.id}>
      <legend>Step {index + 1}</legend>
      <Field label={`Approver role ${index + 1}`} error={errors.steps?.[index]?.approver_role?.message}><select className={fieldClass} {...form.register(`steps.${index}.approver_role`)}>
        <option value="branch_manager">Branch manager</option><option value="purchasing_manager">Purchasing manager</option><option value="organization_admin">Organization admin</option>
      </select></Field>
      <label className="checkbox-field"><input type="checkbox" {...form.register(`steps.${index}.allow_self_approval`)} />Allow the creator to approve step {index + 1}</label>
      <button type="button" className="secondary-button" disabled={steps.fields.length === 1 || mutation.isPending} onClick={() => steps.remove(index)}>Remove step {index + 1}</button>
    </fieldset>)}
    <button type="button" className="secondary-button" disabled={steps.fields.length >= 10 || mutation.isPending} onClick={() => steps.append({ ...defaultStep })}>Add approval step</button>
    <MutationError error={mutation.error} />
    <button className="button" disabled={mutation.isPending}>{mutation.isPending ? policy ? "Saving…" : "Creating…" : policy ? "Save policy changes" : "Create approval policy"}</button>
    {policy && <button type="button" className="secondary-button" onClick={onCancel}>Cancel editing</button>}
    </fieldset>
  </form>;
}

function PolicyStateForm({ selection, onSaved, onCancel, onBusy }: {
  selection: PolicySelection;
  onSaved: (message: string) => void;
  onCancel: () => void;
  onBusy: (busy: boolean) => void;
}) {
  const { organizationId } = useOrganization();
  const refresh = useRefreshApprovals();
  const { policy, action } = selection;
  const deactivate = action === "deactivate";
  const mutation = useMutation({
    mutationFn: () => apiRequest(`/approval-policies/${policy.id}/${action}`, { method: "POST", organizationId, body: { version: policy.version } }),
    retry: false,
    onMutate: () => onBusy(true),
    onSuccess: async () => {
      await refresh();
      onSaved(deactivate ? "Policy deactivated. Existing requests keep their approval snapshot." : "Policy reactivated. Future submissions can match this policy.");
    },
    onSettled: () => onBusy(false),
  });
  return <section className="panel" aria-label="Policy status confirmation">
    <h2>{deactivate ? "Deactivate" : "Reactivate"} {policy.name}?</h2>
    <p>Reviewed policy version {policy.version}. {deactivate ? "Future submissions require another matching active policy; otherwise submission is blocked." : "Future submissions can match this policy again."} Already-submitted requests keep their approval snapshot and decision history.</p>
    <MutationError error={mutation.error} />
    <div className="approval-sections">
      <button className="button" disabled={mutation.isPending} onClick={() => mutation.mutate()}>{mutation.isPending ? "Saving…" : deactivate ? "Confirm deactivation" : "Confirm reactivation"}</button>
      <button className="secondary-button" disabled={mutation.isPending} onClick={onCancel}>Cancel status change</button>
    </div>
  </section>;
}

export function ApprovalPolicies({ canManage }: { canManage: boolean }) {
  const [offset, setOffset] = useState(0);
  const [selection, setSelection] = useState<PolicySelection | null>(null);
  const [saved, setSaved] = useState("");
  const [busy, setBusy] = useState(false);
  const policies = useCollection<Policy>("approval-policies", offset);
  const onSaved = (message: string) => { setSelection(null); setSaved(message); };
  const select = (policy: Policy, action: PolicySelection["action"]) => { setSaved(""); setSelection({ policy, action }); };
  return <>
    <section className="panel">
      <div className="approval-heading"><h2>Configured policies</h2><button className="secondary-button" disabled={busy || policies.isFetching} onClick={() => { setSelection(null); setSaved(""); void policies.refetch(); }}>Refresh policies</button></div>
      {saved && <p className="success" role="status">{saved}</p>}
      <CollectionState query={policies} empty="No approval policies configured.">{(items) => <ul className="approval-policy-list">{items.map((policy) => <li key={policy.id}>
        <h3>{policy.name}</h3>
        <p>{policy.active ? "Active" : "Inactive"} · Policy version {policy.version}</p>
        <p>From {policy.min_amount_minor.toLocaleString()} minor units · {policy.expires_after_hours} hours · {policy.require_distinct_approvers ? "Distinct approvers" : "Repeated approvers allowed"}</p>
        <p className="resource-id">{policy.branch_id ? `Branch ${policy.branch_id}` : "Organization-wide"}{policy.category_id ? ` · Category ${policy.category_id}` : ""}{policy.risk_level ? ` · ${policy.risk_level} risk` : ""}</p>
        <ol>{(policy.steps?.length ? policy.steps : [{ approver_role: policy.approver_role, allow_self_approval: policy.allow_self_approval }]).map((step, index) => <li key={index}>{step.approver_role.replaceAll("_", " ")} · {step.allow_self_approval ? "Creator may approve" : "Creator cannot approve"}</li>)}</ol>
        {canManage && <div className="approval-sections">
          <button className="secondary-button" disabled={busy || !Number.isInteger(policy.version)} aria-label={`Edit ${policy.name}`} onClick={() => select(policy, "edit")}>Edit policy</button>
          <button className="secondary-button" disabled={busy || !Number.isInteger(policy.version)} aria-label={`${policy.active ? "Deactivate" : "Reactivate"} ${policy.name}`} onClick={() => select(policy, policy.active ? "deactivate" : "reactivate")}>{policy.active ? "Deactivate" : "Reactivate"} policy</button>
        </div>}
      </li>)}</ul>}</CollectionState>
      {policies.isSuccess && <Pagination label="Policy pages" offset={offset} next={policies.data.next_offset} onChange={(value) => { setSelection(null); setOffset(value); }} busy={busy || policies.isFetching} />}
    </section>
    {canManage ? selection && selection.action !== "edit" ? <PolicyStateForm key={`${selection.policy.id}:${selection.policy.version}:${selection.action}`} selection={selection} onSaved={onSaved} onCancel={() => setSelection(null)} onBusy={setBusy} /> : <section className="panel"><PolicyForm key={selection ? `${selection.policy.id}:${selection.policy.version}` : "create"} policy={selection?.policy} onSaved={onSaved} onCancel={() => setSelection(null)} onBusy={setBusy} /></section> : <p>Only organization administrators can create approval policies.</p>}
  </>;
}
