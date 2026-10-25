import { useState, type ReactNode } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { DialogSubmit, useActionDialog, useDialogForm } from "../../ui/action-dialog";
import { Field, fieldClass, useOrganization } from "../../app";
import { useI18n } from "../../i18n/provider";
import { Text } from "../../i18n/text";
import { ErrorText } from "../../i18n/error-text";
import { ApiError, apiRequest } from "../../lib/api";

function CreateForm({ title, action, schema, children, onSuccess }: { title: string; action: string; schema: z.ZodObject<z.ZodRawShape>; children: (register: ReturnType<typeof useForm>["register"], errors: ReturnType<typeof useForm>["formState"]["errors"]) => ReactNode; onSuccess?: () => void }) {
  const { t: tr } = useI18n();
  const dialog = useActionDialog();
  const { organizationId } = useOrganization(); const queryClient = useQueryClient();
  const form = useForm({ resolver: zodResolver(schema), defaultValues: Object.fromEntries(Object.keys(schema.shape).map((name) => [name, ""])) });
  const [attempt, setAttempt] = useState<{ values: Record<string, unknown>; key: string; uncertain?: boolean } | null>(null);
  const mutation = useMutation({ mutationFn: (current: NonNullable<typeof attempt>) => apiRequest(action, { method: "POST", body: current.values, idempotencyKey: current.key, organizationId: action === "/organizations" ? undefined : organizationId }), onSuccess: () => { setAttempt(null); form.reset(); queryClient.invalidateQueries(); dialog.complete("Changes saved."); onSuccess?.(); }, onError: (error, original) => { if (!original.uncertain && error instanceof ApiError && [409, 422].includes(error.status)) setAttempt(null); else setAttempt({ ...original, uncertain: true }); } });
  useDialogForm({ dirty: form.formState.isDirty, busy: mutation.isPending || form.formState.isSubmitting, uncertain: Boolean(attempt) && !mutation.isPending, onDiscard: () => form.reset() });
  return <form id={dialog.formId} data-navigation-dirty={form.formState.isDirty} className="panel form-panel" noValidate onSubmit={form.handleSubmit((values) => { if (attempt || mutation.isPending) return; const current = { values, key: crypto.randomUUID() }; setAttempt(current); mutation.mutate(current); })}><fieldset disabled={Boolean(attempt)}>{children(form.register, form.formState.errors)}</fieldset>{mutation.isError && <p className="form-error" role="alert">{<ErrorText error={(mutation.error as Error)} />}</p>}{attempt && !mutation.isPending && <p role="status"><Text value="The original request is retained. Retry it to confirm the outcome." /></p>}{attempt ? <DialogSubmit type="button" className="button" disabled={mutation.isPending} onClick={() => mutation.mutate(attempt)}>{mutation.isPending ? tr("Saving…") : tr("Retry original request")}</DialogSubmit> : <DialogSubmit className="button" disabled={mutation.isPending}>{title}</DialogSubmit>}</form>;
}


export default function CreateOrganizationForm({ onSuccess }: { onSuccess: () => void }) {
  const { t: tr } = useI18n();
  return <CreateForm title={tr("Create organization")} action="/organizations" onSuccess={onSuccess} schema={z.object({ name: z.string().min(2, "Enter an organization name."), currency: z.string().length(3, "Use a 3-letter currency code.") })}>
    {(register, errors) => <><Field label={tr("Organization name")} error={errors.name?.message as string}><input className={fieldClass} {...register("name")} /></Field><Field label={tr("Currency")} error={errors.currency?.message as string}><input className={fieldClass} placeholder="THB" {...register("currency")} /></Field></>}
  </CreateForm>;
}
