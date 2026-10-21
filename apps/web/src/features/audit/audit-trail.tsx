import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { Page, useOrganization } from "../../app";
import { ApiError, apiRequest } from "../../lib/api";

const eventsSchema = z.object({ items: z.array(z.object({
  id: z.string().uuid(), organization_id: z.string().uuid(), actor: z.string().min(1),
  action: z.string().min(1), resource_id: z.string().min(1), created_at: z.string().datetime({ offset: true }),
})).max(21) });

export function Audit() {
  const { organizationId } = useOrganization();
  return <Page title="Audit trail" description="Read-only operational events returned by the API."><AuditTrail key={organizationId} organizationId={organizationId} /></Page>;
}

export function AuditTrail({ organizationId }: { organizationId: string }) {
  const [offset, setOffset] = useState(0);
  const client = useQueryClient();
  const query = useQuery({
    queryKey: ["audit", organizationId, offset],
    enabled: Boolean(organizationId), retry: false,
    refetchOnWindowFocus: false, refetchOnReconnect: false,
    queryFn: async ({ signal }) => {
      const parsed = eventsSchema.safeParse(await apiRequest<unknown>(`/audit?limit=21&offset=${offset}`, { organizationId, signal }));
      if (!parsed.success || parsed.data.items.some((item) => item.organization_id !== organizationId)
          || new Set(parsed.data.items.map((item) => item.id)).size !== parsed.data.items.length) {
        throw new Error("Invalid saved audit response.");
      }
      return parsed.data.items;
    },
  });
  const refresh = () => {
    setOffset(0);
    void client.invalidateQueries({ queryKey: ["audit", organizationId, 0], exact: true, refetchType: "all" });
  };
  const items = query.data?.slice(0, 20) ?? [];
  const denied = query.error instanceof ApiError && query.error.status === 403;
  if (!organizationId) return <section className="panel"><p>Select an organization to inspect saved audit events.</p></section>;
  return <section className="panel" aria-label="Saved audit trail">
    <h2>Saved events</h2>
    <p className="field-help">Administrator access is enforced by the API. This is not a complete export or a stable snapshot: new events can shift offset pages. Resource references are saved request paths, not inferred record details.</p>
    <button className="secondary-button" disabled={query.isFetching} onClick={refresh}>Refresh latest audit events</button>
    {query.isFetching || query.isPending ? <p role="status">Loading saved audit events…</p>
      : query.isError ? <div className="form-error" role="alert"><p>{denied ? "Audit history is not permitted for your current membership." : "Unable to load saved audit events. Try again or contact your administrator."}</p><button className="secondary-button" onClick={() => void query.refetch()}>Retry audit events</button></div>
        : <>
          {!items.length ? <p>No saved audit events on this page. Refresh latest events or return to a newer page.</p> : <>
            <p aria-live="polite">Events {offset + 1}–{offset + items.length} in the current server order. No total count is provided.</p>
            <div className="table-wrap" role="region" tabIndex={0} aria-label="Scroll saved audit events"><table aria-label="Saved audit events"><thead><tr>{["Saved at (server timestamp)", "Actor", "Action", "Resource reference", "Event ID"].map((label) => <th scope="col" key={label}>{label}</th>)}</tr></thead><tbody>{items.map((item) => <tr key={item.id}><td><time dateTime={item.created_at}>{item.created_at}</time></td><td>{item.actor}</td><td>{item.action}</td><td>{item.resource_id}</td><td>{item.id}</td></tr>)}</tbody></table></div>
          </>}
          <nav className="count-actions" aria-label="Audit event pages">
            <button className="secondary-button" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - 20))}>Newer audit events</button>
            <button className="secondary-button" disabled={(query.data?.length ?? 0) <= 20 || offset >= 100_000} onClick={() => setOffset(Math.min(100_000, offset + 20))}>Older audit events</button>
          </nav>
          {offset >= 100_000 && <p>The server offset limit is reached. This view cannot browse further history; no complete export is available here.</p>}
        </>}
  </section>;
}
