import { useNavigationDrawer } from "./use-navigation-drawer";
import { NavigationGuard } from "./navigation-guard";
import { formatNumber, formatDate, type Locale } from "./i18n/core";
import { LanguageSelect } from "./i18n/language-select";
import { WorkspaceHelp } from "./workspace-help";
import { ErrorText } from "./i18n/error-text";
import { useI18n } from "./i18n/provider";
import { Text } from "./i18n/text";
import { cloneElement, createContext, isValidElement, useCallback, useContext, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Bell, Boxes, Building2, ChevronDown, LogOut, Menu, PlusCircle, Search, ShieldAlert, UserRound, X } from "lucide-react";
import { Link, useNavigate } from "react-router-dom";
import { TaskNavigation, RouteContext } from "./task-navigation";
import { navigation } from "./navigation";
import { CatalogTasks } from "./features/products/catalog-tasks";
import { z } from "zod";
import { SalesTrend } from "./features/dashboard/sales-trend";
import { ApiError, apiRequest, list } from "./lib/api";
import { CatalogCreation } from "./features/products/catalog-create";
import { CatalogDirectory } from "./features/products/catalog-directory";
import { ProductMetadata } from "./features/products/product-metadata";
import { SupplierCatalog } from "./features/products/supplier-catalog";

type Item = Record<string, unknown> & { id?: string; name?: string; code?: string; created_at?: string };

const workspaceSearchEntries: Array<{ path: string; label: string; parent?: string; Icon: typeof navigation[number]["icon"] }> = navigation.flatMap(({ path, label, icon: Icon, tasks }) => [
  { path, label, Icon },
  ...tasks.map((task) => ({ path: task.path, label: task.label, parent: label, Icon })),
]);

function ErrorState({ error, retry }: { error: unknown; retry: () => void }) {
  const { t: tr } = useI18n(); const api = error as ApiError; return <div className="state error" role="alert"><ShieldAlert aria-hidden="true" /><div><strong>{api.status === 403 ? tr("Permission required") : tr("Unable to load this data")}</strong><p>{<ErrorText error={error} />}</p></div><button onClick={retry}><Text value="Retry" /></button></div>; }
function EmptyState({ title, children }: { title: string; children: ReactNode }) {
  const { t: tr } = useI18n(); return <div className="state empty"><Boxes aria-hidden="true" /><strong>{tr(title)}</strong><p>{children}</p></div>; }
export function DataState({ query, empty, children }: { query: ReturnType<typeof useQuery<{ items: Item[] }>>; empty: string; children?: ReactNode | ((items: Item[]) => ReactNode) }) { if (query.isPending) return <div className="state" role="status"><Text value="Loading operational data…" /></div>; if (query.isError) return <ErrorState error={query.error} retry={() => void query.refetch()} />; if (!query.data.items.length) return <EmptyState title={empty}><Text value="Create the first record when the operational source is ready." /></EmptyState>; if (typeof children === "function") return <>{children(query.data.items)}</>; const columns = Object.keys(query.data.items[0]).filter((key) => key !== "id").slice(0, 5).map((key) => [key, key.replaceAll("_", " ")] as [string, string]); return <>{children}<RecordTable items={query.data.items} columns={columns} /></>; }

export const fieldClass = "input";
export function Field({ label, error, children }: { label: string; error?: string; children: ReactNode }) {
  const { t: tr } = useI18n();
  const generatedId = useId();
  const control = isValidElement<{ id?: string; "aria-describedby"?: string; "aria-invalid"?: boolean }>(children) ? children : null;
  const controlId = control?.props.id ?? generatedId;
  const errorId = `${controlId}-error`;
  return <div className="field"><label htmlFor={controlId}>{tr(label)}</label>{control ? cloneElement(control, { id: controlId, ...(error ? { "aria-invalid": true, "aria-describedby": [control.props["aria-describedby"], errorId].filter(Boolean).join(" ") } : {}) }) : children}{error && <small id={errorId} role="alert">{tr(error)}</small>}</div>;
}

