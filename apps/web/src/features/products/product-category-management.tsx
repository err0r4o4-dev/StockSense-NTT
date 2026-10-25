import { useEffect, useRef, useState } from "react";
import { useIsMutating, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { Field, fieldClass } from "../../app";
import { ErrorText } from "../../i18n/error-text";
import { useI18n } from "../../i18n/provider";
import { Text } from "../../i18n/text";
import { ApiError, apiRequest } from "../../lib/api";
import { useCatalogEditAccess } from "./catalog-edit-recovery";
import { ActionDialog, DialogSubmit, useActionDialog, useDialogForm } from "../../ui/action-dialog";

const nameSchema = z.object({ name: z.string().trim().min(1, "Enter a category name.").max(120) });
const categoryChoice = z.object({ id: z.string().uuid(), name: z.string().min(1).max(120) });
const savedCategory = categoryChoice.extend({ organization_id: z.string().uuid(), created_at: z.string().datetime({ offset: true }), updated_at: z.string().datetime({ offset: true }) });
type Category = z.infer<typeof categoryChoice>;
type Draft = z.infer<typeof nameSchema>;
type Attempt = { operation: "create" | "rename"; category: Category | null; input: Draft; body: Draft; key: string; uncertain: boolean };

export function useCategoryManagement(organizationId: string, canWrite: boolean, readReady: (chosen?: { id: string; name?: string }) => boolean = () => true) {
  const client = useQueryClient();
  const attemptKey = ["catalog-category-attempt", organizationId];
  const mutationKey = ["catalog-category-save", organizationId];
  const access = useCatalogEditAccess(organizationId, "product-categories", "management", canWrite);
  const recovery = useQuery<Attempt | null>({ queryKey: attemptKey, queryFn: () => null, initialData: null, enabled: false, gcTime: Infinity });
  const [selected, setSelected] = useState<Category | null>(() => recovery.data?.category ?? null);
  const [confirmed, setConfirmed] = useState(false);
  const create = useForm<Draft>({ resolver: zodResolver(nameSchema), defaultValues: recovery.data?.operation === "create" ? recovery.data.input : { name: "" } });
  const rename = useForm<Draft>({ resolver: zodResolver(nameSchema), defaultValues: recovery.data?.operation === "rename" ? recovery.data.input : { name: "" } });
  const mounted = useRef(true);
  const inFlight = useRef(false);
  const pending = useIsMutating({ mutationKey, exact: true });
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const clear = (attempt: Attempt) => { if (client.getQueryData<Attempt | null>(attemptKey)?.key === attempt.key) client.setQueryData(attemptKey, null); };
  const retain = (attempt: Attempt) => { if (client.getQueryData<Attempt | null>(attemptKey)?.key === attempt.key) client.setQueryData(attemptKey, { ...attempt, uncertain: true }); };
  const mutation = useMutation({
    mutationKey, retry: false,
    mutationFn: async (attempt: Attempt) => {
      if (!readReady() || !access.canSubmit()) throw new Error("Current category list is unavailable.");
      const endpoint = attempt.operation === "create" ? "/product-categories" : `/product-categories/${encodeURIComponent(attempt.category!.id)}`;
      const parsed = savedCategory.safeParse(await apiRequest<unknown>(endpoint, { method: attempt.operation === "create" ? "POST" : "PATCH", organizationId, body: attempt.body, idempotencyKey: attempt.key }));
      if (!parsed.success || parsed.data.organization_id !== organizationId || parsed.data.name !== attempt.body.name || (attempt.operation === "rename" && parsed.data.id !== attempt.category?.id)) throw new Error("Unconfirmed category management response.");
    },
    onSuccess: (_saved, attempt) => {
      inFlight.current = false;
      if (mounted.current && readReady() && access.canSubmit()) {
        clear(attempt);
        if (attempt.operation === "create") create.reset({ name: "" });
        else { rename.reset({ name: "" }); setSelected(null); }
        setConfirmed(true);
      } else retain(attempt);
      void client.invalidateQueries({ queryKey: ["product-metadata-categories", organizationId] });
      void client.invalidateQueries({ queryKey: ["product-categories", organizationId] });
    },
    onError: (error, attempt) => {
      inFlight.current = false;
      if (error instanceof ApiError && (error.status === 401 || error.status === 403)) access.onDenied();
      const cached = client.getQueryData<Attempt | null>(attemptKey);
      const uncertain = attempt.uncertain || (cached?.key === attempt.key && cached.uncertain);
      const rejected = !uncertain && error instanceof ApiError && ((error.status === 409 && error.code === "conflict") || (error.status === 422 && error.code === "validation_error"));
      if (rejected) clear(attempt); else retain(attempt);
    },
  });
  const send = (attempt: Attempt) => {
    if (!mounted.current || inFlight.current || !readReady() || !access.canSubmit() || client.isMutating({ mutationKey, exact: true }) > 0) return;
    const cached = client.getQueryData<Attempt | null>(attemptKey);
    if (cached && cached.key !== attempt.key) return;
    const current = { ...attempt, uncertain: attempt.uncertain || Boolean(cached?.uncertain) };
    inFlight.current = true;
    client.setQueryData(attemptKey, current);
    mutation.mutate(current);
  };
  const submit = (operation: Attempt["operation"], body: Draft) => {
    if (client.getQueryData(attemptKey) || (operation === "rename" && !selected)) return;
    setConfirmed(false);
    send({ operation, category: operation === "rename" ? { ...selected! } : null, input: { ...(operation === "create" ? create : rename).getValues() }, body: { ...body }, key: crypto.randomUUID(), uncertain: false });
  };
  const working = mutation.isPending || pending > 0;
  return {
    create, rename, selected, confirmed, working, canWrite, access,
    locked: Boolean(recovery.data) || working || !access.allowed,
    attempt: recovery.data, uncertain: Boolean(recovery.data) && !working, error: mutation.error,
    select: (category: Category) => {
      const parsed = categoryChoice.safeParse(category);
      if (!parsed.success || !mounted.current || !readReady(parsed.data) || !access.canSubmit() || client.getQueryData(attemptKey) || client.isMutating({ mutationKey, exact: true }) > 0) return;
      setSelected(parsed.data); rename.reset({ name: parsed.data.name }); setConfirmed(false); mutation.reset();
    },
    clearSelection: () => setSelected(null),
    createSubmit: create.handleSubmit((values) => submit("create", values)),
    renameSubmit: rename.handleSubmit((values) => submit("rename", values)),
    retry: () => { const attempt = client.getQueryData<Attempt | null>(attemptKey); if (attempt) send({ ...attempt, uncertain: true }); },
  };
}

export function CategoryManagementForms({ management, readable = true, placement = "inline" }: { management: ReturnType<typeof useCategoryManagement>; readable?: boolean; placement?: "inline" | "page" }) {
  const { selected, confirmed, working, canWrite, access, attempt, uncertain, error } = management;
  const feedback = <>
    {working && <p role="status"><Text value="Saving category…" /></p>}
    {uncertain && <div><p role="alert"><Text value="The category change is unconfirmed. Retry the same operation before starting another. Recovery remains in this session only; after a reload, inspect saved categories before saving again." /></p><DialogSubmit type="button" className="button" disabled={!access.allowed || working} onClick={management.retry}>{attempt?.operation === "create" ? <Text value="Retry same category creation" /> : <Text value="Retry same category rename" />}</DialogSubmit></div>}
    {!access.allowed && <div><p><Text value="Current catalog permission is required to manage categories." /></p><button type="button" disabled={access.checking} onClick={() => void access.refresh()}><Text value="Refresh category management access" /></button></div>}
    {error && <p className="form-error" role="alert"><ErrorText error={error} /></p>}
  </>;
  if (!readable) return null;
  return <>
    {confirmed && <p className="success" role="status"><Text value="Saved. The server returned the persisted metadata." /></p>}
    {canWrite && <ActionDialog placement={placement} title="Add category" triggerLabel="Add category" initialOpen={management.attempt?.operation === "create"}><CategoryManagementForm management={management} operation="create" />{!selected && feedback}</ActionDialog>}
    {canWrite && selected && <ActionDialog title="Save category name" triggerIcon={false} triggerLabel={uncertain ? "Retry same category rename" : undefined} initialOpen onOpenChange={(open) => { if (!open && !management.attempt) management.clearSelection(); }}><CategoryManagementForm management={management} operation="rename" />{feedback}</ActionDialog>}
    {!canWrite && !access.allowed && feedback}
  </>;
}

function CategoryManagementForm({ management, operation }: { management: ReturnType<typeof useCategoryManagement>; operation: "create" | "rename" }) {
  const { t: tr } = useI18n();
  const { formId } = useActionDialog();
  const form = operation === "create" ? management.create : management.rename;
  useDialogForm({ dirty: form.formState.isDirty, busy: (management.working && management.attempt?.operation === operation) || form.formState.isSubmitting, uncertain: management.uncertain && management.attempt?.operation === operation, onDiscard: () => form.reset(), success: management.confirmed && !management.uncertain, successMessage: "" });
  return <form id={formId} className="metadata-inline-form" aria-label={tr(operation === "create" ? "Add category" : "Save category name")} noValidate onSubmit={operation === "create" ? management.createSubmit : management.renameSubmit}>
    <Field label={tr(operation === "create" ? "New category" : "Rename category")} error={form.formState.errors.name?.message}><input className={fieldClass} disabled={management.locked} {...form.register("name")} /></Field>
    <DialogSubmit className="button" disabled={management.locked}><Text value={operation === "create" ? "Add category" : "Save category name"} /></DialogSubmit>
  </form>;
}
