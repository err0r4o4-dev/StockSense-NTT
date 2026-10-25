import { LiveRefresh } from "./realtime/live-data";
import { useI18n } from "../i18n/provider";
import { Text } from "../i18n/text";
import { InfoDetails } from "../ui/info-details";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { ApiError, apiRequest } from "../lib/api";
import { countLineSchema, countResourceBase, validateCountResult } from "./inventory-count-result";
import { formatDate, formatNumber, formatQuantity } from "../i18n/core";
import "./inventory-count-history.css";
import { CopyValue, DetailFields, RecordDetails, TableDate, TableIdentity } from "../ui/table-content";
import { PaginationBar } from "../ui/operational-primitives";
import { LocationHistoryFilters, type LocationHistoryFilter } from "./inventory-filters";

const countSchema = countResourceBase.extend({
  location_name: z.string().min(1).max(500), branch_id: z.string().uuid().optional(), branch_name: z.string().min(1).max(500).optional(),
  items: z.array(countLineSchema.extend({ sku: z.string().min(1).max(500), product_name: z.string().min(1).max(500) })).min(1).max(100),
}).superRefine(validateCountResult);
const pageSchema = z.object({ items: z.array(countSchema).max(21) });

type Props = {
  organizationId: string;
  canManage: boolean;
  isActing: boolean;
  onAction: (id: string, operation: "apply" | "cancel") => void;
};

