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
import { CatalogEditAccessNotice, CatalogEditRetry, editAttemptKey, savedCatalogRecord, useCatalogEditAccess, useCatalogEditRecovery } from "./catalog-edit-recovery";

type Supplier = { id: string; name: string; lead_time_days: number };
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
  const [editing, setEditing] = useState(() => Boolean(client.getQueryData(editAttemptKey(organizationId, "suppliers", supplierID))));
  const access = useCatalogEditAccess(organizationId, "suppliers", supplierID, canWrite);
  const [notice, setNotice] = useState("");
  const supplier = useQuery({ queryKey: ["supplier", organizationId, supplierID], queryFn: ({ signal }) => apiRequest<Supplier>(`/suppliers/${encodeURIComponent(supplierID)}`, { organizationId, signal }), refetchOnWindowFocus: false });
  return <section aria-label={tr("Supplier details")}>
    <h3><Text value="Supplier details" /></h3>
    {supplier.isPending && <p><Text value="Loading supplier details…" /></p>}
    {supplier.isError && <div role="alert"><p>{<ErrorText error={supplier.error} />}</p><button onClick={() => void supplier.refetch()}><Text value="Retry supplier details" /></button></div>}
    {supplier.data && <>
      <p>{supplier.data.name} {" "}<Text value="· lead time" />{" "}{supplier.data.lead_time_days} {" "}<Text value="days" /></p>
      <p><Text value="Changes apply to future planning and new purchase drafts. Existing order snapshots remain unchanged." /></p>
      {access.allowed ? (editing ? <SupplierDetailsEditor organizationId={organizationId} supplier={supplier.data} access={access} onClose={() => setEditing(false)} onSaved={() => { setEditing(false); setNotice("Supplier details saved."); }} onReload={async () => { setEditing(false); setNotice(""); await supplier.refetch(); }} /> : <button type="button" disabled={supplier.isFetching} onClick={() => { setEditing(true); setNotice(""); }}><Text value="Edit supplier details" /></button>) : <CatalogEditAccessNotice access={access} />}
    </>}
    {notice && <p role="status">{tr(notice)}</p>}
  </section>;
}

const resultSchema = savedCatalogRecord.extend({ lead_time_days: z.number().int().safe().min(0).max(365) });

function SupplierDetailsEditor({ organizationId, supplier, access, onClose, onSaved, onReload }: { organizationId: string; supplier: Supplier; access: ReturnType<typeof useCatalogEditAccess>; onClose: () => void; onSaved: () => void; onReload: () => Promise<void> }) {
  const { t: tr } = useI18n();
  const save = useCatalogEditRecovery<Input, Supplier>({
    organizationId, resource: "suppliers", id: supplier.id, record: supplier, canSubmit: access.canSubmit, onDenied: access.onDenied,
    body: (values, original) => ({ name: values.name, lead_time_days: Number(values.lead), expected_name: original.name, expected_lead_time_days: original.lead_time_days }),
    parse: (value, current) => {
      const parsed = resultSchema.safeParse(value);
      return parsed.success && parsed.data.id === supplier.id && parsed.data.organization_id === organizationId && parsed.data.name === current.body.name && parsed.data.lead_time_days === current.body.lead_time_days ? parsed.data : null;
    },
    onConfirmed: onSaved, invalidate: ["suppliers", "supplier-products", "recommendations"],
  });
  const form = useForm<Input>({ resolver: zodResolver(schema), defaultValues: save.attempt?.input ?? { name: save.original.name, lead: String(save.original.lead_time_days) } });
  return <form className="metadata-inline-form" aria-label={tr("Edit supplier details")} noValidate onSubmit={form.handleSubmit(save.submit)}>
    <fieldset className="supplier-terms-fields" disabled={save.locked}>
      <legend><Text value="Supplier identity and lead time" /></legend>
      <Field label={tr("Supplier display name")} error={form.formState.errors.name?.message}><input className={fieldClass} {...form.register("name")} /></Field>
      <Field label={tr("Supplier lead time (days)")} error={form.formState.errors.lead?.message}><input className={fieldClass} type="text" inputMode="numeric" {...form.register("lead")} /></Field>
      <button className="button" disabled={save.locked}>{save.working ? tr("Saving supplier details…") : tr("Save supplier details")}</button>
      <button type="button" onClick={onClose}><Text value="Discard supplier detail edits" /></button>
    </fieldset>
    <CatalogEditRetry uncertain={save.uncertain} retry={save.retry} />
    {save.error && !save.attempt && <div role="alert"><p><ErrorText error={save.error} /></p>{save.canReload && <button type="button" onClick={() => void onReload()}><Text value="Reload latest supplier details" /></button>}</div>}
  </form>;
}
