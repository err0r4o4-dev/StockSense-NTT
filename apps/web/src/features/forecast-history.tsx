import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { RotateCcw } from "lucide-react";
import { z } from "zod";
import { ApiError, apiRequest } from "../lib/api";
import { useI18n } from "../i18n/provider";
import { Text } from "../i18n/text";
import { formatNumber } from "../i18n/core";
import { PaginationBar } from "../ui/operational-primitives";
import { ForecastRows } from "./intelligence-results";
import { ReferenceSelect } from "./reference-selects";

const pageSize = 20;
const maximumOffset = 100_000;
const forecastSchema = z.object({
  id: z.string().uuid(), organization_id: z.string().uuid(), branch_id: z.string().uuid(), product_id: z.string().uuid(),
  branch_name: z.string().min(1).max(500), product_name: z.string().min(1).max(500), result: z.record(z.string(), z.unknown()),
});
const pageSchema = z.object({ items: z.array(forecastSchema).max(pageSize), next_offset: z.number().int().safe().min(0).max(maximumOffset + pageSize).nullable() });
const productChoicesSchema = z.object({ items: z.array(z.object({ id: z.string().uuid(), organization_id: z.string().uuid().optional(), name: z.string().min(1), sku: z.string().optional() })).max(21) });
function validateProductChoices(value: unknown, organizationId: string) {
  const result = productChoicesSchema.parse(value);
  if (result.items.some((item) => item.organization_id !== undefined && item.organization_id !== organizationId) || new Set(result.items.map((item) => item.id)).size !== result.items.length) throw new Error("Invalid forecast product choices.");
  return result;
}

export function ForecastHistory({ organizationId }: { organizationId: string }) {
  const { t, locale } = useI18n();
  const [offset, setOffset] = useState(0);
  const [productId, setProductId] = useState("");
  const { register, getValues, reset } = useForm({ defaultValues: { product_id: "" } });
  const applyFilter = () => { setProductId(getValues("product_id")); setOffset(0); };
  const query = useQuery({
    queryKey: productId ? ["forecasts", organizationId, offset, productId] : ["forecasts", organizationId, offset], enabled: Boolean(organizationId), retry: false,
    queryFn: async ({ signal }) => {
      const parsed = pageSchema.safeParse(await apiRequest<unknown>(`/forecasts?limit=${pageSize}&offset=${offset}${productId ? `&product_id=${encodeURIComponent(productId)}` : ""}`, { organizationId, signal }));
      if (!parsed.success || parsed.data.items.some((item) => item.organization_id !== organizationId || (productId && item.product_id !== productId))
        || new Set(parsed.data.items.map((item) => item.id)).size !== parsed.data.items.length
        || (parsed.data.next_offset !== null && (offset >= maximumOffset || parsed.data.next_offset !== offset + pageSize || parsed.data.items.length !== pageSize))
        || (parsed.data.next_offset === null && parsed.data.items.length > pageSize)) throw new Error("Invalid forecast history page.");
      return parsed.data;
    },
  });
  const denied = query.error instanceof ApiError && query.error.status === 403;
  return <section className="panel" aria-label={t("Forecast history")}>
    <h2><Text value="Forecasts" /></h2>
    {organizationId && <form data-navigation-safe className="inventory-filter-form collection-tools" onSubmit={(event) => { event.preventDefault(); applyFilter(); }} onChange={(event) => { if (event.target instanceof HTMLSelectElement && event.target.name === "product_id") applyFilter(); }}>
      <ReferenceSelect key={productId} current={productId ? { id: productId } : undefined} resource="products" label={t("Product (all by default)")} name="product_id" register={register} paginated validatePage={validateProductChoices} />
      {productId && <button type="button" className="secondary-button" onClick={() => { reset({ product_id: "" }); setProductId(""); setOffset(0); }}><RotateCcw size={16} aria-hidden="true" /><Text value="Clear filters" /></button>}
    </form>}
    {!organizationId ? <p><Text value="Select an organization to review forecasts." /></p>
      : query.isPending || query.isFetching ? <p role="status"><Text value="Loading forecast history…" /></p>
        : query.isError ? <div className="form-error" role="alert"><p>{denied ? t("Forecast history is not permitted for your current membership.") : t("Unable to load forecast history. Try again or contact your administrator.")}</p><button type="button" className="secondary-button" onClick={() => void query.refetch()}><Text value="Retry forecast history" /></button></div>
          : <>
            {!query.data.items.length ? <p><Text value="No forecast available" /></p> : <>
              <p aria-live="polite">{t("Forecasts")} {formatNumber(offset + 1, locale)}–{formatNumber(offset + query.data.items.length, locale)} {t("in server order. No total count is provided.")}</p>
              <ForecastRows items={query.data.items} />
            </>}
            <PaginationBar label={t("Forecast history pages")} page={Math.floor(offset / pageSize) + 1} previousDisabled={query.isFetching || offset === 0} nextDisabled={query.isFetching || query.data.next_offset === null} onPrevious={() => setOffset(Math.max(0, offset - pageSize))} onNext={() => { if (query.data.next_offset !== null) setOffset(query.data.next_offset); }} />
          </>}
  </section>;
}
