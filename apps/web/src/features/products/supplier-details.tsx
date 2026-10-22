import { ErrorText } from "../../i18n/error-text";
import { useI18n } from "../../i18n/provider";
import { Text } from "../../i18n/text";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { Field, fieldClass } from "../../app";
import { ApiError, apiRequest } from "../../lib/api";

type Supplier = { id: string; name: string; lead_time_days: number };
const schema = z.object({
  name: z.string().trim().min(1, "Enter a supplier name.").refine((value) => [...value].length <= 200, "Use at most 200 characters."),
  lead: z.string().max(32, "Use at most 32 digits.").regex(/^\d+$/, "Enter a whole number of days.").refine((value) => Number(value) <= 365, "Use 0 through 365 days."),
});
type Input = z.infer<typeof schema>;

export function SupplierDetails({ organizationId, supplierID, canWrite }: { organizationId: string; supplierID: string; canWrite: boolean }) {
  const { t: tr } = useI18n();
  const [editing, setEditing] = useState(false);
  const [notice, setNotice] = useState("");
  const supplier = useQuery({ queryKey: ["supplier", organizationId, supplierID], queryFn: ({ signal }) => apiRequest<Supplier>(`/suppliers/${encodeURIComponent(supplierID)}`, { organizationId, signal }), refetchOnWindowFocus: false });
  return <section aria-label={tr("Supplier details")}>
    <h3><Text value="Supplier details" /></h3>
    {supplier.isPending && <p><Text value="Loading supplier details…" /></p>}
    {supplier.isError && <div role="alert"><p>{<ErrorText error={supplier.error} />}</p><button onClick={() => void supplier.refetch()}><Text value="Retry supplier details" /></button></div>}
    {supplier.data && <>
      <p>{supplier.data.name} {" "}<Text value="· lead time" />{" "}{supplier.data.lead_time_days} {" "}<Text value="days" /></p>
      <p><Text value="Changes apply to future planning and new purchase drafts. Existing order snapshots remain unchanged." /></p>
      {canWrite && (editing ? <SupplierDetailsEditor organizationId={organizationId} supplier={supplier.data} onClose={() => setEditing(false)} onSaved={() => { setEditing(false); setNotice("Supplier details saved."); }} onReload={async () => { setEditing(false); setNotice(""); await supplier.refetch(); }} /> : <button type="button" disabled={supplier.isFetching} onClick={() => { setEditing(true); setNotice(""); }}><Text value="Edit supplier details" /></button>)}
    </>}
    {notice && <p role="status">{tr(notice)}</p>}
  </section>;
}

function SupplierDetailsEditor({ organizationId, supplier, onClose, onSaved, onReload }: { organizationId: string; supplier: Supplier; onClose: () => void; onSaved: () => void; onReload: () => Promise<void> }) {
  const { t: tr } = useI18n();
  const client = useQueryClient();
  const [original] = useState(supplier);
  const form = useForm<Input>({ resolver: zodResolver(schema), defaultValues: { name: original.name, lead: String(original.lead_time_days) } });
  const save = useMutation({
    mutationFn: (values: Input) => apiRequest<Supplier>(`/suppliers/${encodeURIComponent(original.id)}`, { method: "PATCH", organizationId, body: { name: values.name, lead_time_days: Number(values.lead), expected_name: original.name, expected_lead_time_days: original.lead_time_days } }),
    onSuccess: (updated) => {
      client.setQueryData(["supplier", organizationId, original.id], updated);
      for (const resource of ["suppliers", "supplier-products", "recommendations"]) void client.invalidateQueries({ queryKey: [resource, organizationId] });
      onSaved();
    },
    onError: (error) => { if (error instanceof ApiError && error.status === 403) void client.invalidateQueries({ queryKey: ["organizations"] }); },
  });
  return <form className="metadata-inline-form" aria-label={tr("Edit supplier details")} noValidate onSubmit={form.handleSubmit((values) => save.mutate(values))}>
    <fieldset className="supplier-terms-fields" disabled={save.isPending}>
      <legend><Text value="Supplier identity and lead time" /></legend>
      <Field label={tr("Supplier display name")} error={form.formState.errors.name?.message}><input className={fieldClass} {...form.register("name")} /></Field>
      <Field label={tr("Supplier lead time (days)")} error={form.formState.errors.lead?.message}><input className={fieldClass} type="text" inputMode="numeric" {...form.register("lead")} /></Field>
      <button className="button" disabled={save.isPending}>{save.isPending ? tr("Saving supplier details…") : tr("Save supplier details")}</button>
      <button type="button" onClick={onClose}><Text value="Discard supplier detail edits" /></button>
    </fieldset>
    {save.isError && <div role="alert"><p>{<ErrorText error={save.error} />}</p>{save.error instanceof ApiError && save.error.status === 409 && <button type="button" onClick={() => void onReload()}><Text value="Reload latest supplier details" /></button>}</div>}
  </form>;
}
