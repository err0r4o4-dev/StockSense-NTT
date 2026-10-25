import { ErrorText } from "../../i18n/error-text";
import { useI18n } from "../../i18n/provider";
import { Text } from "../../i18n/text";
import { zodResolver } from "@hookform/resolvers/zod";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { Field, fieldClass } from "../../app";
import { apiRequest } from "../../lib/api";
import { CatalogEditAccessNotice, CatalogEditRetry, editAttemptKey, useCatalogEditAccess, useCatalogEditRecovery, type EditAttempt } from "./catalog-edit-recovery";
import { currentCatalogDetailReady, readCatalogDetail, supplierDetailSchema } from "./catalog-detail-contract";
import { ActionDialog, DialogSubmit, useActionDialog, useDialogForm } from "../../ui/action-dialog";

type Supplier = { id: string; name: string; lead_time_days: number; archived_at?: string | null; lifecycle_version?: number };
const schema = z.object({
  name: z.string().trim().min(1, "Enter a supplier name.").refine((value) => [...value].length <= 200, "Use at most 200 characters."),
  lead: z.string().max(32, "Use at most 32 digits.").regex(/^\d+$/, "Enter a whole number of days.").refine((value) => Number(value) <= 365, "Use 0 through 365 days."),
});
type Input = z.infer<typeof schema>;

export function SupplierDetails({ organizationId, supplierID, canWrite }: { organizationId: string; supplierID: string; canWrite: boolean }) {
  return <SupplierWorkspace key={`${organizationId}:${supplierID}`} organizationId={organizationId} supplierID={supplierID} canWrite={canWrite} />;
}

function SupplierWorkspace({ organizationId, supplierID, canWrite }: { organizationId: string; supplierID: string; canWrite: boolean }) {
  const { t: tr } = useI18n();
  const client = useQueryClient();
  const [editorRecord, setEditorRecord] = useState<Supplier | null>(() => client.getQueryData<EditAttempt<Input, Supplier>>(editAttemptKey(organizationId, "suppliers", supplierID))?.original ?? null);
  const access = useCatalogEditAccess(organizationId, "suppliers", supplierID, canWrite);
  const [notice, setNotice] = useState("");
  const supplier = useQuery({
    queryKey: ["supplier", organizationId, supplierID],
    queryFn: ({ signal }) => apiRequest<unknown>(`/suppliers/${encodeURIComponent(supplierID)}`, { organizationId, signal }),
    select: (value) => readCatalogDetail(value, supplierDetailSchema, organizationId, supplierID),
    retry: false, refetchOnWindowFocus: false, refetchOnReconnect: false,
  });
  const busy = supplier.isPending || supplier.fetchStatus !== "idle";
  const readable = supplier.isSuccess && !busy;
  const ready = (activeOnly = false) => currentCatalogDetailReady(client.getQueryState(["supplier", organizationId, supplierID]), supplierDetailSchema, organizationId, supplierID, { activeOnly });
  const writeAccess = { ...access, canSubmit: () => readable && ready() && access.canSubmit(), canStart: () => readable && ready(true) && access.canSubmit() };
  return <section aria-label={tr("Supplier details")}>
    <h3><Text value="Supplier details" /></h3>
    {busy ? <p role="status"><Text value="Loading supplier details…" /></p> : supplier.isError && <div role="alert"><p>{<ErrorText error={supplier.error} />}</p><button type="button" onClick={() => void supplier.refetch()}><Text value="Retry supplier details" /></button></div>}
    {readable && supplier.data && <>
      <p>{supplier.data.name} {" "}<Text value="· lead time" />{" "}{supplier.data.lead_time_days} {" "}<Text value="days" /></p>
      <p><Text value="Changes apply to future planning and new purchase drafts. Existing order snapshots remain unchanged." /></p>
      {supplier.data.archived_at ? <p role="status"><Text value="This catalog record is archived. Restore it before editing." /></p> : access.allowed ? (!editorRecord && <button type="button" onClick={() => { if (writeAccess.canStart()) { setEditorRecord(supplier.data); setNotice(""); } }}><Text value="Edit supplier details" /></button>) : <CatalogEditAccessNotice access={access} />}
    </>}
    {editorRecord && access.allowed && <ActionDialog title="Edit supplier details" triggerLabel="Edit supplier details" triggerIcon={false} initialOpen><SupplierDetailsEditor organizationId={organizationId} supplier={editorRecord} access={writeAccess} concealed={!readable} onSaved={() => { setEditorRecord(null); setNotice("Supplier details saved."); }} onReload={async () => { setEditorRecord(null); setNotice(""); await supplier.refetch(); }} /></ActionDialog>}
    {readable && notice && <p role="status">{tr(notice)}</p>}
  </section>;
}

