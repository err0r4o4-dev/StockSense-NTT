import { LiveRefresh } from "./realtime/live-data";
import { useI18n } from "../i18n/provider";
import { Text } from "../i18n/text";
import { InfoDetails } from "../ui/info-details";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { ApiError, apiRequest } from "../lib/api";
import { formatNumber } from "../i18n/core";
import { CopyValue, DetailFields, RecordDetails, ShortReference, TableDate, TableIdentity } from "../ui/table-content";
import { PaginationBar } from "../ui/operational-primitives";
import { LocationHistoryFilters, type LocationHistoryFilter } from "./inventory-filters";

const movementsSchema = z.object({ items: z.array(z.object({
  id: z.string().uuid(), organization_id: z.string().uuid(), location_id: z.string().uuid(), product_id: z.string().uuid(),
  quantity_milli: z.number().int().safe().refine((quantity) => quantity !== 0),
  actor: z.string().min(1), reason: z.string().min(1), created_at: z.string().datetime({ offset: true }),
  reference_id: z.string().uuid().nullable(), sku: z.string().min(1), product_name: z.string().min(1), location_name: z.string().min(1), branch_id: z.string().uuid().optional(), branch_name: z.string().min(1).optional(),
})).max(21) });

export function InventoryLedger({ organizationId }: { organizationId: string }) {
  const { t: tr, locale } = useI18n();
  const client = useQueryClient();
  const [offset, setOffset] = useState(0);
  const [filter, setFilter] = useState<LocationHistoryFilter>({ branch_id: "", location_id: "", product_id: "" });
  const filterParams = new URLSearchParams();
  if (filter.branch_id) filterParams.set("branch_id", filter.branch_id);
  if (filter.location_id) filterParams.set("location_id", filter.location_id);
  if (filter.product_id) filterParams.set("product_id", filter.product_id);
  const filters = filterParams.toString();
  const query = useQuery({
    queryKey: filters ? ["movements", organizationId, offset, filters] : ["movements", organizationId, offset], enabled: Boolean(organizationId), retry: false,
    refetchOnWindowFocus: false, refetchOnReconnect: false,
    queryFn: async ({ signal }) => {
      const parsed = movementsSchema.safeParse(await apiRequest<unknown>(`/inventory/movements?limit=21&offset=${offset}${filters ? `&${filters}` : ""}`, { organizationId, signal }));
      if (!parsed.success || parsed.data.items.some((item) => item.organization_id !== organizationId)
          || parsed.data.items.some((item) => (filter.branch_id && item.branch_id !== filter.branch_id) || (filter.location_id && item.location_id !== filter.location_id) || (filter.product_id && item.product_id !== filter.product_id))
          || new Set(parsed.data.items.map((item) => item.id)).size !== parsed.data.items.length) throw new Error("Invalid movement snapshot.");
      return parsed.data.items;
    },
  });
  const refresh = () => {
    setOffset(0);
    void client.invalidateQueries({ queryKey: filters ? ["movements", organizationId, 0, filters] : ["movements", organizationId, 0], exact: true, refetchType: "all" });
  };
  const items = query.data?.slice(0, 20) ?? [];
  const denied = query.error instanceof ApiError && query.error.status === 403;
  return <section className="panel" aria-label={tr("Inventory movement history")}>
    <h2><Text value="Immutable movement ledger" /></h2>
    <p className="field-help"><Text value="Review saved stock movements." /></p>
    <InfoDetails summary="About stock movements"><ul><li><Text value="Signed quantities show stock changes, not a balance." /></li><li><Text value="New movements can change the page order." /></li></ul></InfoDetails>
    {!organizationId ? <p><Text value="Select an organization to inspect saved movements." /></p> : <>
      <LiveRefresh className="secondary-button" disabled={query.isFetching} onClick={refresh}><Text value="Refresh latest movements" /></LiveRefresh>
      <LocationHistoryFilters includeProduct onApply={(value) => { setFilter(value); setOffset(0); }} />
      {query.isFetching || query.isPending ? <p role="status"><Text value="Loading saved movements…" /></p>
        : query.isError ? <div className="form-error" role="alert"><p>{denied ? tr("Movement history is not permitted for your current membership.") : tr("Unable to load saved movements. Try again or contact your administrator.")}</p><button className="secondary-button" onClick={() => void query.refetch()}><Text value="Retry movements" /></button></div>
          : <>
            {!items.length ? <p><Text value="No saved movements on this page. Refresh latest movements or return to a newer page." /></p> : <>
              <p aria-live="polite"><Text value="Movements" />{" "}{formatNumber(offset + 1, locale)}–{formatNumber(offset + items.length, locale)} {" "}<Text value="in server order. No total count is provided." /></p>
              <div className="table-wrap" role="region" tabIndex={0} aria-label={tr("Scroll saved inventory movements")}><table aria-label={tr("Saved inventory movements")}><thead><tr>{["Saved at (server timestamp)", "Product SKU / name", "Branch / location", "Signed quantity (thousandths)", "Saved reason", "Actor", "Details"].map((label) => <th scope="col" key={label}>{tr(label)}</th>)}</tr></thead><tbody>{items.map((item) => <tr key={item.id}>
                <td><TableDate value={item.created_at} /></td><td><TableIdentity primary={`${item.sku} · ${item.product_name}`} secondary={<ShortReference value={item.product_id} />} /></td><td><TableIdentity primary={item.branch_name ?? item.branch_id ?? tr("Branch context unavailable")} secondary={<>{item.location_name} · <ShortReference value={item.location_id} /></>} /></td><td className={item.quantity_milli < 0 ? "numeric-cell quantity-negative" : "numeric-cell quantity-positive"}>{item.quantity_milli > 0 ? "+" : ""}{formatNumber(item.quantity_milli, locale)}</td><td><span className="table-summary">{item.reason}</span></td><td><ShortReference value={item.actor} /></td><td><RecordDetails title="Movement details"><DetailFields fields={[["Saved at (server timestamp)", <TableDate value={item.created_at} />], ["Product SKU", item.sku], ["Product name", item.product_name], ["Product ID", <CopyValue value={item.product_id} label="Product ID" />], ["Branch", item.branch_name ?? item.branch_id ?? "—"], ["Branch ID", item.branch_id ? <CopyValue value={item.branch_id} label="Branch ID" /> : "—"], ["Location", item.location_name], ["Location ID", <CopyValue value={item.location_id} label="Location ID" />], ["Signed quantity (thousandths)", formatNumber(item.quantity_milli, locale)], ["Saved reason", item.reason], ["Actor", <CopyValue value={item.actor} label="Actor" />], ["Reference ID", <CopyValue value={item.reference_id} label="Reference ID" />], ["Movement ID", <CopyValue value={item.id} label="Movement ID" />]]} /></RecordDetails></td>
              </tr>)}</tbody></table></div>
            </>}
            <PaginationBar label={tr("Movement history pages")} page={Math.floor(offset / 20) + 1} previousDisabled={offset === 0} nextDisabled={(query.data?.length ?? 0) <= 20 || offset >= 100_000} onPrevious={() => setOffset(Math.max(0, offset - 20))} onNext={() => setOffset(Math.min(100_000, offset + 20))} previousLabel={<Text value="Newer movements" />} nextLabel={<Text value="Older movements" />} pageLabel={<Text value="Page" />} />
            {offset >= 100_000 && <p><Text value="The server offset limit is reached. This view cannot browse further movements." /></p>}
          </>}
    </>}
  </section>;
}