export function RecordTable({ items, columns }: { items: Item[]; columns: Array<[string, string]> }) {
  const { t: tr, locale } = useI18n(); return <div className="table-wrap"><table><thead><tr>{columns.map(([key, label]) => <th key={key}>{tr(label)}</th>)}</tr></thead><tbody>{items.map((item, index) => <tr key={String(item.id ?? index)}>{columns.map(([key]) => <td key={key}>{["status", "kind", "severity", "role"].includes(key) ? tr(formatValue(item[key], locale, key)) : formatValue(item[key], locale, key)}</td>)}</tr>)}</tbody></table></div>; }
function formatValue(value: unknown, locale: Locale, key: string) { if (typeof value === "number") return formatNumber(value, locale); if (typeof value === "string" && /(?:_at|_date)$/.test(key)) return formatDate(value, locale); return value === null || value === undefined || value === "" ? "—" : typeof value === "object" ? JSON.stringify(value) : String(value); }

function CreateForm({ title, action, schema, children, onSuccess }: { title: string; action: string; schema: z.ZodObject<z.ZodRawShape>; children: (register: ReturnType<typeof useForm>["register"], errors: ReturnType<typeof useForm>["formState"]["errors"]) => ReactNode; onSuccess?: () => void }) {
  const { t: tr } = useI18n();
  const { organizationId } = useOrganization(); const queryClient = useQueryClient();
  const form = useForm({ resolver: zodResolver(schema) });
  const mutation = useMutation({ mutationFn: (values: Record<string, unknown>) => apiRequest(action, { method: "POST", body: values, organizationId: action === "/organizations" ? undefined : organizationId }), onSuccess: () => { form.reset(); queryClient.invalidateQueries(); onSuccess?.(); } });
  return <form className="panel form-panel" noValidate onSubmit={form.handleSubmit((values) => mutation.mutate(values))}><div className="panel-heading"><h2>{tr(title)}</h2><p><Text value="Required values are sent directly to the operational API." /></p></div>{children(form.register, form.formState.errors)}{mutation.isError && <p className="form-error" role="alert">{<ErrorText error={(mutation.error as Error)} />}</p>}<button className="button" type="submit" disabled={mutation.isPending}>{mutation.isPending ? tr("Saving…") : title}</button></form>;
}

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
  return <section className="organization">
    <div className="organization-field">
      <Building2 aria-hidden="true" className="organization-icon" size={23} />
      <label className="visually-hidden" htmlFor="organization"><Text value="Organization" /></label>
      <select id="organization" value={organizationId} onChange={(event) => setOrganizationId(event.target.value)}>
      <option value=""><Text value="Choose an organization" /></option>
      {orgs.data?.items.map((org) => <option key={String(org.id)} value={String(org.id)}>{String(org.name ?? org.id)}{org.role ? ` (${String(org.role)})` : ""}</option>)}
      </select>
    </div>
    <button className="organization-toggle" aria-label={tr("New organization")} title={tr("New organization")} aria-expanded={creating} aria-controls="organization-create" onClick={() => setCreating(!creating)}><PlusCircle aria-hidden="true" size={21} /></button>
    {creating && <div id="organization-create"><CreateForm title={tr("Create organization")} action="/organizations" onSuccess={() => setCreating(false)} schema={z.object({ name: z.string().min(2, "Enter an organization name."), currency: z.string().length(3, "Use a 3-letter currency code.") })}>
      {(register, errors) => <><Field label={tr("Organization name")} error={errors.name?.message as string}><input className={fieldClass} {...register("name")} /></Field><Field label={tr("Currency")} error={errors.currency?.message as string}><input className={fieldClass} placeholder="THB" {...register("currency")} /></Field></>}
    </CreateForm></div>}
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
  return <div className={collapsed ? "app-shell nav-collapsed" : "app-shell"}>
    <a className="skip-link" href="#main"><Text value="Skip to content" /></a>
    <header className="workspace-header" inert={drawer.mobile && open}>
      <div className="workspace-header-main">
        <Link className="workspace-brand" to="/dashboard" aria-label={tr("Go to dashboard")}><img className="brand-mark" alt="" width={40} height={55} src="/brand/stocksense-mark.svg" /><span><strong><Text value="StockSense" /></strong><small><Text value="Inventory intelligence" /></small></span></Link>
        <WorkspaceSearch />
        <OrganizationPicker />
        <div className="workspace-utilities">
          <button type="button" className="icon-button notifications-unavailable" aria-disabled="true" aria-label={tr("Notifications are not available yet")} title={tr("Notifications are not available yet")}><Bell aria-hidden="true" size={22} /><span className="notification-tooltip" aria-hidden="true">{tr("Notifications are not available yet")}</span></button>
          <Link className="account-link" to="/settings" aria-label={tr("Account settings")}><UserRound aria-hidden="true" size={21} /><ChevronDown aria-hidden="true" size={15} /></Link>
        </div>
        <div className="workspace-language"><LanguageSelect /></div>
      </div>
      <div className="workspace-header-subbar">
        <div className="workspace-location">
          <button ref={drawer.trigger} className="icon-button menu" aria-controls="primary-sidebar" aria-expanded={navigationVisible} aria-label={tr(navigationVisible ? "Close navigation" : "Open navigation")} onClick={() => drawer.mobile ? (open ? closeNavigation() : setOpen(true)) : setCollapsed((value) => !value)}><Menu aria-hidden="true" /></button>
          <RouteContext />
        </div>
        <WorkspaceHelp />
      </div>
    </header>
    {open && drawer.mobile && <div className="navigation-backdrop" aria-hidden="true" onClick={closeNavigation} />}
    <aside ref={drawer.aside} id="primary-sidebar" inert={(drawer.mobile && !open) || (!drawer.mobile && collapsed)} className={open ? "sidebar open" : "sidebar"}>
      <button className="icon-button close" aria-label={tr("Close navigation")} onClick={closeNavigation}><X /></button>
      <TaskNavigation onNavigate={closeNavigation} />
      <button className="logout" disabled={logout.isPending} onClick={() => logout.mutate()}><LogOut aria-hidden="true" size={19} />{logout.isPending ? tr("Signing out…") : tr("Sign out")}</button>
      {logout.isError && <p role="alert"><Text value="Unable to sign out. Please try again." /></p>}
    </aside>
    <div className="content" inert={drawer.mobile && open}>
      <NavigationGuard key={organizationId} />
      <main id="main" tabIndex={-1}>{children}</main>
    </div>
  </div>;
}