export function InventoryCountHistory({ organizationId, canManage, isActing, onAction }: Props) {
  const { t: tr, locale } = useI18n();
  const client = useQueryClient();
  const [offset, setOffset] = useState(0);
  const [filter, setFilter] = useState<LocationHistoryFilter>({ branch_id: "", location_id: "", product_id: "" });
  const filterParams = new URLSearchParams();
  if (filter.branch_id) filterParams.set("branch_id", filter.branch_id);
  if (filter.location_id) filterParams.set("location_id", filter.location_id);
  const filters = filterParams.toString();
  const query = useQuery({
    queryKey: filters ? ["inventory-counts", organizationId, offset, filters] : ["inventory-counts", organizationId, offset], enabled: Boolean(organizationId), retry: false,
    refetchOnWindowFocus: false, refetchOnReconnect: false,
    queryFn: async ({ signal }) => {
      const parsed = pageSchema.safeParse(await apiRequest<unknown>(`/inventory/counts?limit=21&offset=${offset}${filters ? `&${filters}` : ""}`, { organizationId, signal }));
      if (!parsed.success || parsed.data.items.some((count) => count.organization_id !== organizationId)
          || parsed.data.items.some((count) => (filter.branch_id && count.branch_id !== filter.branch_id) || (filter.location_id && count.location_id !== filter.location_id))
          || new Set(parsed.data.items.map((count) => count.id)).size !== parsed.data.items.length) throw new Error("Invalid saved count page.");
      return parsed.data.items;
    },
  });
  const refresh = () => {
    setOffset(0);
    void client.invalidateQueries({ queryKey: filters ? ["inventory-counts", organizationId, 0, filters] : ["inventory-counts", organizationId, 0], exact: true, refetchType: "all" });
  };
  const items = query.data?.slice(0, 20) ?? [];
  const denied = query.error instanceof ApiError && query.error.status === 403;
  return <section className="inventory-count-history" aria-label={tr("Saved count history")}>
    <h3><Text value="Saved physical counts" /></h3>
    <p className="field-help"><Text value="Review physical counts and recorded variances." /></p>
    <InfoDetails summary="About physical counts"><ul><li><Text value="Counts record observations; they do not adjust stock." /></li><li><Text value="New counts can change the page order." /></li></ul></InfoDetails>
    {!organizationId ? <p><Text value="Select an organization to inspect saved counts." /></p> : <>
      <LiveRefresh className="secondary-button" disabled={query.fetchStatus !== "idle" || isActing} onClick={refresh}><Text value="Refresh latest counts" /></LiveRefresh>
      <LocationHistoryFilters onApply={(value) => { setFilter(value); setOffset(0); }} />
      {query.fetchStatus !== "idle" || query.isPending ? <p role="status">{query.fetchStatus === "paused" ? tr("Waiting for a connection to refresh saved counts…") : tr("Loading saved counts…")}</p>
        : query.isError ? <div className="form-error" role="alert"><p>{denied ? tr("Saved counts are not permitted for your current membership.") : tr("Unable to load saved counts. Try again or contact your administrator.")}</p><button className="secondary-button" onClick={() => void query.refetch()}><Text value="Retry counts" /></button></div>
          : <>
            {!items.length ? <p><Text value="No saved counts on this page. Create a draft count when authorized, refresh latest counts or return to a newer page." /></p> : <>
              <p aria-live="polite"><Text value="Counts" />{" "}{formatNumber(offset + 1, locale)}–{formatNumber(offset + items.length, locale)} {" "}<Text value="in server order. No total count is provided." /></p>
              <div className="count-list">{items.map((count) => <article className="count-row" key={count.id}>
                <div>
                  <strong>{count.branch_name ? `${count.branch_name} · ` : ""}{count.location_name}</strong><span>{tr(count.status)}</span>
                  <RecordDetails title="Count technical details"><DetailFields fields={[["Count ID", <CopyValue value={count.id} label="Count ID" />], ["Location ID", <CopyValue value={count.location_id} label="Location ID" />], ["Branch ID", count.branch_id ? <CopyValue value={count.branch_id} label="Branch ID" /> : tr("Not available")], ["Snapshot ID", count.snapshot_id ? <CopyValue value={count.snapshot_id} label="Snapshot ID" /> : tr("Not available")]]} /></RecordDetails>
                  <span>{count.reason}</span><span>{count.actor}</span>
                  <span><Text value="Created:" />{" "}<time dateTime={count.created_at}>{formatDate(count.created_at, locale)}</time></span>
                  {count.applied_at && <span><Text value="Applied:" />{" "}<time dateTime={count.applied_at}>{formatDate(count.applied_at, locale)}</time></span>}
                  {count.observed_at && <span><Text value="Observed:" />{" "}<time dateTime={count.observed_at}>{formatDate(count.observed_at, locale)}</time></span>}
                  {count.source && <span><Text value="Source:" />{" "}{count.source} {" "}<Text value="· snapshot" /></span>}
                  <details><summary><Text value="Inspect" />{" "}{formatNumber(count.items.length, locale)} {" "}<Text value="counted products" /></summary>
                    <div className="table-wrap" role="region" tabIndex={0} aria-label={`${tr("Scroll counted products")} · ${count.location_name}`}>
                      <table aria-label={`${tr("Counted products")} · ${count.location_name}`}><thead><tr>{["Product SKU / name", "Counted", "Expected on hand", "Expected reserved", "Variance", "Balance snapshot timestamp", "Details"].map((label) => <th scope="col" key={label}>{tr(label)}</th>)}</tr></thead>
                        <tbody>{count.items.map((item) => <tr key={item.product_id}><td><TableIdentity primary={`${item.sku} · ${item.product_name}`} /></td><td className="numeric-cell">{formatQuantity(item.counted_milli, locale)} {tr("product units")}</td><td className="numeric-cell">{formatQuantity(item.expected_on_hand_milli, locale)} {tr("product units")}</td><td className="numeric-cell">{formatQuantity(item.expected_reserved_milli, locale)} {tr("product units")}</td><td className="numeric-cell">{formatQuantity(item.variance_milli, locale)} {tr("product units")}</td><td><TableDate value={item.balance_updated_at} /></td><td><RecordDetails title="Count line details"><DetailFields fields={[["Product SKU", item.sku], ["Product name", item.product_name], ["Product ID", <CopyValue value={item.product_id} label="Product ID" />], ["Counted (raw thousandths)", formatNumber(item.counted_milli, locale)], ["Expected on hand (raw thousandths)", formatNumber(item.expected_on_hand_milli, locale)], ["Expected reserved (raw thousandths)", formatNumber(item.expected_reserved_milli, locale)], ["Variance (raw thousandths)", formatNumber(item.variance_milli, locale)], ["Balance snapshot timestamp", <TableDate value={item.balance_updated_at} />]]} /></RecordDetails></td></tr>)}</tbody>
                      </table>
                    </div>
                  </details>
                </div>
                {canManage && count.status === "draft" && <div className="count-actions"><button disabled={isActing} onClick={() => onAction(count.id, "apply")}><Text value="Apply snapshot" /></button><button disabled={isActing} onClick={() => onAction(count.id, "cancel")}><Text value="Cancel draft" /></button></div>}
              </article>)}</div>
            </>}
            <PaginationBar label={tr("Count history pages")} page={Math.floor(offset / 20) + 1} previousDisabled={offset === 0 || isActing} nextDisabled={(query.data?.length ?? 0) <= 20 || offset >= 100_000 || isActing} onPrevious={() => setOffset(Math.max(0, offset - 20))} onNext={() => setOffset(Math.min(100_000, offset + 20))} previousLabel={<Text value="Newer counts" />} nextLabel={<Text value="Older counts" />} pageLabel={<Text value="Page" />} />
            {offset >= 100_000 && <p><Text value="The server offset limit is reached. This view cannot browse further counts." /></p>}
          </>}
    </>}
  </section>;
}
