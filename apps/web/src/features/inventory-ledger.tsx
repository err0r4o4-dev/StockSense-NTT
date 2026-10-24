import { useI18n } from "../i18n/provider";
import { Text } from "../i18n/text";
import { InfoDetails } from "../ui/info-details";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { ApiError, apiRequest } from "../lib/api";
import { formatDate, formatNumber } from "../i18n/core";

const movementsSchema = z.object({ items: z.array(z.object({
  id: z.string().uuid(), organization_id: z.string().uuid(), location_id: z.string().uuid(), product_id: z.string().uuid(),
  quantity_milli: z.number().int().safe().refine((quantity) => quantity !== 0),
  actor: z.string().min(1), reason: z.string().min(1), created_at: z.string().datetime({ offset: true }),
  reference_id: z.string().uuid().nullable(), sku: z.string().min(1), product_name: z.string().min(1), location_name: z.string().min(1),
})).max(21) });

export function InventoryLedger({ organizationId }: { organizationId: string }) {
  const { t: tr, locale } = useI18n();
  const client = useQueryClient();
  const [offset, setOffset] = useState(0);
  const query = useQuery({
    queryKey: ["movements", organizationId, offset], enabled: Boolean(organizationId), retry: false,
    refetchOnWindowFocus: false, refetchOnReconnect: false,
    queryFn: async ({ signal }) => {
      const parsed = movementsSchema.safeParse(await apiRequest<unknown>(`/inventory/movements?limit=21&offset=${offset}`, { organizationId, signal }));
      if (!parsed.success || parsed.data.items.some((item) => item.organization_id !== organizationId)
          || new Set(parsed.data.items.map((item) => item.id)).size !== parsed.data.items.length) throw new Error("Invalid movement snapshot.");
      return parsed.data.items;
    },
  });
  const refresh = () => {
    setOffset(0);
    void client.invalidateQueries({ queryKey: ["movements", organizationId, 0], exact: true, refetchType: "all" });
  };
  const items = query.data?.slice(0, 20) ?? [];
  const denied = query.error instanceof ApiError && query.error.status === 403;
  return <section className="panel" aria-label={tr("Inventory movement history")}>
    <h2><Text value="Immutable movement ledger" /></h2>
    <p className="field-help"><Text value="Review saved stock movements." /></p>
    <InfoDetails summary="About stock movements"><ul><li><Text value="Signed quantities show stock changes, not a balance." /></li><li><Text value="New movements can change the page order." /></li></ul></InfoDetails>
    {!organizationId ? <p><Text value="Select an organization to inspect saved movements." /></p> : <>
      <button className="secondary-button" disabled={query.isFetching} onClick={refresh}><Text value="Refresh latest movements" /></button>
      {query.isFetching || query.isPending ? <p role="status"><Text value="Loading saved movements…" /></p>
        : query.isError ? <div className="form-error" role="alert"><p>{denied ? tr("Movement history is not permitted for your current membership.") : tr("Unable to load saved movements. Try again or contact your administrator.")}</p><button className="secondary-button" onClick={() => void query.refetch()}><Text value="Retry movements" /></button></div>
          : <>
            {!items.length ? <p><Text value="No saved movements on this page. Refresh latest movements or return to a newer page." /></p> : <>
              <p aria-live="polite"><Text value="Movements" />{" "}{formatNumber(offset + 1, locale)}–{formatNumber(offset + items.length, locale)} {" "}<Text value="in server order. No total count is provided." /></p>
              <div className="table-wrap" role="region" tabIndex={0} aria-label={tr("Scroll saved inventory movements")}><table aria-label={tr("Saved inventory movements")}><thead><tr>{["Saved at (server timestamp)", "Product SKU / name", "Location", "Signed quantity (thousandths)", "Saved reason", "Actor", "Reference ID", "Movement ID"].map((label) => <th scope="col" key={label}>{tr(label)}</th>)}</tr></thead><tbody>{items.map((item) => <tr key={item.id}>
                <td><time dateTime={item.created_at}>{formatDate(item.created_at, locale)}</time></td><td>{item.sku} · {item.product_name}<br />{item.product_id}</td><td>{item.location_name}<br />{item.location_id}</td><td>{formatNumber(item.quantity_milli, locale)}</td><td>{item.reason}</td><td>{item.actor}</td><td>{item.reference_id ?? tr("No saved reference")}</td><td>{item.id}</td>
              </tr>)}</tbody></table></div>
            </>}
            <nav className="count-actions" aria-label={tr("Movement history pages")}>
              <button className="secondary-button" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - 20))}><Text value="Newer movements" /></button>
              <button className="secondary-button" disabled={(query.data?.length ?? 0) <= 20 || offset >= 100_000} onClick={() => setOffset(Math.min(100_000, offset + 20))}><Text value="Older movements" /></button>
            </nav>
            {offset >= 100_000 && <p><Text value="The server offset limit is reached. This view cannot browse further movements." /></p>}
          </>}
    </>}
  </section>;
}
