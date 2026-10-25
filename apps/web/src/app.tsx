import { RecordTable } from "./ui/record-table";
import { Select } from "./ui/select";
import { ActionDialog } from "./ui/action-dialog";
import { PageActionProvider, PageActionSlot } from "./ui/page-actions";
import { useNavigationDrawer } from "./use-navigation-drawer";
import { NavigationGuard, useUnsavedChanges } from "./navigation-guard";
import { LanguageSelect } from "./i18n/language-select";
import { WorkspaceHelp } from "./workspace-help";
import { WorkspaceAccount } from "./workspace-account";
import { ErrorText } from "./i18n/error-text";
import { useI18n } from "./i18n/provider";
import { Text } from "./i18n/text";
import { lazy, Suspense, cloneElement, createContext, isValidElement, useCallback, useContext, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Bell, Boxes, Building2, LoaderCircle, Menu, PlusCircle, RotateCcw, Search, ShieldAlert, X } from "lucide-react";
import { Link, useNavigate } from "react-router-dom";
import { TaskNavigation, RouteContext } from "./task-navigation";
import { navigation } from "./navigation";
const DashboardOverview = lazy(() => import("./features/dashboard/dashboard-overview").then((module) => ({ default: module.DashboardOverview })));
const CreateOrganizationForm = lazy(() => import("./features/organizations/create-organization"));
import { ApiError, apiRequest, list } from "./lib/api";
import { LiveDataBoundary, LiveDataProvider, LiveDataStatus } from "./features/realtime/live-data";

type Item = Record<string, unknown> & { id?: string; name?: string; code?: string; created_at?: string };

const workspaceSearchEntries: Array<{ path: string; label: string; parent?: string; Icon: typeof navigation[number]["icon"] }> = navigation.flatMap(({ path, label, icon: Icon, tasks }) => [
  { path, label, Icon },
  ...tasks.filter((task) => !task.hidden).map((task) => ({ path: task.path, label: task.label, parent: label, Icon })),
]);

function ErrorState({ error, retry }: { error: unknown; retry: () => void }) {
  const { t: tr } = useI18n(); const api = error as ApiError; return <div className="state error" role="alert"><ShieldAlert aria-hidden="true" /><div><strong>{api.status === 403 ? tr("Permission required") : tr("Unable to load this data")}</strong><p>{<ErrorText error={error} />}</p></div><button onClick={retry}><Text value="Retry" /></button></div>; }
function EmptyState({ title, children }: { title: string; children: ReactNode }) {
  const { t: tr } = useI18n(); return <div className="state empty"><Boxes aria-hidden="true" /><strong>{tr(title)}</strong><p>{children}</p></div>; }
export function DataState({ query, empty, children }: { query: ReturnType<typeof useQuery<{ items: Item[] }>>; empty: string; children?: ReactNode | ((items: Item[]) => ReactNode) }) { if (query.isPending) return <div className="state" role="status"><LoaderCircle className="loading-icon" aria-hidden="true" size={20} /><Text value="Loading operational data…" /></div>; if (query.isError) return <ErrorState error={query.error} retry={() => void query.refetch()} />; if (!query.data.items.length) return <EmptyState title={empty}><Text value="Records will appear here after they have been added. Check your filters or choose another task." /></EmptyState>; if (typeof children === "function") return <>{children(query.data.items)}</>; const columns = Object.keys(query.data.items[0]).filter((key) => key !== "id").slice(0, 5).map((key) => [key, key.replaceAll("_", " ")] as [string, string]); return <>{children}<RecordTable items={query.data.items} columns={columns} /></>; }

export const fieldClass = "input";
export function Field({ label, error, children }: { label: string; error?: string; children: ReactNode }) {
  const { t: tr } = useI18n();
  const generatedId = useId();
  const control = isValidElement<{ id?: string; "aria-describedby"?: string; "aria-invalid"?: boolean }>(children) ? children : null;
  const controlId = control?.props.id ?? generatedId;
  const errorId = `${controlId}-error`;
  const quantityHelp = /thousandths|1\/1000|ส่วนพัน/.test(label);
  const description = [control?.props["aria-describedby"], error ? errorId : undefined, quantityHelp ? `${controlId}-help` : undefined].filter(Boolean).join(" ");
  return <div className="field"><label htmlFor={controlId}>{tr(label)}</label>{control ? cloneElement(control, { id: controlId, ...(description ? { "aria-describedby": description } : {}), ...(error ? { "aria-invalid": true } : {}) }) : children}{quantityHelp && <small id={`${controlId}-help`} className="quantity-entry-help">{tr("Quantity entry: 1,000 equals 1 product unit. Decimals are not accepted in this field.")}</small>}{error && <small id={errorId} role="alert">{tr(error)}</small>}</div>;
}

