import { useI18n } from "../i18n/provider";
import { Text } from "../i18n/text";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { ApiError, apiRequest } from "../lib/api";
import { formatDate, formatNumber } from "../i18n/core";

const quantity = z.number().int().safe().min(0).max(1_000_000_000_000);
const balancesSchema = z.object({ items: z.array(z.object({
  organization_id: z.string().uuid(), location_id: z.string().uuid(), product_id: z.string().uuid(), branch_id: z.string().uuid(),
  on_hand_milli: quantity, reserved_milli: quantity, available_milli: quantity,
  updated_at: z.string().datetime({ offset: true }), sku: z.string().min(1), product_name: z.string().min(1), location_name: z.string().min(1),
  kind: z.enum(["shelf", "backroom", "warehouse"]),
}).refine((item) => item.reserved_milli <= item.on_hand_milli && item.available_milli + item.reserved_milli === item.on_hand_milli)).max(21) });

export function InventoryBalances({ organizationId }: { organizationId: string }) {
  const { t: tr, locale } = useI18n();
  const client = useQueryClient();
  const [offset, setOffset] = useState(0);
  const query = useQuery({
    queryKey: ["inventory", organizationId, offset], enabled: Boolean(organizationId), retry: false,
    refetchOnWindowFocus: false, refetchOnReconnect: false,
    queryFn: async ({ signal }) => {
      const parsed = balancesSchema.safeParse(await apiRequest<unknown>(`/inventory?limit=21&offset=${offset}`, { organizationId, signal }));
      if (!parsed.success || parsed.data.items.some((item) => item.organization_id !== organizationId)
          || new Set(parsed.data.items.map((item) => `${item.product_id}:${item.location_id}`)).size !== parsed.data.items.length) throw new Error("Invalid balance snapshot.");
      return parsed.data.items;
    },
  });
  const refresh = () => {
    setOffset(0);
    void client.invalidateQueries({ queryKey: ["inventory", organizationId, 0], exact: true, refetchType: "all" });
  };
  const items = query.data?.slice(0, 20) ?? [];
  const denied = query.error instanceof ApiError && query.error.status === 403;
  return <section className="panel" aria-label={tr("Inventory balance snapshot")}>
    <h2><Text value="Saved inventory balances" /></h2>
    <p className="field-help"><Text value="Quantities are integer thousandths. Available is supplied by the server, not calculated here; in-transit stock is not included as sellable. Updates can shift offset pages; this view is not a stable snapshot or complete stock export." /></p>
    {!organizationId ? <p><Text value="Select an organization to inspect saved balances." /></p> : <>
      <button className="secondary-button" disabled={query.isFetching} onClick={refresh}><Text value="Refresh latest balances" /></button>
      {query.isFetching || query.isPending ? <p role="status"><Text value="Loading saved balances…" /></p>
        : query.isError ? <div className="form-error" role="alert"><p>{denied ? tr("Inventory balances are not permitted for your current membership.") : tr("Unable to load saved balances. Try again or contact your administrator.")}</p><button className="secondary-button" onClick={() => void query.refetch()}><Text value="Retry balances" /></button></div>
          : <>
            {!items.length ? <p><Text value="No saved balances on this page. Receive stock or record a valid adjustment, refresh latest balances or return to a newer page." /></p> : <>
              <p aria-live="polite"><Text value="Balances" />{" "}{formatNumber(offset + 1, locale)}–{formatNumber(offset + items.length, locale)} {" "}<Text value="in server order. No total count is provided." /></p>
              <div className="table-wrap" role="region" tabIndex={0} aria-label={tr("Scroll saved inventory balances")}><table aria-label={tr("Saved inventory balances")}><thead><tr>{["Product SKU / name", "Location / kind", "Branch ID", "On hand (thousandths)", "Reserved (thousandths)", "Available (server thousandths)", "Updated at (server timestamp)"].map((label) => <th scope="col" key={label}>{tr(label)}</th>)}</tr></thead><tbody>{items.map((item) => <tr key={`${item.product_id}:${item.location_id}`}>
                <td>{item.sku} · {item.product_name}<br />{item.product_id}</td><td>{item.location_name} · {tr(item.kind)}<br />{item.location_id}</td><td>{item.branch_id}</td><td>{formatNumber(item.on_hand_milli, locale)}</td><td>{formatNumber(item.reserved_milli, locale)}</td><td>{formatNumber(item.available_milli, locale)}</td><td><time dateTime={item.updated_at}>{formatDate(item.updated_at, locale)}</time></td>
              </tr>)}</tbody></table></div>
            </>}
            <nav className="count-actions" aria-label={tr("Balance pages")}>
              <button className="secondary-button" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - 20))}><Text value="Newer balances" /></button>
              <button className="secondary-button" disabled={(query.data?.length ?? 0) <= 20 || offset >= 100_000} onClick={() => setOffset(Math.min(100_000, offset + 20))}><Text value="Older balances" /></button>
            </nav>
            {offset >= 100_000 && <p><Text value="The server offset limit is reached. This view cannot browse further balances." /></p>}
          </>}
    </>}
  </section>;
}
