import { Bell, CircleHelp, X } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { useI18n } from "../i18n/provider";
import { formatDate } from "../i18n/core";
import { apiRequest } from "../lib/api";
import { useRetainedRequest } from "../lib/use-retained-request";
import { StatusBadge } from "../ui/status-badge";
import { healthSchema, stockRiskURL } from "./stock-health/contract";

const alertSchema = z.object({
  id: z.string().uuid(), organization_id: z.string().uuid(), branch_id: z.string().uuid(), product_id: z.string().uuid(),
  severity: z.enum(["critical", "warning"]), snapshot: healthSchema,
  created_at: z.string().datetime({ offset: true }), resolved_at: z.string().datetime({ offset: true }).nullable(),
  resolution: z.enum(["risk_cleared", "unassessed", "severity_changed", "no_longer_assessed"]).nullable(),
  acknowledged_at: z.string().datetime({ offset: true }).nullable(),
}).refine((item) => item.branch_id === item.snapshot.branch_id && item.product_id === item.snapshot.product_id && item.severity === item.snapshot.severity);
const pageSchema = z.object({ items: z.array(alertSchema).max(100), unread_count: z.number().int().safe().nonnegative(), next_offset: z.number().int().nonnegative().nullable() });
type StockAlert = z.infer<typeof alertSchema>;

function AcknowledgeAlert({ item, organizationId }: { item: StockAlert; organizationId: string }) {
  const { t } = useI18n();
  const client = useQueryClient();
  const retained = useRetainedRequest([organizationId, "stock-alert-acknowledgment", item.id]);
  const mutation = useMutation({ mutationFn: () => retained.request(`/stock-alerts/${item.id}/acknowledge`, { method: "POST", body: {}, organizationId }), onSuccess: () => client.invalidateQueries({ queryKey: ["stock-alerts", organizationId] }) });
  if (item.acknowledged_at && !retained.locked) return <small>{t("Acknowledged")}</small>;
  return <div className="stock-alert-ack"><button type="button" className="secondary-button" disabled={mutation.isPending || retained.pending} onClick={() => mutation.mutate()}>{t(mutation.isPending ? "Saving…" : retained.locked ? "Retry original request" : "Acknowledge")}</button>{mutation.isError && <p role="alert">{t("Acknowledgment could not be confirmed. Retry the original request.")}</p>}</div>;
}