export function Dashboard() {
  const { t: tr, locale } = useI18n(); const { organizationId } = useOrganization(); const query = useQuery({ queryKey: ["dashboard", organizationId], enabled: Boolean(organizationId), queryFn: () => apiRequest<Item>("/dashboard", { organizationId }) }); if (!organizationId) return <Page title={tr("Dashboard")}><p role="status"><Text value="Select an organization to view its dashboard." /></p></Page>; if (query.isPending) return <Page title={tr("Dashboard")}><div className="state"><Text value="Loading dashboard…" /></div></Page>; if (query.isError) return <Page title={tr("Dashboard")}><ErrorState error={query.error} retry={() => void query.refetch()} /></Page>; const data = query.data; const metrics = Object.entries(data).filter(([, value]) => typeof value === "number"); const series = Array.isArray(data.sales_series) ? data.sales_series as Array<Record<string, unknown>> : []; return <Page title={tr("Dashboard")} description={tr("Live operating signals from the API. No metrics are calculated in this browser.")}><div className="metrics">{metrics.length ? metrics.map(([key, value]) => <article className="metric" key={key}><span>{tr(key.replaceAll("_", " "))}</span><strong>{formatNumber(value as number, locale)}</strong></article>) : <EmptyState title={tr("No dashboard metrics yet")}><Text value="The dashboard will show measures when the API provides them." /></EmptyState>}</div><SalesTrend series={series} /></Page>; }

export function Page({ title, description, children }: { title: string; description?: string; children: ReactNode }) {
  const { t: tr } = useI18n(); return <section className="page"><div className="page-title"><h1 tabIndex={-1}>{tr(title)}</h1>{description && <p>{tr(description)}</p>}</div>{children}</section>; }

function OrganizationCatalog() {
  const { t: tr } = useI18n();
  return <Page title={tr("Catalog")} description={tr("Define products and suppliers before stocking or purchasing.")}>
    <CatalogCreation />
    <ProductMetadata />
    <SupplierCatalog />
    <CatalogDirectory resource="products" />
    <CatalogDirectory resource="suppliers" />
  </Page>;
}

export function Catalog({ view }: { view?: string } = {}) {
  const { organizationId } = useOrganization();
  return view ? <CatalogTasks key={`${organizationId}:${view}`} view={view} /> : <OrganizationCatalog key={organizationId} />;
}
