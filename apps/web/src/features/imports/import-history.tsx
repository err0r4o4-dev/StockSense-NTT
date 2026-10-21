import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { z } from "zod";
import { ApiError, apiRequest } from "../../lib/api";

const importsSchema = z.object({ items: z.array(z.object({
  id: z.string().uuid(), organization_id: z.string().uuid(), source: z.string().min(1),
  row_count: z.number().int().min(0).max(10_000), actor: z.string().min(1),
  created_at: z.string().datetime({ offset: true }),
})).max(100) });

export function ImportHistory({ organizationId }: { organizationId: string }) {
  const [offset, setOffset] = useState(0);
  const query = useQuery({
    queryKey: ["imports", organizationId],
    enabled: Boolean(organizationId),
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    queryFn: async ({ signal }) => {
      const response = await apiRequest<unknown>("/imports", { organizationId, signal });
      const parsed = importsSchema.safeParse(response);
      if (!parsed.success || parsed.data.items.some((item) => item.organization_id !== organizationId)
          || new Set(parsed.data.items.map((item) => item.id)).size !== parsed.data.items.length) {
        throw new Error("Invalid saved import history response.");
      }
      return parsed.data.items;
    },
  });
  const items = query.data ?? [];
  const currentOffset = Math.min(offset, Math.max(0, Math.ceil(items.length / 20) - 1) * 20);
  const refresh = () => { setOffset(0); void query.refetch(); };
  const denied = query.error instanceof ApiError && query.error.status === 403;
  return <section className="panel sales-import" aria-label="Saved sales import history">
    <h2>Saved import history</h2>
    <p className="field-help">Latest 100 saved imports at most, in server order; this is not a complete export or background-job monitor. Inserted rows exclude duplicate observations. Submitted and duplicate counts are not stored in this history.</p>
    {!organizationId ? <p>Select an organization to inspect saved imports.</p> : <>
      <button className="secondary-button" disabled={query.isFetching} onClick={refresh}>Refresh import history</button>
      {query.isFetching || query.isPending ? <p role="status">Loading saved imports…</p>
        : query.isError ? <div className="form-error" role="alert"><p>{denied ? "Import history is not permitted for your current membership or branch restrictions." : "Unable to load saved import history. Check your connection or contact your administrator."}</p><button className="secondary-button" onClick={refresh}>Retry import history</button></div>
          : !items.length ? <p>No saved sales imports. Only batches committed by the API appear here.</p>
            : <>
              <p aria-live="polite">History rows {currentOffset + 1}–{Math.min(currentOffset + 20, items.length)} of {items.length} returned records.</p>
              <div className="table-wrap" role="region" aria-label="Scroll saved import history" tabIndex={0}><table aria-label="Saved sales import history"><thead><tr>{["Source", "Job ID", "Inserted rows", "Actor", "Saved at (server timestamp)"].map((label) => <th scope="col" key={label}>{label}</th>)}</tr></thead><tbody>{items.slice(currentOffset, currentOffset + 20).map((item) => <tr key={item.id}>
                <td>{item.source}</td><td>{item.id}</td><td>{item.row_count}</td><td>{item.actor}</td><td><time dateTime={item.created_at}>{item.created_at}</time></td>
              </tr>)}</tbody></table></div>
              {items.length > 20 && <nav className="sales-import-pagination" aria-label="Import history pages">
                <button className="secondary-button" disabled={currentOffset === 0} onClick={() => setOffset(Math.max(0, currentOffset - 20))}>Previous history rows</button>
                <button className="secondary-button" disabled={currentOffset + 20 >= items.length} onClick={() => setOffset(currentOffset + 20)}>Next history rows</button>
              </nav>}
            </>}
    </>}
  </section>;
}
