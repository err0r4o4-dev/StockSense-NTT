import { Select } from "../../ui/select";
import { DialogSubmit, useActionDialog, useDialogForm } from "../../ui/action-dialog";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm, useWatch } from "react-hook-form";
import { Field, fieldClass, useOrganization } from "../../app";
import { useI18n } from "../../i18n/provider";
import { Text } from "../../i18n/text";
import { ReferenceSelect } from "../reference-selects";
import { readBranchChoicePage } from "./branch-choice-contract";
import { useLocationCreationAccess } from "./location-creation-access";
import { locationCreationDefinitions, type LocationCreationInput, type LocationCreationNoun } from "./location-creation-contract";
import { useLocationCreationRecovery } from "./location-creation-recovery";
import { SectionHeader } from "../../ui/operational-primitives";

export function LocationCreation({ noun }: { noun?: LocationCreationNoun } = {}) {
  const { organizationId } = useOrganization();
  return <CreationWorkspace key={`${organizationId}:${noun}`} organizationId={organizationId} noun={noun} />;
}

function CreationWorkspace({ organizationId, noun }: { organizationId: string; noun?: LocationCreationNoun }) {
  const access = useLocationCreationAccess(organizationId);
  return <>
    {(!access.allowed || access.denied) && <section className="panel"><p role={access.checking ? "status" : undefined}><Text value="Current administrator permission is required to create branches and locations." /></p>
      {access.error && <p role="alert"><Text value="Unable to verify creation permissions." /></p>}
      <button type="button" className="secondary-button" disabled={!organizationId || access.checking} onClick={() => void access.refresh()}><Text value="Refresh branch/location creation access" /></button>
    </section>}
    <div className="two-col">{noun !== "location" && <CreationForm noun="branch" organizationId={organizationId} access={access} />}{noun !== "branch" && <CreationForm noun="location" organizationId={organizationId} access={access} />}</div>
  </>;
}

function CreationForm({ organizationId, noun, access }: { organizationId: string; noun: LocationCreationNoun; access: ReturnType<typeof useLocationCreationAccess> }) {
  const { t: tr } = useI18n();
  const dialog = useActionDialog();
  const definition = locationCreationDefinitions[noun];
  const recovery = useLocationCreationRecovery(organizationId, noun, access, () => { form.reset(definition.blank); dialog.complete("Creation confirmed by the server."); });
  const form = useForm<LocationCreationInput>({ resolver: zodResolver(definition.schema), defaultValues: recovery.attempt?.input ?? definition.blank });
  const branchID = useWatch({ control: form.control, name: "branch_id" });
  const fieldsLocked = recovery.locked || !access.allowed;
  const readable = access.allowed && (!recovery.attempt || recovery.attempt.subject === access.current()?.subject);
  useDialogForm({ dirty: form.formState.isDirty, busy: recovery.working || form.formState.isSubmitting, uncertain: recovery.uncertain, onDiscard: () => form.reset(definition.blank) });
  // Controllers remain mounted while current access is unavailable, preserving retained attempts.
  return <form id={dialog.formId} data-navigation-dirty={form.formState.isDirty} className="panel form-panel" aria-label={tr(definition.title)} hidden={!readable && !recovery.attempt} noValidate onSubmit={form.handleSubmit(recovery.submit)}>
    {!dialog.formId && <SectionHeader title={tr(definition.title)} />}
    {readable && (noun === "branch" ? <>
      <Field label={tr("Branch name")} error={form.formState.errors.name?.message}><input className={fieldClass} {...form.register("name")} disabled={fieldsLocked} /></Field>
      <Field label={tr("Branch code")} error={form.formState.errors.code?.message}><input className={fieldClass} {...form.register("code")} disabled={fieldsLocked} /></Field>
    </> : <>
      <ReferenceSelect resource="branches" label={tr("Branch")} name="branch_id" register={form.register} error={form.formState.errors.branch_id?.message} paginated validatePage={readBranchChoicePage} disabled={fieldsLocked} current={recovery.attempt ? { id: recovery.attempt.input.branch_id } : undefined} />
      <Field label={tr("Location name")} error={form.formState.errors.name?.message}><input className={fieldClass} {...form.register("name")} disabled={fieldsLocked} /></Field>
      <Field label={tr("Kind (shelf, backroom, warehouse)")} error={form.formState.errors.kind?.message}><Select className={fieldClass} {...form.register("kind")} disabled={fieldsLocked}><option value=""><Text value="Choose a location kind" /></option>{["shelf", "backroom", "warehouse"].map((kind) => <option key={kind} value={kind}>{tr(kind)}</option>)}</Select></Field>
    </>)}
    {recovery.working && <p role="status"><Text value="Saving branch/location. Wait for confirmation before creating another." /></p>}
    {recovery.uncertain && <div><p role="alert"><Text value="The creation outcome is unconfirmed. Retry the same request before changing the draft. Recovery remains in this session only; after a reload, inspect saved branches and locations before creating another." /></p><DialogSubmit type="button" className="button" disabled={!recovery.retryAllowed || recovery.working} onClick={recovery.retry}>{tr(definition.retry)}</DialogSubmit></div>}
    {!recovery.attempt && <DialogSubmit className="button" disabled={fieldsLocked || (noun === "location" && (!branchID || !access.canSubmit(branchID)))}>{tr(definition.title)}</DialogSubmit>}
    {recovery.rejected && <p role="alert"><Text value="The server rejected this creation. Correct the draft before trying again." /></p>}
    {recovery.confirmed && <p role="status"><Text value="Creation confirmed by the server." /></p>}
  </form>;
}