export function StockAlerts({ organizationId }: { organizationId: string }) {
  const { t, locale } = useI18n();
  const client = useQueryClient();
  const [open, setOpen] = useState(false);
  const [history, setHistory] = useState(false);
  const [offset, setOffset] = useState(0);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const id = useId();
  const retained = useRetainedRequest([organizationId, "stock-alert-evaluation"]);
  const evaluate = useMutation({ mutationFn: () => retained.request("/stock-alerts/evaluate", { method: "POST", body: {}, organizationId }), onSuccess: async () => {
    await Promise.all(["stock-alerts", "stock-health", "dashboard", "inventory"].map((resource) => client.invalidateQueries({ queryKey: [resource, organizationId] })));
  } });
  const query = useQuery({
    queryKey: ["stock-alerts", organizationId, history, offset], enabled: Boolean(organizationId), retry: false,
    queryFn: async ({ signal }) => {
      const result = pageSchema.parse(await apiRequest<unknown>(`/stock-alerts?limit=20&offset=${offset}&history=${history}`, { organizationId, signal }));
      if (result.items.some((item) => item.organization_id !== organizationId || (!history && item.resolved_at !== null)) || new Set(result.items.map((item) => item.id)).size !== result.items.length) throw new Error("Invalid stock alert scope.");
      return result;
    },
  });
  const ready = query.isSuccess && !query.isFetching;
  const unread = ready ? query.data.unread_count : 0;
  const label = unread ? t("Notifications ({p0})", { p0: unread }) : t("Notifications");
  const close = () => { setOpen(false); trigger.current?.focus(); };
  useEffect(() => {
    if (!open) return;
    heading.current?.focus();
    const pointer = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)) setOpen(false); };
    const keyboard = (event: KeyboardEvent) => { if (event.key === "Escape") { setOpen(false); trigger.current?.focus(); } };
    const focus = (event: FocusEvent) => { if (!root.current?.contains(event.target as Node)) setOpen(false); };
    document.addEventListener("pointerdown", pointer); document.addEventListener("keydown", keyboard); document.addEventListener("focusin", focus);
    return () => { document.removeEventListener("pointerdown", pointer); document.removeEventListener("keydown", keyboard); document.removeEventListener("focusin", focus); };
  }, [open]);
  return <div ref={root} className="stock-alerts">
    <button ref={trigger} type="button" className="icon-button stock-alert-trigger" aria-expanded={open} aria-controls={id} aria-label={label} title={label} onClick={() => {
      if (open) close(); else { setOpen(true); if (organizationId && !evaluate.isPending && !retained.locked) evaluate.mutate(); }
    }}><Bell aria-hidden="true" size={22} />{unread > 0 && <span className="stock-alert-count" aria-hidden="true">{unread > 99 ? "99+" : unread}</span>}</button>
    {open && <section id={id} className="stock-alert-panel" aria-label={t("Stock notifications")}>
      <div className="stock-alert-panel-heading"><div><h2 ref={heading} tabIndex={-1}>{t("Stock notifications")}</h2><small>{t("Evaluated on stock changes and when this panel opens.")}</small></div><button type="button" className="icon-button" aria-label={t("Close notifications")} onClick={close}><X size={18} aria-hidden="true" /></button></div>
      {!organizationId ? <p>{t("Select an organization to view stock alerts.")}</p> : <>
        <div className="stock-alert-tools"><button type="button" className="secondary-button" disabled={evaluate.isPending || retained.pending} onClick={() => evaluate.mutate()}>{t(evaluate.isPending ? "Evaluating…" : retained.locked ? "Retry original request" : "Re-evaluate stock")}</button><button type="button" className="secondary-button" aria-pressed={history} onClick={() => { setHistory(!history); setOffset(0); }}>{t(history ? "Show active alerts" : "Show alert history")}</button><Link to="/intelligence/risks" onClick={() => setOpen(false)}>{t("View all risks")}</Link></div>
        {evaluate.isError && <p role="alert">{t("Stock evaluation could not be confirmed. Retry the original request. The list shows the last saved assessment.")}</p>}
        {query.isPending || query.isFetching || evaluate.isPending ? <p role="status">{t("Loading notifications…")}</p> : query.isError ? <div role="alert"><p>{t("Unable to load stock notifications.")}</p><button type="button" className="secondary-button" onClick={() => void query.refetch()}>{t("Retry notifications")}</button></div> : ready && <>
          {query.data.items.length === 0 ? <div className="stock-alert-empty"><CircleHelp size={20} aria-hidden="true" /><p>{t(history ? "No stock alert history yet." : "No active stock alerts. Unassessed stock may still need review.")}</p></div> : <ul>{query.data.items.map((item) => <li key={item.id} data-severity={item.severity}>
            <Link to={stockRiskURL(item)} onClick={() => setOpen(false)}><span className="stock-alert-item-heading"><strong>{item.snapshot.product_name}</strong><StatusBadge value={item.severity} /></span><small>{item.snapshot.branch_name} · {item.snapshot.sku}</small><span>{t(item.snapshot.reason)}</span></Link>
            <small>{t("Evaluated at")}: {formatDate(item.snapshot.evaluated_at, locale)}</small>
            {item.resolved_at ? <small>{t(({ risk_cleared: "Resolved", unassessed: "Forecast unavailable; review stock", severity_changed: "Replaced by a new severity", no_longer_assessed: "No longer tracked" } as const)[item.resolution ?? "risk_cleared"])}</small> : <AcknowledgeAlert item={item} organizationId={organizationId} />}
          </li>)}</ul>}
          <nav className="stock-alert-tools" aria-label={t("Notification pages")}><button type="button" className="secondary-button" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - 20))}>{t("Previous page")}</button><button type="button" className="secondary-button" disabled={query.data.next_offset === null} onClick={() => { if (query.data.next_offset !== null) setOffset(query.data.next_offset); }}>{t("Next page")}</button></nav>
        </>}
      </>}
    </section>}
  </div>;
}
