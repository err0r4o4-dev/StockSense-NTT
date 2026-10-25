import { useFieldArray, useFormContext } from "react-hook-form";
import { Field, fieldClass } from "../app";
import { useI18n } from "../i18n/provider";
import { Text } from "../i18n/text";
import { ReferenceSelect } from "./reference-selects";

type Input = { items: { product_id: string; quantity_milli: string }[] };
export function DocumentLineEditor() {
  const { t } = useI18n();
  const form = useFormContext<Input>();
  const lines = useFieldArray({ control: form.control, name: "items" });
  return <section aria-label={t("Document products")}>
    {lines.fields.map((line, index) => <fieldset className="approval-step" key={line.id}>
      <legend>{t("Item")} {index + 1}</legend>
      <ReferenceSelect resource="products" label={index ? t("Product {p0}", { p0: index + 1 }) : t("Product")} name={`items.${index}.product_id`} register={form.register} error={form.formState.errors.items?.[index]?.product_id?.message} paginated current={line.product_id ? { id: line.product_id, name: t("Saved product") } : undefined} />
      <Field label={index ? t("Quantity {p0} (product units)", { p0: index + 1 }) : t("Quantity (product units)")} error={form.formState.errors.items?.[index]?.quantity_milli?.message}><input className={fieldClass} type="text" inputMode="decimal" {...form.register(`items.${index}.quantity_milli`)} /></Field>
      <button type="button" className="secondary-button" disabled={lines.fields.length === 1} onClick={() => lines.remove(index)}>{t("Remove item")} {index + 1}</button>
    </fieldset>)}
    <button type="button" className="secondary-button" disabled={lines.fields.length >= 100} onClick={() => lines.append({ product_id: "", quantity_milli: "" })}><Text value="Add line item" /></button>
    {form.formState.errors.items?.root?.message && <p role="alert">{t(form.formState.errors.items.root.message)}</p>}
  </section>;
}
