import { createContext, Suspense, useContext, useEffect, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { useQueryClient } from "@tanstack/react-query";
import { Radio, WifiOff } from "lucide-react";
import { z } from "zod";
import { ApiError } from "../../lib/api";
import { useI18n } from "../../i18n/provider";
import { concealServerData, isServerData, revalidateServerData, viewingOlderPage } from "./queries";
import { connectRealtime, type ConnectionState, type RevisionSnapshot } from "./transport";
import "./live-data.css";
import { readCurrentAccess } from "./access";

type State = ConnectionState | "offline" | "paused";
type LiveContext = { state: State; pending: boolean; blocked: boolean; protected: boolean; checkedAt: number; apply: () => void; reconnect: () => void };
// Undefined means a standalone feature; null is a workspace awaiting organization selection.
const Context = createContext<LiveContext | null | undefined>(undefined);
const identity = z.object({ subject: z.string().trim().min(1), memberships: z.array(z.object({
  organization_id: z.string().uuid(), role: z.enum(["organization_admin", "purchasing_manager", "branch_manager", "inventory_operator", "viewer"]), branch_ids: z.array(z.string().uuid()).max(500),
}).passthrough()).max(500) }).passthrough();
const organizations = z.object({ items: z.array(z.object({ id: z.string().uuid() }).passthrough()).max(500) });

export function LiveDataProvider(props: { organizationId: string; children: ReactNode; hasDraft?: () => boolean }) {
  return <WorkspaceLiveData {...props} />;
}

function WorkspaceLiveData({ organizationId, children, hasDraft }: { organizationId: string; children: ReactNode; hasDraft?: () => boolean }) {
  const client = useQueryClient();
  const [state, setState] = useState<State>("connecting");
  const [pending, setPending] = useState(false); const [blocked, setBlocked] = useState(false);
  const [protectedWork, setProtectedWork] = useState(false); const [checkedAt, setCheckedAt] = useState(0);
  const [retry, setRetry] = useState(0);
  const latestDraft = useRef(hasDraft); latestDraft.current = hasDraft;
  const apply = useRef<() => void>(() => undefined);

  useEffect(() => {
    if (!organizationId) return;
    setState("connecting"); setPending(false); if (!retry) setBlocked(false); setCheckedAt(0); setProtectedWork(false);
    let disposed = false; let denied = false; let source: AbortController | undefined;
    const lifetime = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let reconnectTimer: ReturnType<typeof setTimeout> | undefined; let accessFailures = 0;
    let latest: RevisionSnapshot | undefined;
    let appliedRevision = ""; let mustResync = false; let updating = false; let recovering = false;
    let authorizedScope = retry ? "" : client.getQueryData<string>(["realtime-scope", organizationId]) ?? "";
    let rememberedSubject = (client.getQueryData<{ subject?: string }>(["me"]))?.subject;

    const protectedNow = () => Boolean(latestDraft.current?.()
      || document.querySelector('dialog[open], [data-navigation-dirty="true"], [data-navigation-busy="true"], [data-navigation-uncertain="true"]')
      || client.isMutating()
      || client.getQueryCache().findAll({ predicate: (query) => query.queryKey[1] === organizationId
        && /attempt|recovery/.test(String(query.queryKey[0])) && query.state.data != null }).length);

    const stopAccess = async (status: number) => {
      denied = true; source?.abort(); flushSync(() => { setState("denied"); setBlocked(true); }); clearTimeout(timer); clearTimeout(reconnectTimer);
      await concealServerData(client, organizationId, status);
      if (status === 401 && !disposed) client.setQueryData(["me"], null);
    };

    const flush = async (explicit = false) => {
      if (disposed || denied || recovering || updating || !latest || authorizedScope !== latest.scope) return;
      const protectedWork = protectedNow(); setProtectedWork(protectedWork);
      if (!mustResync && latest.revision === appliedRevision) { setPending(false); return; }
      const olderPage = viewingOlderPage(client, organizationId) || Array.from(document.querySelectorAll<HTMLElement>("[data-live-page]")).some((node) => Number(node.dataset.livePage) > 1);
      if (protectedWork || (!explicit && olderPage)) { setPending(true); return; }
      updating = true;
      const revision = latest.revision; mustResync = false;
      try {
        await revalidateServerData(client, organizationId);
        if (disposed || denied) return;
        appliedRevision = revision; setPending(latest.revision !== revision);
      } finally {
        updating = false;
        if (!disposed && !denied && latest && (latest.revision !== appliedRevision || mustResync)) schedule();
      }
    };

    function schedule() {
      if (disposed || denied || timer) return;
      timer = setTimeout(() => { timer = undefined; void flush(); }, 300);
    }

    const verifyAccess = async () => {
      if (recovering || disposed || denied || !latest) return;
      recovering = true;
      try {
        while (!disposed && !denied && latest && authorizedScope !== latest.scope) {
          const scope = latest.scope;
          // Conceal every previous scope (including inactive pages) before awaiting the server.
          flushSync(() => setBlocked(true));
          await concealServerData(client, organizationId, 403);
          await client.cancelQueries({ queryKey: ["me"], exact: true });
          const [account, choices] = await readCurrentAccess(lifetime.signal);
          if (disposed || denied) return;
          const me = identity.parse(account); const orgs = organizations.parse(choices);
          if (rememberedSubject && rememberedSubject !== me.subject) { await stopAccess(401); return; }
          if (!me.memberships.some((entry) => entry.organization_id === organizationId) || !orgs.items.some((entry) => entry.id === organizationId)) { await stopAccess(403); return; }
          if (latest.scope !== scope) continue;
          rememberedSubject = me.subject;
          client.setQueryData(["me"], account); client.setQueryData(["organizations"], choices);
          authorizedScope = scope; accessFailures = 0; client.setQueryData(["realtime-scope", organizationId], scope);
          // Refetch scope-concealed reads even if their prior error was an access denial.
          await client.refetchQueries({ predicate: (query) => isServerData(query.queryKey, organizationId) && query.isActive() }, { cancelRefetch: true });
          if (!disposed && !denied && latest.scope === scope) { setBlocked(false); mustResync = true; }
        }
      } catch (error) {
        if (!disposed) {
          if (error instanceof ApiError && [401, 403].includes(error.status)) await stopAccess(error.status);
          else {
            setState("reconnecting"); source?.abort();
            reconnectTimer = setTimeout(start, Math.min(30_000, 1000 * 2 ** Math.min(accessFailures++, 5)));
          }
        }
      } finally { recovering = false; if (!disposed && !denied) schedule(); }
    };

    const start = () => {
      clearTimeout(reconnectTimer);
      source?.abort(); source = undefined;
      if (disposed || denied) return;
      if (!navigator.onLine) { setState("offline"); return; }
      if (document.visibilityState === "hidden") { setState("paused"); return; }
      source = new AbortController(); const active = source;
      void connectRealtime({ organizationId, signal: active.signal,
        onState: (next) => { if (!disposed && source === active && !active.signal.aborted) setState(next); },
        onSnapshot: (snapshot, resync) => {
          if (disposed || source !== active || active.signal.aborted) return;
          setCheckedAt(Date.now()); latest = snapshot; mustResync ||= resync;
          if (authorizedScope !== snapshot.scope) void verifyAccess();
          else schedule();
        },
        onDenied: (status) => { if (!disposed && source === active) void stopAccess(status); },
      });
    };
    apply.current = () => { void flush(true); };
    const changed = () => { if (disposed) return; setProtectedWork(protectedNow()); schedule(); };
    const observer = new MutationObserver(changed);
    observer.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["open", "data-navigation-dirty", "data-navigation-busy", "data-navigation-uncertain"] });
    const unsubscribe = client.getQueryCache().subscribe(changed);
    const unsubscribeMutations = client.getMutationCache().subscribe(changed);
    document.addEventListener("input", changed);
    document.addEventListener("visibilitychange", start); window.addEventListener("online", start); window.addEventListener("offline", start);
    start();
    return () => {
      disposed = true; lifetime.abort(); source?.abort(); clearTimeout(timer); clearTimeout(reconnectTimer);
      observer.disconnect(); unsubscribe(); unsubscribeMutations();
      document.removeEventListener("input", changed); document.removeEventListener("visibilitychange", start);
      window.removeEventListener("online", start); window.removeEventListener("offline", start);
    };
  }, [client, organizationId, retry]);

  return <Context.Provider value={organizationId ? { state, pending, blocked, protected: protectedWork, checkedAt, apply: () => apply.current(), reconnect: () => setRetry((value) => value + 1) } : null}>{children}</Context.Provider>;
}

