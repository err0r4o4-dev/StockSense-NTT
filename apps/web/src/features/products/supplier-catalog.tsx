import { LiveRefresh } from "../realtime/live-data";
import { formatMoney, formatQuantity } from "../../i18n/core";
import { ErrorText } from "../../i18n/error-text";
import { useI18n } from "../../i18n/provider";
import { Text } from "../../i18n/text";
import { zodResolver } from "@hookform/resolvers/zod";
import { useIsMutating, useQuery, useQueryClient } from "@tanstack/react-query";
import { useId, useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { z } from "zod";
import { Field, fieldClass, useOrganization } from "../../app";
import { list } from "../../lib/api";
import { currencyDecimals, moneyText, quantityText, scaledToInput } from "../../lib/decimal-input";
import { ReferenceSelect } from "../reference-selects";
import "./supplier-catalog.css";
import { SupplierDetails } from "./supplier-details";
import { useSupplierTermAttempt, useSupplierTermsRecovery } from "./supplier-term-recovery";
import { supplierTermsMaximumOffset, supplierTermsPageSize, type SupplierTerm } from "./supplier-terms-contract";
import { useSupplierTermsRead, supplierTermsReadKey } from "./supplier-terms-read";
import { SupplierChoiceSelect } from "./supplier-choice-select";
import { productDetailSchema } from "./catalog-detail-contract";
import { useSupplierTermEligibility } from "./supplier-term-eligibility";
import { ActionDialog, DialogSubmit, useActionDialog, useDialogForm } from "../../ui/action-dialog";
import { PaginationBar, SectionHeader } from "../../ui/operational-primitives";
import { FilterFooter } from "../inventory-filters";
import { RotateCcw } from "lucide-react";
import { useLiveSearch } from "../../lib/use-live-search";

const termsSchema = (currency?: string) => z.object({
  product_id: z.string().uuid("Choose a saved product."),
  unit_cost_minor: z.string().refine((value) => moneyText(currency).safeParse(value).success, "Enter an exact amount within the supported range."),
  moq_milli: z.string().refine((value) => quantityText(1, 1_000_000_000_000).safeParse(value).success, "Enter an exact amount within the supported range."),
  pack_milli: z.string().refine((value) => quantityText(1, 1_000_000_000_000).safeParse(value).success, "Enter an exact amount within the supported range."),
});
function readProductChoicePage(value: unknown, organizationId: string) {
  const result = z.object({ items: z.array(productDetailSchema).max(21) }).safeParse(value);
  if (!result.success || result.data.items.some((item) => item.organization_id !== organizationId) || new Set(result.data.items.map((item) => item.id)).size !== result.data.items.length) throw new Error("Invalid product choices.");
  return result.data;
}
type TermsInput = z.infer<ReturnType<typeof termsSchema>>;

function usableCurrency(value: unknown): string | undefined {
  if (typeof value !== "string" || !value) return undefined;
  try { currencyDecimals(value); return value; } catch { return undefined; }
}

export function SupplierCatalog({ detailsOnly = false, selectedSupplierID }: { detailsOnly?: boolean; selectedSupplierID?: string } = {}) {
  const { organizationId } = useOrganization();
  return <SupplierCatalogWorkspace key={organizationId} organizationId={organizationId} detailsOnly={detailsOnly} selectedSupplierID={selectedSupplierID} />;
}

function SupplierCatalogWorkspace({ organizationId, detailsOnly, selectedSupplierID }: { organizationId: string; detailsOnly: boolean; selectedSupplierID?: string }) {
  const { t: tr } = useI18n();
  const [search, setSearch] = useState("");
  const [draftSearch, setDraftSearch] = useState("");
  const [searchError, setSearchError] = useState(false);
  const searchID = useId();
  const liveSearch = useLiveSearch(() => {
    const term = draftSearch.trim();
    if (Array.from(term).length > 200) { setSearchError(true); return; }
    setSearchError(false); setSearch(term);
  });
  const selection = useForm({ defaultValues: { supplier_id: "" } });
  const choiceID = useWatch({ control: selection.control, name: "supplier_id" });
  const supplierID = selectedSupplierID ?? choiceID;
  const organizations = useQuery({ queryKey: ["organizations"], queryFn: () => list<{ id: string; role?: string; currency?: string }>("/organizations", "") });
  const membership = organizations.data?.items.find((organization) => organization.id === organizationId);
  const role = membership?.role;
  const currency = usableCurrency(membership?.currency);
  const canWrite = organizations.isSuccess && (role === "organization_admin" || role === "purchasing_manager");
  return <section className="panel product-metadata supplier-catalog" aria-label={tr(detailsOnly ? "Supplier details" : "Supplier catalog terms")}>
    <SectionHeader title={<Text value={detailsOnly ? "Supplier details" : "Supplier catalog terms"} />} description={!detailsOnly ? <Text value="Save supplier prices and order constraints." /> : undefined} />
    {organizations.isPending && <p role="status"><Text value="Checking catalog permissions…" /></p>}
    {organizations.isError && <div role="alert"><p><Text value="Unable to verify catalog permissions." /></p><button onClick={() => void organizations.refetch()}><Text value="Retry catalog permissions" /></button></div>}
    {organizations.isSuccess && !canWrite && <p><Text value="Catalog permission is required to save terms. Saved terms are read-only." /></p>}
    {selectedSupplierID === undefined && <><form data-navigation-safe className="inventory-filter-form catalog-directory-search collection-tools" noValidate onSubmit={(event) => {
      event.preventDefault();
      liveSearch.apply();
    }}>
      <div className="collection-search"><Field label={tr("Find a catalog supplier")} error={searchError ? tr("Use at most 200 characters for supplier search.") : undefined}>
        <input id={searchID} className="input" type="search" value={draftSearch} aria-invalid={searchError} aria-describedby={`${searchID}-help`} {...liveSearch.inputProps} onChange={(event) => { setDraftSearch(event.target.value); setSearchError(false); liveSearch.schedule(); }} />
      </Field></div>
      <FilterFooter help={tr("Search updates as you type. Filters apply when selected. Press Enter to search now.")} helpId={`${searchID}-help`}><button type="button" className="secondary-button" disabled={!search && !draftSearch} onClick={() => { liveSearch.cancel(); setSearch(""); setDraftSearch(""); setSearchError(false); }}><RotateCcw size={16} aria-hidden="true" /><Text value="Clear filters" /></button></FilterFooter>
    </form>
    {search && <p aria-live="polite">{tr("Search results for “{p0}”", { p0: search })}</p>}
    <SupplierChoiceSelect organizationId={organizationId} search={search} register={selection.register} /></>}
    {supplierID ? <div key={supplierID}><SupplierDetails organizationId={organizationId} supplierID={supplierID} canWrite={canWrite} />{!detailsOnly && <SupplierTerms organizationId={organizationId} supplierID={supplierID} canWrite={canWrite} currency={currency} />}</div> : <p><Text value="Choose a supplier to inspect or save its product terms." /></p>}
  </section>;
}

function SupplierTerms({ organizationId, supplierID, canWrite, currency }: { organizationId: string; supplierID: string; canWrite: boolean; currency?: string }) {
  const { t: tr, locale } = useI18n();
  const client = useQueryClient();
  const pending = useIsMutating({ mutationKey: ["supplier-term-save", organizationId, supplierID] }) > 0;
  const attempt = useSupplierTermAttempt(organizationId, supplierID);
  const saving = pending || Boolean(attempt.data);
  const [offset, setOffset] = useState(0);
  const [editing, setEditing] = useState<SupplierTerm | null>(null);
  const [termsOpen, setTermsOpen] = useState(Boolean(attempt.data));
  const [notice, setNotice] = useState("");
  const terms = useSupplierTermsRead(organizationId, supplierID, offset);
  const { data, busy, denied } = terms;
  const writeLocked = () => Boolean(client.getQueryData(["supplier-term-attempt", organizationId, supplierID])) || client.isMutating({ mutationKey: ["supplier-term-save", organizationId, supplierID] }) > 0;
  const movePage = (nextOffset: number) => { if (!writeLocked() && terms.ready() && nextOffset >= 0 && nextOffset <= supplierTermsMaximumOffset) { setOffset(nextOffset); setEditing(null); setNotice(""); } };
  const refresh = () => {
    movePage(0);
    if (!writeLocked() && terms.ready()) void client.invalidateQueries({ queryKey: supplierTermsReadKey(organizationId, supplierID, 0), exact: true, refetchType: "all" });
  };
  return <div className="metadata-layout">
    <section aria-label={tr("Saved supplier terms")}>
      <SectionHeader level={3} title={<Text value="Saved product terms" />} />
      <LiveRefresh type="button" className="secondary-button" disabled={saving || !data} onClick={refresh}><Text value="Refresh saved supplier terms" /></LiveRefresh>
      {busy ? <p role="status"><Text value="Loading saved supplier terms…" /></p> : !data ? <div role="alert" className="form-error"><p>{tr(denied ? "Permission required" : "Unable to load this data")}</p><button type="button" className="secondary-button" onClick={() => void terms.retry()}><Text value="Retry saved supplier terms" /></button></div>
        : !data!.items.length ? <p><Text value="No saved terms for this supplier" /></p> : <div className="table-wrap" role="region" aria-label={tr("Supplier product terms table")} tabIndex={0}><table>
        <thead><tr><th scope="col"><Text value="Product" /></th><th scope="col"><Text value="SKU" /></th><th scope="col">{tr("Cost ({p0} per unit)", { p0: currency ?? tr("Currency unavailable") })}</th><th scope="col"><Text value="MOQ" /></th><th scope="col"><Text value="Pack" /></th>{canWrite && <th scope="col"><Text value="Actions" /></th>}</tr></thead>
        <tbody>{data!.items.map((term) => <tr key={term.product_id}>
          <th scope="row">{term.product_name}</th><td>{term.sku}</td><td>{currency ? formatMoney(term.unit_cost_minor, currency, locale) : tr("Currency unavailable")}</td><td>{formatQuantity(term.moq_milli, locale)}</td><td>{formatQuantity(term.pack_milli, locale)}</td>
          {canWrite && <td><button type="button" disabled={saving} aria-label={tr("Edit terms for {p0}", { p0: term.product_name })} onClick={() => { if (!writeLocked() && terms.ready(term)) { setEditing(term); setTermsOpen(true); setNotice(""); } }}><Text value="Edit terms" /></button></td>}
        </tr>)}</tbody>
      </table></div>}
      <PaginationBar label={tr("Supplier terms pages")} page={Math.floor(offset / supplierTermsPageSize) + 1} previousDisabled={saving || offset === 0 || !data} nextDisabled={saving || data?.next_offset == null || offset >= supplierTermsMaximumOffset} onPrevious={() => movePage(Math.max(0, offset - supplierTermsPageSize))} onNext={() => { const next = terms.snapshot()?.next_offset; if (next != null) movePage(next); }} previousLabel={<Text value="Previous terms page" />} nextLabel={<Text value="Next terms page" />} pageLabel={<Text value="Page" />} />
      {offset >= supplierTermsMaximumOffset && <p><Text value="The server offset limit is reached. Refresh the directory to return to the first page." /></p>}
    </section>
    {canWrite && <section hidden={!data}>
      <p><Text value="Enter quantities in product units and costs in the organization currency. Purchase submission and release revalidate current terms." /></p>
      {!currency && <p role="alert"><Text value="Set an organization currency before saving supplier terms." /></p>}
      {notice && <p role="status">{tr(notice)}</p>}
      <ActionDialog title={editing ? tr("Edit {p0} terms", { p0: editing.product_name }) : "Save product terms"} triggerLabel={editing ? "Edit supplier terms" : "Add supplier terms"} triggerIcon={!editing} open={termsOpen} onOpenChange={setTermsOpen}>
        <SupplierTermEditor key={editing?.product_id ?? "new"} organizationId={organizationId} supplierID={supplierID} term={editing} currency={currency} canWrite={canWrite} readReady={terms.ready} onSaved={() => { setEditing(null); setNotice("Supplier terms saved."); }} />
      </ActionDialog>
      {editing && <button type="button" disabled={saving || !data} onClick={() => { if (!writeLocked() && terms.ready()) { setEditing(null); setNotice(""); } }}><Text value="Discard term edits" /></button>}
    </section>}
  </div>;
}

function SupplierTermEditor({ organizationId, supplierID, term, currency, canWrite, readReady, onSaved }: { organizationId: string; supplierID: string; term: SupplierTerm | null; currency?: string; canWrite: boolean; readReady: () => boolean; onSaved: () => void }) {
  const { t: tr } = useI18n();
  const { formId, complete } = useActionDialog();
  const attempt = useSupplierTermAttempt(organizationId, supplierID);
  const currentTerm = attempt.data?.term ?? term;
  const form = useForm<TermsInput>({ resolver: zodResolver(termsSchema(currency)), defaultValues: {
    ...(attempt.data?.input ?? { product_id: currentTerm?.product_id ?? "", unit_cost_minor: currentTerm && currency ? scaledToInput(currentTerm.unit_cost_minor, currencyDecimals(currency)) : "", moq_milli: currentTerm ? scaledToInput(currentTerm.moq_milli) : "", pack_milli: currentTerm ? scaledToInput(currentTerm.pack_milli) : "" }),
  } });
  const productID = useWatch({ control: form.control, name: "product_id" });
  const eligibility = useSupplierTermEligibility(organizationId, supplierID, productID);
  const recovery = useSupplierTermsRecovery({ organizationId, supplierID, term, canWrite, readReady, canStart: eligibility.ready, onConfirmed: () => { form.reset({ product_id: "", unit_cost_minor: "", moq_milli: "", pack_milli: "" }); onSaved(); complete(""); } });
  const currentProduct = currentTerm ? { id: currentTerm.product_id, name: currentTerm.product_name, sku: currentTerm.sku } : recovery.attempt ? { id: recovery.attempt.body.product_id } : undefined;
  const fieldsLocked = recovery.locked || !recovery.allowed || !readReady() || !currency;
  useDialogForm({ dirty: form.formState.isDirty, busy: recovery.working || form.formState.isSubmitting, uncertain: recovery.uncertain, onDiscard: () => form.reset() });
  return <form id={formId} className="metadata-inline-form" aria-label={tr("Save supplier terms")} noValidate onSubmit={(event) => {
    // Do not let async input validation turn an ineligible submit into a new
    // command when details recover before its continuation runs.
    const selected = form.getValues("product_id");
    if (!eligibility.supplierActive() || (selected && !eligibility.ready(selected))) { event.preventDefault(); return; }
    void form.handleSubmit((values) => recovery.submit(values, {
      unit_cost_minor: moneyText(currency).parse(values.unit_cost_minor),
      moq_milli: quantityText(1, 1_000_000_000_000).parse(values.moq_milli),
      pack_milli: quantityText(1, 1_000_000_000_000).parse(values.pack_milli),
    }))(event);
  }}>
    <fieldset className="supplier-terms-fields">
      <legend><Text value="Supplier product terms" /></legend>
      <ReferenceSelect resource="products" label={tr("Catalog product")} name="product_id" register={form.register} error={form.formState.errors.product_id?.message} current={currentProduct} paginated validatePage={readProductChoicePage} disabled={fieldsLocked} />
      <Field label={tr("Unit cost ({p0} per product unit)", { p0: currency ?? tr("Currency unavailable") })} error={form.formState.errors.unit_cost_minor?.message}><input className={fieldClass} type="text" inputMode="decimal" {...form.register("unit_cost_minor")} disabled={fieldsLocked} /></Field>
      <Field label={tr("Minimum order (product units)")} error={form.formState.errors.moq_milli?.message}><input className={fieldClass} type="text" inputMode="decimal" {...form.register("moq_milli")} disabled={fieldsLocked} /></Field>
      <Field label={tr("Pack multiple (product units)")} error={form.formState.errors.pack_milli?.message}><input className={fieldClass} type="text" inputMode="decimal" {...form.register("pack_milli")} disabled={fieldsLocked} /></Field>
      <DialogSubmit className="button" disabled={fieldsLocked || !eligibility.supplierActive() || Boolean(productID && !eligibility.ready(productID))}>{recovery.working ? tr("Saving supplier terms…") : tr("Save supplier terms")}</DialogSubmit>
    </fieldset>
    {!currency && <p role="alert"><Text value="Set an organization currency before saving supplier terms." /></p>}
    {!recovery.attempt && !eligibility.ready(productID) && <p className="field-help"><Text value="New supplier terms require an active supplier and product." /></p>}
    {productID && (eligibility.product.busy ? <p role="status"><Text value="Loading product details…" /></p> : !eligibility.product.visible && <div role="alert"><p><Text value="Unable to load this data" /></p><button type="button" onClick={() => void eligibility.product.retry()}><Text value="Retry product details" /></button></div>)}
    {recovery.working && <p role="status"><Text value="Saving supplier terms…" /></p>}
    {recovery.uncertain && <div><p role="alert"><Text value="The supplier terms update is unconfirmed. Retry the same terms before changing or discarding. Recovery remains in this session only; after a reload, inspect saved terms before saving again." /></p><DialogSubmit type="button" className="button" disabled={!recovery.allowed || recovery.working || !readReady()} onClick={recovery.retry}><Text value="Retry same supplier terms" /></DialogSubmit></div>}
    {(!recovery.allowed || recovery.denied) && <div><p role={recovery.checking ? "status" : undefined}><Text value="Current catalog permission is required to save supplier terms." /></p><button type="button" className="secondary-button" disabled={recovery.checking} onClick={() => void recovery.refreshAccess()}><Text value="Refresh supplier terms access" /></button></div>}
    {recovery.error && <p className="form-error" role="alert"><ErrorText error={recovery.error} /></p>}
  </form>;
}
