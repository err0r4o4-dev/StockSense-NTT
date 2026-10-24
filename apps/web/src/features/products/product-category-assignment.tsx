import { Select } from "../../ui/select";
import { zodResolver } from "@hookform/resolvers/zod";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { Field, fieldClass } from "../../app";
import { ErrorText } from "../../i18n/error-text";
import { useI18n } from "../../i18n/provider";
import { Text } from "../../i18n/text";
import { productDetailSchema } from "./catalog-detail-contract";
import { useCatalogEditAccess, useCatalogEditRecovery } from "./catalog-edit-recovery";
import { ActionDialog, DialogForm, DialogSubmit } from "../../ui/action-dialog";

type Product = { id: string; category_id?: string | null };
const inputSchema = z.object({ category: z.union([z.string().uuid(), z.literal("")]) });
type Input = z.infer<typeof inputSchema>;

export function ProductCategoryAssignment({ organizationId, product, categories, canWrite, busy, readable, choicesReady, startReady }: { organizationId: string; product: Product; categories: { id: string; name: string }[]; canWrite: boolean; busy: boolean; readable: boolean; choicesReady: () => boolean; startReady: () => boolean }) {
  const { t: tr } = useI18n();
  const [reviewedCategory, setReviewedCategory] = useState(product.category_id ?? "");
  const [confirmed, setConfirmed] = useState(false);
  const categoryChanged = reviewedCategory !== (product.category_id ?? "");
  const access = useCatalogEditAccess(organizationId, "product-metadata", product.id, canWrite);
  const canStart = () => !busy && choicesReady() && startReady() && access.canSubmit();
  const save = useCatalogEditRecovery<Input, Product>({
    organizationId, resource: "product-metadata", id: product.id, record: product,
    canSubmit: () => !busy && choicesReady() && access.canSubmit(), onDenied: access.onDenied,
    canStart,
    body: (values) => ({ category_id: values.category || null }),
    parse: (value, attempt) => {
      const parsed = productDetailSchema.safeParse(value);
      return parsed.success && parsed.data.id === product.id && parsed.data.organization_id === organizationId && parsed.data.category_id === attempt.body.category_id ? parsed.data : null;
    },
    onConfirmed: (saved) => { form.reset({ category: saved.category_id ?? "" }); setReviewedCategory(saved.category_id ?? ""); setConfirmed(true); },
    invalidate: ["products", "product-metadata-categories", "risks", "recommendations"],
  });
  const form = useForm<Input>({ resolver: zodResolver(inputSchema), defaultValues: save.attempt?.input ?? { category: reviewedCategory } });
  const locked = save.locked || busy || !access.allowed || !startReady();
  const selectedCategory = save.attempt?.input.category ?? product.category_id;
  const assignmentForm = <DialogForm state={{ dirty: form.formState.isDirty, busy: save.working || form.formState.isSubmitting, uncertain: save.uncertain, onDiscard: () => form.reset(), success: confirmed, successMessage: "" }} className="metadata-inline-form" aria-label={tr("Category assignment")} noValidate onSubmit={(event) => {
      if (!canStart()) { event.preventDefault(); return; }
      void form.handleSubmit((values) => { if (!categoryChanged) { setConfirmed(false); save.submit(values); } })(event);
    }}>
      <Field label={tr("Category")} error={form.formState.errors.category?.message}>
        <Select className={fieldClass} disabled={locked || categoryChanged} {...form.register("category")}>
          <option value=""><Text value="No category" /></option>
          {selectedCategory && !categories.some((item) => item.id === selectedCategory) && <option value={selectedCategory}><Text value="Saved category (not on this page)" /></option>}
          {categories.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
        </Select>
      </Field>
      <DialogSubmit className="button" disabled={locked || categoryChanged}><Text value="Save category" /></DialogSubmit>
    </DialogForm>;
  if (!readable) return null;
  return <section>
    <h3><Text value="Category assignment" /></h3>
    {confirmed && <p className="success" role="status"><Text value="Saved. The server returned the persisted metadata." /></p>}
    {categoryChanged && <div className="metadata-error" role="alert">
      <p><Text value="The saved category changed. Review its latest value before saving; reloading discards this category draft." /></p>
      <button type="button" className="secondary-button" disabled={locked} onClick={() => {
        if (locked) return;
        form.reset({ category: product.category_id ?? "" }); setReviewedCategory(product.category_id ?? ""); setConfirmed(false); save.resetError();
      }}><Text value="Discard draft and reload category" /></button>
    </div>}
    <ActionDialog title="Category assignment" triggerLabel="Assign category" triggerIcon={false} initialOpen={Boolean(save.attempt)}>{assignmentForm}    {save.working && <p role="status"><Text value="Saving category assignment…" /></p>}
    {save.uncertain && <div><p role="alert"><Text value="The category assignment is unconfirmed. Retry the same assignment before changing or discarding. Recovery remains in this session only; after a reload, inspect saved metadata before saving again." /></p><DialogSubmit type="button" className="button" disabled={!access.allowed || busy || save.working} onClick={save.retry}><Text value="Retry same category assignment" /></DialogSubmit></div>}
    {!access.allowed && <div><p><Text value="Current catalog permission is required to assign a category." /></p><button type="button" disabled={access.checking} onClick={() => void access.refresh()}><Text value="Refresh category assignment access" /></button></div>}
    {save.error && <p className="form-error" role="alert"><ErrorText error={save.error} /></p>}</ActionDialog>

  </section>;
}