// Suspending an already mounted subtree preserves draft state while query caches
// are concealed. React also cleans up native dialog layout effects until access returns.
const pendingAccess = new Promise<never>(() => undefined);
function AccessGate({ blocked, children }: { blocked: boolean; children: ReactNode }) {
  if (blocked) throw pendingAccess;
  return children;
}

export function LiveDataBoundary({ children }: { children: ReactNode }) {
  const live = useContext(Context); const { t } = useI18n();
  return <>{live?.blocked && <p role="status" className="live-access-notice">{t(live.state === "denied" ? "Current access is unavailable. Your draft has been retained." : "Checking current access…")}</p>}<div className="live-data-content" hidden={live?.blocked} inert={live?.blocked}><Suspense fallback={null}><AccessGate blocked={Boolean(live?.blocked)}>{children}</AccessGate></Suspense></div></>;
}

export function LiveDataStatus() {
  const live = useContext(Context); const { t, locale } = useI18n(); if (!live) return null;
  // Transient transport retries run automatically; access recovery stays actionable.
  if (live.state === "reconnecting" && !live.blocked) return null;
  const labels: Record<State, string> = { connecting: "Connecting updates…", live: "Live updates", polling: "Updates every 5 seconds", reconnecting: "Reconnecting updates…", denied: "Update access unavailable", offline: "Offline · showing previously loaded data", paused: "Updates paused" };
  const connected = live.state === "live" || live.state === "polling";
  const reconnecting = live.state === "reconnecting";
  const Icon = connected ? Radio : WifiOff;
  return <div className="live-data-status" data-state={live.state}>
    <span className="live-connection" role="status"><Icon size={15} aria-hidden="true" /><span>{t(labels[live.state])}</span></span>
    {live.checkedAt > 0 && !reconnecting && <time className="live-last-check" dateTime={new Date(live.checkedAt).toISOString()}>{t("Checked at {p0}", { p0: new Intl.DateTimeFormat(locale === "th" ? "th-TH" : "en-US", { hour: "2-digit", minute: "2-digit" }).format(live.checkedAt) })}</time>}
    {live.pending && !reconnecting && <><span role="status">{t("New data available")}</span><button type="button" className="secondary-button" disabled={live.protected || live.blocked} onClick={live.apply}>{t("Update data")}</button>{live.protected && <small>{t("Updates will apply after your current task is finished.")}</small>}</>}
    {(live.state === "denied" || reconnecting) && <button type="button" className="secondary-button" onClick={live.reconnect}>{t("Reconnect updates")}</button>}
  </div>;
}

/** Existing feature-only consumers retain their recovery control outside a live workspace. */
export function LiveRefresh(props: ButtonHTMLAttributes<HTMLButtonElement>) {
  const live = useContext(Context);
  return live !== undefined ? null : <button type="button" {...props} />;
}
