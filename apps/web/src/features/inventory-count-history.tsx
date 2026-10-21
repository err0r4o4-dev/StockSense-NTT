import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { ApiError, apiRequest } from "../lib/api";
import { countLineSchema, countResourceBase, validateCountResult } from "./inventory-count-result";
import "./inventory-count-history.css";

const countSchema = countResourceBase.extend({
  location_name: z.string().min(1).max(500),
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
  const client = useQueryClient();
  const [offset, setOffset] = useState(0);
  const query = useQuery({
    queryKey: ["inventory-counts", organizationId, offset], enabled: Boolean(organizationId), retry: false,
    refetchOnWindowFocus: false, refetchOnReconnect: false,
    queryFn: async ({ signal }) => {
      const parsed = pageSchema.safeParse(await apiRequest<unknown>(`/inventory/counts?limit=21&offset=${offset}`, { organizationId, signal }));
      if (!parsed.success || parsed.data.items.some((count) => count.organization_id !== organizationId)
          || new Set(parsed.data.items.map((count) => count.id)).size !== parsed.data.items.length) throw new Error("Invalid saved count page.");
      return parsed.data.items;
    },
  });
  const refresh = () => {
    setOffset(0);
    void client.invalidateQueries({ queryKey: ["inventory-counts", organizationId, 0], exact: true, refetchType: "all" });
  };
  const items = query.data?.slice(0, 20) ?? [];
  const denied = query.error instanceof ApiError && query.error.status === 403;
  return <section className="inventory-count-history" aria-label="Saved count history">
    <h3>Saved physical counts</h3>
    <p className="field-help">Counts are absolute observations, not adjustments. All quantities and variances below are supplied by the server. New counts can shift offset pages; this is not a stable snapshot or complete export.</p>
    {!organizationId ? <p>Select an organization to inspect saved counts.</p> : <>
      <button className="secondary-button" disabled={query.fetchStatus !== "idle" || isActing} onClick={refresh}>Refresh latest counts</button>
      {query.fetchStatus !== "idle" || query.isPending ? <p role="status">{query.fetchStatus === "paused" ? "Waiting for a connection to refresh saved counts…" : "Loading saved counts…"}</p>
        : query.isError ? <div className="form-error" role="alert"><p>{denied ? "Saved counts are not permitted for your current membership." : "Unable to load saved counts. Try again or contact your administrator."}</p><button className="secondary-button" onClick={() => void query.refetch()}>Retry counts</button></div>
          : <>
            {!items.length ? <p>No saved counts on this page. Create a draft count when authorized, refresh latest counts or return to a newer page.</p> : <>
              <p aria-live="polite">Counts {offset + 1}–{offset + items.length} in server order. No total count is provided.</p>
              <div className="count-list">{items.map((count) => <article className="count-row" key={count.id}>
                <div>
                  <strong>{count.location_name}</strong><span>{count.status}</span>
                  <span>Count ID: {count.id}</span><span>Location ID: {count.location_id}</span>
                  <span>{count.reason}</span><span>{count.actor}</span>
                  <span>Created: <time dateTime={count.created_at}>{count.created_at}</time></span>
                  {count.applied_at && <span>Applied: <time dateTime={count.applied_at}>{count.applied_at}</time></span>}
                  {count.observed_at && <span>Observed: <time dateTime={count.observed_at}>{count.observed_at}</time></span>}
                  {count.source && <span>Source: {count.source} · snapshot {count.snapshot_id}</span>}
                  <details><summary>Inspect {count.items.length} counted products</summary>
                    <div className="table-wrap" role="region" tabIndex={0} aria-label={`Scroll counted products for ${count.id}`}>
                      <table aria-label={`Counted products for ${count.id}`}><thead><tr>{["Product SKU / name", "Counted (thousandths)", "Expected on hand", "Expected reserved", "Variance (server thousandths)", "Balance snapshot timestamp"].map((label) => <th scope="col" key={label}>{label}</th>)}</tr></thead>
                        <tbody>{count.items.map((item) => <tr key={item.product_id}><td>{item.sku} · {item.product_name}<br />{item.product_id}</td><td>{item.counted_milli}</td><td>{item.expected_on_hand_milli}</td><td>{item.expected_reserved_milli}</td><td>{item.variance_milli}</td><td><time dateTime={item.balance_updated_at}>{item.balance_updated_at}</time></td></tr>)}</tbody>
                      </table>
                    </div>
                  </details>
                </div>
                {canManage && count.status === "draft" && <div className="count-actions"><button disabled={isActing} onClick={() => onAction(count.id, "apply")}>Apply snapshot</button><button disabled={isActing} onClick={() => onAction(count.id, "cancel")}>Cancel draft</button></div>}
              </article>)}</div>
            </>}
            <nav className="count-actions" aria-label="Count history pages">
              <button className="secondary-button" disabled={offset === 0 || isActing} onClick={() => setOffset(Math.max(0, offset - 20))}>Newer counts</button>
              <button className="secondary-button" disabled={(query.data?.length ?? 0) <= 20 || offset >= 100_000 || isActing} onClick={() => setOffset(Math.min(100_000, offset + 20))}>Older counts</button>
            </nav>
            {offset >= 100_000 && <p>The server offset limit is reached. This view cannot browse further counts.</p>}
          </>}
    </>}
  </section>;
}
