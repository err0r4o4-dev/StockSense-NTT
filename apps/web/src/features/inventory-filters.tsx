import { Select } from "../ui/select";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { Search, RotateCcw } from "lucide-react";
import { Field } from "../app";
import { useI18n } from "../i18n/provider";
import { ReferenceSelect } from "./reference-selects";
import { FormActions } from "../ui/operational-primitives";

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
  const { register, handleSubmit, reset, setError, formState: { errors } } = useForm<InventoryFilter>({ defaultValues: emptyInventoryFilter });
  return <form data-navigation-safe className="inventory-filter-form" noValidate onSubmit={handleSubmit((value) => {
    const search = value.search.trim();
    if (Array.from(search).length > 200) { setError("search", { message: t("Use at most 200 characters for inventory search.") }); return; }
    onApply({ ...value, search });
  })}>
    <Field label="Search stock" error={errors.search?.message}><input type="search" className="input" placeholder={t("Product name or SKU")} {...register("search")} /></Field>
    <ReferenceSelect resource="branches" label={t("Branch (all by default)")} name="branch_id" register={register} paginated validatePage={validateChoices} />
    <ReferenceSelect resource="locations" label={t("Location (all by default)")} name="location_id" register={register} paginated validatePage={validateChoices} />
    <Field label="Sort stock"><Select className="input" {...register("sort")}>
      <option value="sku">{t("SKU")}</option><option value="name">{t("Product name")}</option>
      <option value="available_asc">{t("Available: low to high")}</option><option value="available_desc">{t("Available: high to low")}</option><option value="updated_desc">{t("Recently updated")}</option>
    </Select></Field>
    <FormActions><button type="submit" className="button"><Search size={17} aria-hidden="true" />{t("Apply filters")}</button><button type="button" className="secondary-button" onClick={() => { reset(emptyInventoryFilter); onApply(emptyInventoryFilter); }}><RotateCcw size={16} aria-hidden="true" />{t("Clear filters")}</button></FormActions>
    <p className="field-help filter-help">{t("Press Enter or Search to apply all filters.")}</p>
  </form>;
}

export type LocationHistoryFilter = { branch_id: string; location_id: string; product_id?: string };
const emptyLocationHistoryFilter: LocationHistoryFilter = { branch_id: "", location_id: "", product_id: "" };

export function LocationHistoryFilters({ onApply, includeProduct = false }: { onApply: (filter: LocationHistoryFilter) => void; includeProduct?: boolean }) {
  const { t } = useI18n();
  const { register, handleSubmit, reset } = useForm<LocationHistoryFilter>({ defaultValues: emptyLocationHistoryFilter });
  return <form data-navigation-safe className="inventory-filter-form" noValidate onSubmit={handleSubmit((value) => onApply({ ...value, branch_id: value.branch_id.trim(), location_id: value.location_id.trim(), product_id: value.product_id?.trim() }))}>
    <ReferenceSelect resource="branches" label={t("Branch (all by default)")} name="branch_id" register={register} paginated validatePage={validateChoices} />
    <ReferenceSelect resource="locations" label={t("Location (all by default)")} name="location_id" register={register} paginated validatePage={validateChoices} />
    {includeProduct && <ReferenceSelect resource="products" label={t("Product (all by default)")} name="product_id" register={register} paginated validatePage={validateChoices} />}
    <FormActions><button type="submit" className="button"><Search size={17} aria-hidden="true" />{t("Apply filters")}</button><button type="button" className="secondary-button" onClick={() => { reset(emptyLocationHistoryFilter); onApply(emptyLocationHistoryFilter); }}><RotateCcw size={16} aria-hidden="true" />{t("Clear filters")}</button></FormActions>
    <p className="field-help filter-help">{t("Press Enter or Search to apply all filters.")}</p>
  </form>;
}
