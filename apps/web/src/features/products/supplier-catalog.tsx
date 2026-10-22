import { formatNumber } from "../../i18n/core";
import { ErrorText } from "../../i18n/error-text";
import { useI18n } from "../../i18n/provider";
import { Text } from "../../i18n/text";
import { zodResolver } from "@hookform/resolvers/zod";
import { useIsMutating, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { z } from "zod";
import { DataState, Field, fieldClass, useOrganization } from "../../app";
import { ApiError, apiRequest, list } from "../../lib/api";
import { ReferenceSelect } from "../reference-selects";
import "./supplier-catalog.css";
import { SupplierDetails } from "./supplier-details";

type SupplierTerm = {
  id: string;
  supplier_id: string;
  product_id: string;
  product_name: string;
  sku: string;
  unit_cost_minor: number;
  moq_milli: number;
  pack_milli: number;
};
type TermsPage = { items: SupplierTerm[]; next_offset: number | null };

const integerField = (minimum: number, maximum: number) => z.string().max(32, "Use at most 32 digits.").regex(/^\d+$/, "Enter an exact whole integer.").refine((value) => Number(value) >= minimum && Number(value) <= maximum, `Enter an integer from ${minimum} to ${maximum}.`);
const termsSchema = z.object({
  product_id: z.string().uuid("Choose a saved product."),
  unit_cost_minor: integerField(0, 1_000_000_000),
  moq_milli: integerField(1, 1_000_000_000_000),
  pack_milli: integerField(1, 1_000_000_000_000),
});
type TermsInput = z.infer<typeof termsSchema>;

export function SupplierCatalog() {
  const { organizationId } = useOrganization();
  return <SupplierCatalogWorkspace key={organizationId} organizationId={organizationId} />;
}

function SupplierCatalogWorkspace({ organizationId }: { organizationId: string }) {
  const { t: tr } = useI18n();
  const selection = useForm({ defaultValues: { supplier_id: "" } });
  const supplierID = useWatch({ control: selection.control, name: "supplier_id" });
  const organizations = useQuery({ queryKey: ["organizations"], queryFn: () => list<{ id: string; role?: string }>("/organizations", "") });
  const role = organizations.data?.items.find((organization) => organization.id === organizationId)?.role;
  const canWrite = organizations.isSuccess && (role === "organization_admin" || role === "purchasing_manager");
  return <section className="panel product-metadata supplier-catalog" aria-label={tr("Supplier catalog terms")}>
    <h2><Text value="Supplier catalog terms" /></h2>
    <p><Text value="Save exact purchasing prices and order constraints for a supplier and product. These terms do not change inventory or silently reprice existing orders." /></p>
    {organizations.isPending && <p role="status"><Text value="Checking catalog permissions…" /></p>}
    {organizations.isError && <div role="alert"><p><Text value="Unable to verify catalog permissions." /></p><button onClick={() => void organizations.refetch()}><Text value="Retry catalog permissions" /></button></div>}
    {organizations.isSuccess && !canWrite && <p><Text value="Catalog permission is required to save terms. Saved terms are read-only." /></p>}
    <ReferenceSelect resource="suppliers" label={tr("Catalog supplier")} name="supplier_id" register={selection.register} paginated />
    {supplierID ? <div key={supplierID}><SupplierDetails organizationId={organizationId} supplierID={supplierID} canWrite={canWrite} /><SupplierTerms organizationId={organizationId} supplierID={supplierID} canWrite={canWrite} /></div> : <p><Text value="Choose a supplier to inspect or save its product terms." /></p>}
  </section>;
}

function SupplierTerms({ organizationId, supplierID, canWrite }: { organizationId: string; supplierID: string; canWrite: boolean }) {
  const { t: tr, locale } = useI18n();
  const saving = useIsMutating({ mutationKey: ["supplier-term-save", organizationId, supplierID] }) > 0;
  const [offset, setOffset] = useState(0);
  const [editing, setEditing] = useState<SupplierTerm | null>(null);
  const [notice, setNotice] = useState("");
  const terms = useQuery({
    queryKey: ["supplier-products", organizationId, supplierID, offset],
    queryFn: ({ signal }) => apiRequest<TermsPage>(`/supplier-products?supplier_id=${encodeURIComponent(supplierID)}&limit=20&offset=${offset}`, { organizationId, signal }),
  });
  const movePage = (nextOffset: number) => { setOffset(nextOffset); setEditing(null); setNotice(""); };
  return <div className="metadata-layout">
    <section aria-label={tr("Saved supplier terms")}>
      <h3><Text value="Saved product terms" /></h3>
      <DataState query={terms} empty={tr("No saved terms for this supplier")}>{(items) => <div className="table-wrap" role="region" aria-label={tr("Supplier product terms table")} tabIndex={0}><table>
        <thead><tr><th scope="col"><Text value="Product" /></th><th scope="col"><Text value="SKU" /></th><th scope="col"><Text value="Cost (minor units)" /></th><th scope="col"><Text value="MOQ (thousandths)" /></th><th scope="col"><Text value="Pack (thousandths)" /></th>{canWrite && <th scope="col"><Text value="Actions" /></th>}</tr></thead>
        <tbody>{(items as SupplierTerm[]).map((term) => <tr key={term.product_id}>
          <th scope="row">{term.product_name}</th><td>{term.sku}</td><td>{formatNumber(term.unit_cost_minor, locale)}</td><td>{formatNumber(term.moq_milli, locale)}</td><td>{formatNumber(term.pack_milli, locale)}</td>
          {canWrite && <td><button type="button" disabled={saving} aria-label={tr("Edit terms for {p0}", { p0: term.product_name })} onClick={() => { setEditing(term); setNotice(""); }}><Text value="Edit terms" /></button></td>}
        </tr>)}</tbody>
      </table></div>}</DataState>
      <div className="metadata-pagination" aria-label={tr("Supplier terms pages")}>
        <button type="button" disabled={saving || offset === 0 || terms.isFetching} onClick={() => movePage(Math.max(0, offset - 20))}><Text value="Previous terms page" /></button>
        <button type="button" disabled={saving || terms.isFetching || terms.isError || terms.data?.next_offset == null} onClick={() => movePage(terms.data!.next_offset!)}><Text value="Next terms page" /></button>
      </div>
    </section>
    {canWrite && <section>
      <h3>{editing ? tr("Edit {p0} terms", { p0: editing.product_name }) : tr("Save product terms")}</h3>
      <p><Text value="Saving replaces terms for the selected pair. Quantities are thousandths of the product base unit; cost is integer minor currency units. Purchase submission and release revalidate current terms." /></p>
      {notice && <p role="status">{tr(notice)}</p>}
      <SupplierTermEditor key={editing?.product_id ?? "new"} organizationId={organizationId} supplierID={supplierID} term={editing} disabled={saving} onSaved={() => { setEditing(null); setNotice("Supplier terms saved."); }} />
      {editing && <button type="button" disabled={saving} onClick={() => { setEditing(null); setNotice(""); }}><Text value="Discard term edits" /></button>}
    </section>}
  </div>;
}

function SupplierTermEditor({ organizationId, supplierID, term, disabled, onSaved }: { organizationId: string; supplierID: string; term: SupplierTerm | null; disabled: boolean; onSaved: () => void }) {
  const { t: tr } = useI18n();
  const client = useQueryClient();
  const form = useForm<TermsInput>({ resolver: zodResolver(termsSchema), defaultValues: {
    product_id: term?.product_id ?? "", unit_cost_minor: term ? String(term.unit_cost_minor) : "", moq_milli: term ? String(term.moq_milli) : "", pack_milli: term ? String(term.pack_milli) : "",
  } });
  const save = useMutation({
    mutationKey: ["supplier-term-save", organizationId, supplierID],
    mutationFn: (values: TermsInput) => apiRequest<SupplierTerm>("/supplier-products", { method: "POST", organizationId, body: {
      supplier_id: supplierID, product_id: values.product_id, unit_cost_minor: Number(values.unit_cost_minor), moq_milli: Number(values.moq_milli), pack_milli: Number(values.pack_milli),
    } }),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ["supplier-products", organizationId, supplierID] });
      void client.invalidateQueries({ queryKey: ["recommendations", organizationId] });
      form.reset();
      onSaved();
    },
    onError: (error) => { if (error instanceof ApiError && error.status === 403) void client.invalidateQueries({ queryKey: ["organizations"] }); },
  });
  return <form className="metadata-inline-form" aria-label={tr("Save supplier terms")} noValidate onSubmit={form.handleSubmit((values) => save.mutate(values))}>
    <fieldset className="supplier-terms-fields" disabled={disabled || save.isPending}>
      <legend><Text value="Supplier product terms" /></legend>
      <ReferenceSelect resource="products" label={tr("Catalog product")} name="product_id" register={form.register} error={form.formState.errors.product_id?.message} current={term ? { id: term.product_id, name: term.product_name, sku: term.sku } : undefined} paginated />
      <Field label={tr("Unit cost (minor units)")} error={form.formState.errors.unit_cost_minor?.message}><input className={fieldClass} type="text" inputMode="numeric" {...form.register("unit_cost_minor")} /></Field>
      <Field label={tr("Minimum order (thousandths)")} error={form.formState.errors.moq_milli?.message}><input className={fieldClass} type="text" inputMode="numeric" {...form.register("moq_milli")} /></Field>
      <Field label={tr("Pack multiple (thousandths)")} error={form.formState.errors.pack_milli?.message}><input className={fieldClass} type="text" inputMode="numeric" {...form.register("pack_milli")} /></Field>
      <button className="button" disabled={save.isPending}>{save.isPending ? tr("Saving supplier terms…") : tr("Save supplier terms")}</button>
    </fieldset>
    {save.isError && <p className="form-error" role="alert">{<ErrorText error={save.error} />}</p>}
  </form>;
}