export { RecordTable } from "./ui/record-table";

const organizationStorageKey = "stocksense.organizationId";
export function OrganizationContext({ children }: { children: ReactNode }) {
  const [organizationId, updateOrganizationId] = useState(() => {
    try { return sessionStorage.getItem(organizationStorageKey) ?? ""; } catch { return ""; }
  });
  const setOrganizationId = useCallback((value: string) => {
    updateOrganizationId(value);
    try {
      if (value) sessionStorage.setItem(organizationStorageKey, value);
      else sessionStorage.removeItem(organizationStorageKey);
    } catch { return; }
  }, []);
  return <OrgContext.Provider value={{ organizationId, setOrganizationId }}>{children}</OrgContext.Provider>;
}
const OrgContext = createContext<{ organizationId: string; setOrganizationId: (value: string) => void }>({ organizationId: "", setOrganizationId: () => undefined });
export function useOrganization() { return useContext(OrgContext); }

function OrganizationPicker() {
  const { t: tr } = useI18n();
  const { organizationId, setOrganizationId } = useOrganization();
  const [creating, setCreating] = useState(false);
  const orgs = useQuery({ queryKey: ["organizations"], queryFn: () => list<Item>("/organizations", "") });
  const organizations = orgs.isError ? [] : orgs.data?.items ?? [];
  const organizationError = orgs.error instanceof ApiError && [401, 403].includes(orgs.error.status) ? "Permission required" : "Choices could not be loaded. Retry the page.";
  const roleLabel = (role: string) => { const label = tr(role); return label === role ? role.replaceAll("_", " ").replace(/^./, (letter) => letter.toUpperCase()) : label; };
  return <section className="organization">
    <div className="organization-field">
      <Building2 aria-hidden="true" className="organization-icon" size={23} />
      <label className="visually-hidden" htmlFor="organization"><Text value="Organization" /></label>
      <Select id="organization" optionIcon={Building2} disabled={orgs.isPending || orgs.isError} aria-busy={orgs.isPending} title={orgs.isError ? tr(organizationError) : undefined} value={organizationId} onChange={(event) => setOrganizationId(event.target.value)}>
      <option value="">{tr(orgs.isPending ? "Loading choices…" : orgs.isError ? organizationError : organizations.length ? "Choose an organization" : "No organizations available.")}</option>
      {organizations.map((org) => <option key={String(org.id)} value={String(org.id)} data-description={org.role ? roleLabel(String(org.role)) : undefined}>{String(org.name ?? org.id)}</option>)}
      </Select>
    </div>
    {orgs.isError && <button type="button" className="icon-button" aria-label={tr("Retry loading choices")} title={tr("Retry loading choices")} onClick={() => void orgs.refetch()}><RotateCcw size={18} aria-hidden="true" /></button>}
    <button className="organization-toggle" aria-label={tr("New organization")} title={tr("New organization")} aria-expanded={creating} aria-controls="organization-create" onClick={() => setCreating(!creating)}><PlusCircle aria-hidden="true" size={21} /></button>
    <ActionDialog id="organization-create" title="Create organization" open={creating} onOpenChange={setCreating}>{creating && <Suspense fallback={<p role="status"><Text value="Loading page…" /></p>}><CreateOrganizationForm onSuccess={() => setCreating(false)} /></Suspense>}</ActionDialog>
  </section>;
}

