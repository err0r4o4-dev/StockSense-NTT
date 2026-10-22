import { formatNumber } from "../../i18n/core";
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

export type MaintainedProduct = { id: string; sku: string; name: string; unit: string; safety_stock_milli: number; category_id?: string | null };
const text = (maximum: number) => z.string().trim().min(1, "Enter a value.").refine((value) => [...value].length <= maximum, `Use at most ${maximum} characters.`);
const schema = z.object({ sku: text(80), name: text(200), safety: z.string().max(32, "Use at most 32 digits.").regex(/^\d+$/, "Enter an exact whole integer.").refine((value) => Number(value) <= 1_000_000_000_000, "Use 0 through 1000000000000 thousandths.") });
type Input = z.infer<typeof schema>;

export function ProductMaintenance({ organizationId, productID, canWrite, onSaved }: { organizationId: string; productID: string; canWrite: boolean; onSaved: (product: MaintainedProduct) => void }) {
  return <ProductWorkspace key={`${organizationId}:${productID}`} organizationId={organizationId} productID={productID} canWrite={canWrite} onSaved={onSaved} />;
}

function ProductWorkspace({ organizationId, productID, canWrite, onSaved }: { organizationId: string; productID: string; canWrite: boolean; onSaved: (product: MaintainedProduct) => void }) {
  const { t: tr, locale } = useI18n();
  const client = useQueryClient();
  const [editing, setEditing] = useState(() => Boolean(client.getQueryData(editAttemptKey(organizationId, "products", productID))));
  const access = useCatalogEditAccess(organizationId, "products", productID, canWrite);
  const product = useQuery({ queryKey: ["product", organizationId, productID], queryFn: ({ signal }) => apiRequest<MaintainedProduct>(`/products/${encodeURIComponent(productID)}`, { organizationId, signal }), refetchOnWindowFocus: false });
  return <section className="product-maintenance" aria-label={tr("Product details")}>
    <h3><Text value="Product details and safety stock" /></h3>
    {product.isPending && <p><Text value="Loading product details…" /></p>}
    {product.isError && <div role="alert"><p>{<ErrorText error={product.error} />}</p><button type="button" onClick={() => void product.refetch()}><Text value="Retry product details" /></button></div>}
    {product.data && <>
      <p>{product.data.sku} · {product.data.name}</p>
      <p><Text value="Base unit:" />{" "}{product.data.unit}<Text value=". Safety stock:" />{" "}{formatNumber(product.data.safety_stock_milli, locale)} {" "}<Text value="thousandths." /></p>
      <p><Text value="Editing keeps the product identity, base unit, balances and history. Safety stock affects current planning; changing a SKU changes future catalog lookup, not historical records." /></p>
      {access.allowed ? (editing ? <ProductEditor organizationId={organizationId} product={product.data} access={access} onClose={() => setEditing(false)} onSaved={(updated) => { setEditing(false); onSaved(updated); }} onReload={async () => { setEditing(false); await product.refetch(); }} /> : <button type="button" disabled={product.isFetching} onClick={() => setEditing(true)}><Text value="Edit product details" /></button>) : <CatalogEditAccessNotice access={access} />}
    </>}
  </section>;
}

const resultSchema = savedCatalogRecord.extend({ sku: z.string().min(1), unit: z.string().min(1), safety_stock_milli: z.number().int().safe().min(0).max(1_000_000_000_000), category_id: z.string().uuid().nullable().optional() });

function ProductEditor({ organizationId, product, access, onClose, onSaved, onReload }: { organizationId: string; product: MaintainedProduct; access: ReturnType<typeof useCatalogEditAccess>; onClose: () => void; onSaved: (product: MaintainedProduct) => void; onReload: () => Promise<void> }) {
  const { t: tr } = useI18n();
  const save = useCatalogEditRecovery<Input, MaintainedProduct>({
    organizationId, resource: "products", id: product.id, record: product, canSubmit: access.canSubmit, onDenied: access.onDenied,
    body: (values, original) => ({ sku: values.sku, name: values.name, safety_stock_milli: Number(values.safety), expected_sku: original.sku, expected_name: original.name, expected_safety_stock_milli: original.safety_stock_milli }),
    parse: (value, current) => {
      const parsed = resultSchema.safeParse(value);
      return parsed.success && parsed.data.id === product.id && parsed.data.organization_id === organizationId && parsed.data.unit === current.original.unit && parsed.data.sku === current.body.sku && parsed.data.name === current.body.name && parsed.data.safety_stock_milli === current.body.safety_stock_milli ? parsed.data : null;
    },
    onConfirmed: onSaved, invalidate: ["products", "supplier-products", "inventory", "movements", "forecasts", "risks", "recommendations"],
  });
  const form = useForm<Input>({ resolver: zodResolver(schema), defaultValues: save.attempt?.input ?? { sku: save.original.sku, name: save.original.name, safety: String(save.original.safety_stock_milli) } });
  return <form className="metadata-inline-form" aria-label={tr("Edit product details")} noValidate onSubmit={form.handleSubmit(save.submit)}>
    <fieldset className="product-maintenance-fields" disabled={save.locked}>
      <legend><Text value="Product identity and safety policy" /></legend>
      <Field label={tr("Product SKU")} error={form.formState.errors.sku?.message}><input className={fieldClass} {...form.register("sku")} /></Field>
      <Field label={tr("Product display name")} error={form.formState.errors.name?.message}><input className={fieldClass} {...form.register("name")} /></Field>
      <Field label={tr("Product safety stock (thousandths)")} error={form.formState.errors.safety?.message}><input className={fieldClass} type="text" inputMode="numeric" {...form.register("safety")} /></Field>
      <button className="button" disabled={save.locked}>{save.working ? tr("Saving product details…") : tr("Save product details")}</button>
      <button type="button" onClick={onClose}><Text value="Discard product detail edits" /></button>
    </fieldset>
    <CatalogEditRetry uncertain={save.uncertain} retry={save.retry} />
    {save.error && !save.attempt && <div role="alert"><p><ErrorText error={save.error} /></p>{save.canReload && <button type="button" onClick={() => void onReload()}><Text value="Reload latest product details" /></button>}</div>}
  </form>;
}