function SupplierDetailsEditor({ organizationId, supplier, access, concealed, onSaved, onReload }: { organizationId: string; supplier: Supplier; access: ReturnType<typeof useCatalogEditAccess> & { canStart: () => boolean }; concealed: boolean; onSaved: () => void; onReload: () => Promise<void> }) {
  const { formId, close } = useActionDialog();
  const { t: tr } = useI18n();
  const save = useCatalogEditRecovery<Input, Supplier>({
    organizationId, resource: "suppliers", id: supplier.id, record: supplier, canSubmit: access.canSubmit, canStart: access.canStart, onDenied: access.onDenied,
    body: (values, original) => ({ name: values.name, lead_time_days: Number(values.lead), expected_name: original.name, expected_lead_time_days: original.lead_time_days }),
    parse: (value, current) => {
      const parsed = supplierDetailSchema.safeParse(value);
      return parsed.success && parsed.data.id === supplier.id && parsed.data.organization_id === organizationId && parsed.data.name === current.body.name && parsed.data.lead_time_days === current.body.lead_time_days ? parsed.data : null;
    },
    onConfirmed: onSaved, invalidate: ["suppliers", "supplier-products", "recommendations"],
  });
  const form = useForm<Input>({ resolver: zodResolver(schema), defaultValues: save.attempt?.input ?? { name: save.original.name, lead: String(save.original.lead_time_days) } });
  useDialogForm({ dirty: form.formState.isDirty, busy: save.working || form.formState.isSubmitting, uncertain: save.uncertain, onDiscard: () => form.reset({ name: save.original.name, lead: String(save.original.lead_time_days) }) });
  if (concealed) return null;
  return <form id={formId} className="metadata-inline-form" aria-label={tr("Edit supplier details")} noValidate onSubmit={(event) => {
    if (!access.canStart()) { event.preventDefault(); return; }
    void form.handleSubmit(save.submit)(event);
  }}>
    <fieldset className="supplier-terms-fields" disabled={save.locked || !access.canStart()}>
      <legend><Text value="Supplier identity and lead time" /></legend>
      <Field label={tr("Supplier display name")} error={form.formState.errors.name?.message}><input className={fieldClass} {...form.register("name")} /></Field>
      <Field label={tr("Supplier lead time (days)")} error={form.formState.errors.lead?.message}><input className={fieldClass} type="text" inputMode="numeric" {...form.register("lead")} /></Field>
      <DialogSubmit className="button" disabled={save.locked || !access.canStart()}>{save.working ? tr("Saving supplier details…") : tr("Save supplier details")}</DialogSubmit>
    </fieldset>
    <button type="button" disabled={save.locked} onClick={close}><Text value="Discard supplier detail edits" /></button>
    <CatalogEditRetry uncertain={save.uncertain} retry={save.retry} />
    {save.error && !save.attempt && <div role="alert"><p><ErrorText error={save.error} /></p>{save.canReload && <button type="button" onClick={() => void onReload()}><Text value="Reload latest supplier details" /></button>}</div>}
  </form>;
}