function WorkspaceSearch() {
  const { t: tr, locale } = useI18n();
  const navigate = useNavigate();
  const searchId = useId();
  const searchRef = useRef<HTMLFormElement>(null);
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const closeSearch = useCallback(() => {
    setOpen(false);
    setQuery("");
  }, []);

  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      if (!searchRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    const shortcut = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey || event.key.toLowerCase() !== "k") return;
      const target = event.target;
      if (target instanceof HTMLElement && (target.closest("[inert], dialog[open]") || (!searchRef.current?.contains(target) && target.closest("input, textarea, select, [contenteditable]:not([contenteditable='false'])")))) return;
      if (searchRef.current?.closest("[inert]")) return;
      event.preventDefault();
      searchRef.current?.querySelector("input")?.focus();
      setOpen(true);
    };
    document.addEventListener("keydown", shortcut);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", shortcut);
    };
  }, []);

  const entries = workspaceSearchEntries.map((entry) => ({
    ...entry,
    displayLabel: tr(entry.label),
    displayParent: entry.parent ? tr(entry.parent) : undefined,
  }));
  const normalizedQuery = query.trim().toLocaleLowerCase(locale === "th" ? "th-TH" : "en-US");
  const matches = entries.filter((entry) => {
    if (!normalizedQuery) return true;
    return [entry.label, entry.displayLabel, entry.parent, entry.displayParent].filter(Boolean).some((value) => value!.toLocaleLowerCase(locale === "th" ? "th-TH" : "en-US").includes(normalizedQuery));
  });
  const visibleEntries = normalizedQuery ? matches : matches.slice(0, 8);

  const goToMatch = (path: string) => {
    navigate(path);
    closeSearch();
  };

  return <form ref={searchRef} className="workspace-search" role="search" onSubmit={(event) => {
    event.preventDefault();
    if (normalizedQuery && matches.length === 1) goToMatch(matches[0].path);
  }}>
    <label className="visually-hidden" htmlFor={searchId}>{tr("Search workspace")}</label>
    <div className="workspace-search-input">
      <Search aria-hidden="true" size={18} />
      <input id={searchId} type="search" value={query} autoComplete="off" placeholder={tr("Search navigation and tasks")} aria-controls={`${searchId}-results`} aria-expanded={open} onFocus={() => setOpen(true)} onChange={(event) => { setQuery(event.target.value); setOpen(true); }} onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          setOpen(false);
        }
      }} />
      {query && <button type="button" className="workspace-search-clear" aria-label={tr("Clear workspace search")} onClick={() => { setQuery(""); setOpen(true); }}><X aria-hidden="true" size={16} /></button>}
      {!query && <kbd className="workspace-search-shortcut" aria-hidden="true">Ctrl K / ⌘K</kbd>}
    </div>
    {open && <div id={`${searchId}-results`} className="workspace-search-results" aria-label={tr(normalizedQuery ? "Search results" : "Quick access")}>
      <p className="workspace-search-heading">{tr(normalizedQuery ? "Search results" : "Quick access")}</p>
      {visibleEntries.length ? <ul>{visibleEntries.map((entry) => {
        const Icon = entry.Icon;
        return <li key={entry.path}><Link to={entry.path} onClick={() => closeSearch()}><Icon aria-hidden="true" size={17} /><span><strong>{entry.displayLabel}</strong>{entry.displayParent && <small>{entry.displayParent}</small>}</span></Link></li>;
      })}</ul> : <p className="workspace-search-empty">{tr("No workspace items match that search.")}</p>}
    </div>}
  </form>;
}

