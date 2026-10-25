import { Select } from "../ui/select";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { RotateCcw } from "lucide-react";
import { Field } from "../app";
import { useI18n } from "../i18n/provider";
import { ReferenceSelect } from "./reference-selects";
import { FormActions } from "../ui/operational-primitives";
import { useEffect, useRef, type ReactNode } from "react";

export type InventoryFilter = { search: string; branch_id: string; location_id: string; sort: string };
export const emptyInventoryFilter: InventoryFilter = { search: "", branch_id: "", location_id: "", sort: "sku" };
const choices = z.object({ items: z.array(z.object({ id: z.string().uuid(), organization_id: z.string().uuid().optional(), name: z.string().min(1) }).passthrough()).max(21) });
function validateChoices(value: unknown, organizationId: string) {
  const result = choices.parse(value);
  if (result.items.some((item) => item.organization_id !== undefined && item.organization_id !== organizationId) || new Set(result.items.map((item) => item.id)).size !== result.items.length) throw new Error("Invalid inventory filter choices.");
  return result;
}

export function InventoryFilters({ onApply }: { onApply: (filter: InventoryFilter) => void }) {
  const { t } = useI18n();
  const { register, getValues, reset, setError, clearErrors, formState: { errors } } = useForm<InventoryFilter>({ defaultValues: emptyInventoryFilter });
  const pendingSearch = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const composing = useRef(false);
  useEffect(() => () => clearTimeout(pendingSearch.current), []);

  const cancelSearch = () => { clearTimeout(pendingSearch.current); pendingSearch.current = undefined; };
  const applyFilters = () => {
    cancelSearch();
    if (composing.current) return;
    const value = getValues();
    const search = value.search.trim();
    if (Array.from(search).length > 200) { setError("search", { message: t("Use at most 200 characters for inventory search.") }); return; }
    clearErrors("search");
    onApply({ ...value, search });
  };
  const scheduleSearch = () => {
    cancelSearch();
    if (!composing.current) pendingSearch.current = setTimeout(applyFilters, 350);
  };

  return <form data-navigation-safe className="inventory-filter-form collection-tools" noValidate
    onSubmit={(event) => { event.preventDefault(); applyFilters(); }}
    onChange={(event) => {
      const target = event.target;
      if (!(target instanceof HTMLInputElement || target instanceof HTMLSelectElement)) return;
      const { name } = target;
      if (name === "search") scheduleSearch();
      else if (name === "branch_id" || name === "location_id" || name === "sort") applyFilters();
    }}>
    <div className="collection-search"><Field label="Search stock" error={errors.search?.message}><input type="search" enterKeyHint="search" className="input" placeholder={t("Product name or SKU")} {...register("search")}
      onCompositionStart={() => { composing.current = true; cancelSearch(); }}
      onCompositionEnd={() => { composing.current = false; scheduleSearch(); }}
      onKeyDown={(event) => { if (event.key === "Enter" && (composing.current || event.nativeEvent.isComposing || event.keyCode === 229)) event.preventDefault(); }}
    /></Field></div>
    <ReferenceSelect resource="branches" label={t("Branch (all by default)")} name="branch_id" register={register} paginated validatePage={validateChoices} />
    <ReferenceSelect resource="locations" label={t("Location (all by default)")} name="location_id" register={register} paginated validatePage={validateChoices} />
    <Field label="Sort stock"><Select className="input" {...register("sort")}>
      <option value="sku">{t("SKU")}</option><option value="name">{t("Product name")}</option>
      <option value="available_asc">{t("Available: low to high")}</option><option value="available_desc">{t("Available: high to low")}</option><option value="updated_desc">{t("Recently updated")}</option>
    </Select></Field>
    <FilterFooter help={t("Search updates as you type. Filters apply when selected. Press Enter to search now.")}><button type="button" className="secondary-button" onClick={() => { cancelSearch(); reset(emptyInventoryFilter); onApply(emptyInventoryFilter); }}><RotateCcw size={16} aria-hidden="true" />{t("Clear filters")}</button></FilterFooter>
  </form>;
}

export type LocationHistoryFilter = { branch_id: string; location_id: string; product_id?: string };
const emptyLocationHistoryFilter: LocationHistoryFilter = { branch_id: "", location_id: "", product_id: "" };

export function LocationHistoryFilters({ onApply, includeProduct = false }: { onApply: (filter: LocationHistoryFilter) => void; includeProduct?: boolean }) {
  const { t } = useI18n();
  const { register, getValues, reset } = useForm<LocationHistoryFilter>({ defaultValues: emptyLocationHistoryFilter });
  const applyFilters = () => { const value = getValues(); onApply({ ...value, branch_id: value.branch_id.trim(), location_id: value.location_id.trim(), product_id: value.product_id?.trim() }); };
  return <form data-navigation-safe className="inventory-filter-form collection-tools" noValidate onSubmit={(event) => { event.preventDefault(); applyFilters(); }} onChange={(event) => {
    const target = event.target;
    if (target instanceof HTMLSelectElement && ["branch_id", "location_id", "product_id"].includes(target.name)) applyFilters();
  }}>
    <ReferenceSelect resource="branches" label={t("Branch (all by default)")} name="branch_id" register={register} paginated validatePage={validateChoices} />
    <ReferenceSelect resource="locations" label={t("Location (all by default)")} name="location_id" register={register} paginated validatePage={validateChoices} />
    {includeProduct && <ReferenceSelect resource="products" label={t("Product (all by default)")} name="product_id" register={register} paginated validatePage={validateChoices} />}
    <FilterFooter help={t("Filters apply when selected.")}><button type="button" className="secondary-button" onClick={() => { reset(emptyLocationHistoryFilter); onApply(emptyLocationHistoryFilter); }}><RotateCcw size={16} aria-hidden="true" />{t("Clear filters")}</button></FilterFooter>
  </form>;
}

export function FilterFooter({ children, help, helpId }: { children: ReactNode; help: ReactNode; helpId?: string }) {
  return <div className="collection-footer"><FormActions className="collection-submit">{children}</FormActions><div className="collection-footer-copy"><p id={helpId} className="field-help filter-help collection-help">{help}</p></div></div>;
}
