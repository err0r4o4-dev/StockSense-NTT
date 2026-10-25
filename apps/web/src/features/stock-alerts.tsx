import { Bell, X } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { useI18n } from "../i18n/provider";
import { formatDate } from "../i18n/core";
import { apiRequest } from "../lib/api";
import { useRetainedRequest } from "../lib/use-retained-request";
import { PaginationBar } from "../ui/operational-primitives";
import { healthSchema, stockRiskURL } from "./stock-health/contract";

const alertSchema = z.object({
  id: z.string().uuid(), organization_id: z.string().uuid(), branch_id: z.string().uuid(), product_id: z.string().uuid(),
  severity: z.enum(["critical", "warning"]), snapshot: healthSchema,
  created_at: z.string().datetime({ offset: true }), resolved_at: z.string().datetime({ offset: true }).nullable(),
  resolution: z.enum(["risk_cleared", "unassessed", "severity_changed", "no_longer_assessed"]).nullable(),
  acknowledged_at: z.string().datetime({ offset: true }).nullable(),
}).refine((item) => item.branch_id === item.snapshot.branch_id && item.product_id === item.snapshot.product_id && item.severity === item.snapshot.severity);
const pageSchema = z.object({ items: z.array(alertSchema).max(100), unread_count: z.number().int().safe().nonnegative(), next_offset: z.number().int().nonnegative().nullable() });

export function StockAlerts({ organizationId }: { organizationId: string }) {
  const { t, locale } = useI18n();
  const client = useQueryClient();
  const [open, setOpen] = useState(false);
  const history = false;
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
      <div className="stock-alert-panel-heading"><h2 ref={heading} tabIndex={-1}>{t("Stock notifications")}</h2><button type="button" className="icon-button" aria-label={t("Close notifications")} onClick={close}><X size={18} aria-hidden="true" /></button></div>
      {!organizationId ? <p className="stock-alert-message">{t("Select an organization to view stock alerts.")}</p> : <>
        {(evaluate.isError || (retained.locked && !retained.pending && !evaluate.isPending)) && <div className="stock-alert-message stock-alert-error" role="alert"><p>{t("Stock evaluation could not be confirmed. Retry the original request. The list shows the last saved assessment.")}</p><button type="button" className="stock-alert-text-action" disabled={evaluate.isPending || retained.pending} onClick={() => evaluate.mutate()}>{t("Retry original request")}</button></div>}
        {query.isPending || query.isFetching || evaluate.isPending ? <p className="stock-alert-message" role="status">{t("Loading notifications…")}</p> : query.isError ? <div className="stock-alert-message stock-alert-error" role="alert"><p>{t("Unable to load stock notifications.")}</p><button type="button" className="stock-alert-text-action" onClick={() => void query.refetch()}>{t("Retry notifications")}</button></div> : ready && <>
          {query.data.items.length === 0 ? <p className="stock-alert-message">{t("No active stock alerts. Unassessed stock may still need review.")}</p> : <ul>{query.data.items.map((item) => <li key={item.id} data-severity={item.severity}>
            <Link to={stockRiskURL(item)} onClick={() => setOpen(false)}>
              <span className="stock-alert-item-heading"><strong>{item.snapshot.product_name}</strong><span className="stock-alert-level">{t(item.severity === "critical" ? "Critical" : "Warning")}</span></span>
              <span className="stock-alert-context">{item.snapshot.branch_name} · {item.snapshot.sku}</span>
              <span className="stock-alert-reason">{t(item.snapshot.reason)}</span>
              <small className="stock-alert-time">{t("Evaluated at")}: <time dateTime={item.snapshot.evaluated_at}>{formatDate(item.snapshot.evaluated_at, locale)}</time></small>
            </Link>
          </li>)}</ul>}
          {(offset > 0 || query.data.next_offset !== null) && <PaginationBar label={t("Notification pages")} page={Math.floor(offset / 20) + 1} previousDisabled={offset === 0} nextDisabled={query.data.next_offset === null} onPrevious={() => setOffset(Math.max(0, offset - 20))} onNext={() => { if (query.data.next_offset !== null) setOffset(query.data.next_offset); }} />}
        </>}
      </>}
    </section>}
  </div>;
}