export function Shell({ children }: { children: ReactNode }) {
  const { t: tr } = useI18n();
  const [open, setOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const closeNavigation = useCallback(() => setOpen(false), []);
  const drawer = useNavigationDrawer(open, closeNavigation);
  const navigationVisible = drawer.mobile ? open : !collapsed;
  const { organizationId, setOrganizationId } = useOrganization();
  const draftProtection = useUnsavedChanges(organizationId);
  const queryClient = useQueryClient();
  const logout = useMutation({
    mutationFn: async () => {
      const response = await fetch("/auth/logout", { method: "POST", credentials: "include" });
      if (!response.ok) throw new Error("Unable to sign out. Please try again.");
    },
    onSuccess: async () => {
      await queryClient.cancelQueries();
      setOrganizationId("");
      queryClient.removeQueries({ predicate: (query) => query.queryKey[0] !== "me" });
      queryClient.setQueryData(["me"], null);
      queryClient.getMutationCache().clear();
    },
  });
  return <LiveDataProvider organizationId={organizationId} hasDraft={draftProtection.hasChanges}><div className={collapsed ? "app-shell nav-collapsed" : "app-shell"}>
    <a className="skip-link" href="#main"><Text value="Skip to content" /></a>
    <header className="workspace-header" inert={drawer.mobile && open}>
      <div className="workspace-header-main">
        <Link className="workspace-brand" to="/dashboard" aria-label={tr("Go to dashboard")}><img className="brand-mark" alt="" width={40} height={55} src="/brand/stocksense-mark.svg" /><span><strong><Text value="StockSense" /></strong><small><Text value="Inventory intelligence" /></small></span></Link>
        <WorkspaceSearch />
        <OrganizationPicker />
        <div className="workspace-utilities">
          <button type="button" className="icon-button notifications-unavailable" aria-disabled="true" aria-label={tr("Notifications are not available yet")} title={tr("Notifications are not available yet")}><Bell aria-hidden="true" size={22} /><span className="notification-tooltip" aria-hidden="true">{tr("Notifications are not available yet")}</span></button>
          <div className="workspace-language"><LanguageSelect /></div>
        </div>
        <WorkspaceAccount pending={logout.isPending} failed={logout.isError} hasUnsavedChanges={draftProtection.hasChanges} onSignOut={() => logout.mutate()} />
      </div>
      <div className="workspace-header-subbar">
        <div className="workspace-location">
          <button ref={drawer.trigger} className="icon-button menu" aria-controls="primary-sidebar" aria-expanded={navigationVisible} title={tr(navigationVisible ? "Close navigation" : "Open navigation")} aria-label={tr(navigationVisible ? "Close navigation" : "Open navigation")} onClick={() => drawer.mobile ? (open ? closeNavigation() : setOpen(true)) : setCollapsed((value) => !value)}><Menu aria-hidden="true" /></button>
          <RouteContext />
        </div>
        <div className="workspace-live-utilities"><LiveDataStatus /><WorkspaceHelp /></div>
      </div>
    </header>
    {open && drawer.mobile && <div className="navigation-backdrop" aria-hidden="true" onClick={closeNavigation} />}
    <aside ref={drawer.aside} id="primary-sidebar" inert={(drawer.mobile && !open) || (!drawer.mobile && collapsed)} className={open ? "sidebar open" : "sidebar"}>
      <button className="icon-button close" aria-label={tr("Close navigation")} onClick={closeNavigation}><X /></button>
      <TaskNavigation onNavigate={closeNavigation} />
    </aside>
    <div className="content" inert={drawer.mobile && open}>
      <NavigationGuard key={organizationId} protection={draftProtection} />
      <main id="main" tabIndex={-1}><LiveDataBoundary>{children}</LiveDataBoundary></main>
    </div>
  </div></LiveDataProvider>;
}

export function Dashboard() {
  const { organizationId } = useOrganization();
  const query = useQuery({ queryKey: ["dashboard", organizationId], enabled: Boolean(organizationId), queryFn: () => apiRequest<Item>("/dashboard", { organizationId }) });
  return <Page className="dashboard-page" title="Dashboard" description="A real-time overview of sales, inventory and branch operations.">
    {!organizationId ? <p role="status"><Text value="Select an organization to view its dashboard." /></p>
      : query.isPending ? <div className="state" role="status"><LoaderCircle className="loading-icon" aria-hidden="true" size={20} /><Text value="Loading dashboard…" /></div>
      : query.isError ? <ErrorState error={query.error} retry={() => void query.refetch()} />
      : <Suspense fallback={<p role="status"><Text value="Loading page…" /></p>}><DashboardOverview key={organizationId} data={query.data} /></Suspense>}
  </Page>;
}

export function Page({ title, description, actions, className = "", children }: { title: string; description?: string; actions?: ReactNode; className?: string; children: ReactNode }) {
  const { t: tr } = useI18n();
  const heading = <><h1 tabIndex={-1}>{tr(title)}</h1>{description && <p>{tr(description)}</p>}</>;
  return <PageActionProvider><section className={`page ${className}`.trim()}>
    <div className="page-title page-title-with-actions">
      <div className="page-title-copy">{heading}</div><PageActionSlot>{actions}</PageActionSlot>
    </div>
    {children}
  </section></PageActionProvider>;
}

const DeferredCatalog = lazy(() => import("./features/products/catalog-page").then((module) => ({ default: module.Catalog })));
export function Catalog({ view }: { view?: string } = {}) {
  return <Suspense fallback={<div className="state" role="status"><LoaderCircle className="loading-icon" aria-hidden="true" /><Text value="Loading page…" /></div>}><DeferredCatalog view={view} /></Suspense>;
}
