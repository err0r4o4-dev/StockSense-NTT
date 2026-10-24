import { Select } from "./ui/select";
import { ActionDialog, DialogSubmit, useActionDialog, useDialogForm } from "./ui/action-dialog";
import { useNavigationDrawer } from "./use-navigation-drawer";
import { NavigationGuard, useUnsavedChanges } from "./navigation-guard";
import { formatNumber, formatDate, formatQuantity, type Locale } from "./i18n/core";
import { StatusBadge } from "./ui/status-badge";
import { LanguageSelect } from "./i18n/language-select";
import { WorkspaceHelp } from "./workspace-help";
import { WorkspaceAccount } from "./workspace-account";
import { ErrorText } from "./i18n/error-text";
import { useI18n } from "./i18n/provider";
import { Text } from "./i18n/text";
import { cloneElement, createContext, isValidElement, useCallback, useContext, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Bell, Boxes, Building2, LoaderCircle, Menu, PlusCircle, RotateCcw, Search, ShieldAlert, X } from "lucide-react";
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

export function RecordTable({ items, columns, label = "Data records" }: { items: Item[]; columns: Array<[string, string]>; label?: string }) {
  const { t: tr, locale } = useI18n();
  return <div className="table-wrap" role="region" tabIndex={0} aria-label={tr(label)}><table>
    <caption className="sr-only">{tr(label)}</caption>
    <thead><tr>{columns.map(([key, title]) => <th scope="col" key={key} className={items.some((item) => typeof item[key] === "number") ? "numeric-cell" : undefined}>{tr(title)}</th>)}</tr></thead>
    <tbody>{items.map((item, index) => <tr key={String(item.id ?? index)}>{columns.map(([key]) => <td key={key} className={typeof item[key] === "number" ? "numeric-cell" : undefined}>{typeof item[key] === "string" && ["status", "severity"].includes(key) ? <StatusBadge value={String(item[key])} /> : <RecordValue value={item[key]} locale={locale} name={key} />}</td>)}</tr>)}</tbody>
  </table></div>;
}

function RecordValue({ value, locale, name }: { value: unknown; locale: Locale; name: string }) {
  const { t } = useI18n();
  if (value === null || value === undefined || value === "") return <>—</>;
  if (typeof value === "number") return <>{Number.isSafeInteger(value) && name.endsWith("_milli") ? formatQuantity(value, locale) : formatNumber(value, locale)}</>;
  if (typeof value === "boolean") return <>{t(value ? "Yes" : "No")}</>;
  if (typeof value === "object") return <details className="record-details"><summary>{t("View details")}</summary><dl>{Object.entries(value).map(([key, nested]) => <div key={key}><dt>{t(key.replaceAll("_", " "))}</dt><dd><RecordValue value={nested} locale={locale} name={key} /></dd></div>)}</dl></details>;
  if (typeof value === "string" && /(?:_at|_date)$/.test(name)) return <time dateTime={value}>{formatDate(value, locale)}</time>;
  return <>{["kind", "role"].includes(name) ? t(String(value)) : String(value)}</>;
}

function CreateForm({ title, action, schema, children, onSuccess }: { title: string; action: string; schema: z.ZodObject<z.ZodRawShape>; children: (register: ReturnType<typeof useForm>["register"], errors: ReturnType<typeof useForm>["formState"]["errors"]) => ReactNode; onSuccess?: () => void }) {
  const { t: tr } = useI18n();
  const dialog = useActionDialog();
  const { organizationId } = useOrganization(); const queryClient = useQueryClient();
  const form = useForm({ resolver: zodResolver(schema) });
  const [attempt, setAttempt] = useState<{ values: Record<string, unknown>; key: string; uncertain?: boolean } | null>(null);
  const mutation = useMutation({ mutationFn: (current: NonNullable<typeof attempt>) => apiRequest(action, { method: "POST", body: current.values, idempotencyKey: current.key, organizationId: action === "/organizations" ? undefined : organizationId }), onSuccess: () => { setAttempt(null); form.reset(); queryClient.invalidateQueries(); dialog.complete("Changes saved."); onSuccess?.(); }, onError: (error, original) => { if (!original.uncertain && error instanceof ApiError && [409, 422].includes(error.status)) setAttempt(null); else setAttempt({ ...original, uncertain: true }); } });
  useDialogForm({ dirty: form.formState.isDirty, busy: mutation.isPending, uncertain: Boolean(attempt) && !mutation.isPending, onDiscard: () => form.reset() });
  return <form id={dialog.formId} data-navigation-dirty={form.formState.isDirty} className="panel form-panel" noValidate onSubmit={form.handleSubmit((values) => { if (attempt || mutation.isPending) return; const current = { values, key: crypto.randomUUID() }; setAttempt(current); mutation.mutate(current); })}><div className="panel-heading"><h2>{tr(title)}</h2><p><Text value="Complete the required fields, then save your changes." /></p></div><fieldset disabled={Boolean(attempt)}>{children(form.register, form.formState.errors)}</fieldset>{mutation.isError && <p className="form-error" role="alert">{<ErrorText error={(mutation.error as Error)} />}</p>}{attempt && !mutation.isPending && <p role="status"><Text value="The original request is retained. Retry it to confirm the outcome." /></p>}{attempt ? <DialogSubmit type="button" className="button" disabled={mutation.isPending} onClick={() => mutation.mutate(attempt)}>{mutation.isPending ? tr("Saving…") : tr("Retry original request")}</DialogSubmit> : <DialogSubmit className="button" disabled={mutation.isPending}>{title}</DialogSubmit>}</form>;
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
    <ActionDialog id="organization-create" title="Create organization" open={creating} onOpenChange={setCreating}><CreateForm title={tr("Create organization")} action="/organizations" onSuccess={() => setCreating(false)} schema={z.object({ name: z.string().min(2, "Enter an organization name."), currency: z.string().length(3, "Use a 3-letter currency code.") })}>
      {(register, errors) => <><Field label={tr("Organization name")} error={errors.name?.message as string}><input className={fieldClass} {...register("name")} /></Field><Field label={tr("Currency")} error={errors.currency?.message as string}><input className={fieldClass} placeholder="THB" {...register("currency")} /></Field></>}
    </CreateForm></ActionDialog>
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
  return <div className={collapsed ? "app-shell nav-collapsed" : "app-shell"}>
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
        <WorkspaceHelp />
      </div>
    </header>
    {open && drawer.mobile && <div className="navigation-backdrop" aria-hidden="true" onClick={closeNavigation} />}
    <aside ref={drawer.aside} id="primary-sidebar" inert={(drawer.mobile && !open) || (!drawer.mobile && collapsed)} className={open ? "sidebar open" : "sidebar"}>
      <button className="icon-button close" aria-label={tr("Close navigation")} onClick={closeNavigation}><X /></button>
      <TaskNavigation onNavigate={closeNavigation} />
    </aside>
    <div className="content" inert={drawer.mobile && open}>
      <NavigationGuard key={organizationId} protection={draftProtection} />
      <main id="main" tabIndex={-1}>{children}</main>
    </div>
  </div>;
}

export function Dashboard() {
  const { t: tr, locale } = useI18n(); const { organizationId } = useOrganization(); const query = useQuery({ queryKey: ["dashboard", organizationId], enabled: Boolean(organizationId), queryFn: () => apiRequest<Item>("/dashboard", { organizationId }) }); if (!organizationId) return <Page title={tr("Dashboard")}><p role="status"><Text value="Select an organization to view its dashboard." /></p></Page>; if (query.isPending) return <Page title={tr("Dashboard")}><div className="state"><LoaderCircle className="loading-icon" aria-hidden="true" size={20} /><Text value="Loading dashboard…" /></div></Page>; if (query.isError) return <Page title={tr("Dashboard")}><ErrorState error={query.error} retry={() => void query.refetch()} /></Page>; const data = query.data; const metrics = Object.entries(data).filter(([, value]) => typeof value === "number"); const series = Array.isArray(data.sales_series) ? data.sales_series as Array<Record<string, unknown>> : []; return <Page title={tr("Dashboard")} description={tr("Monitor inventory, outstanding work and sales trends for your organization.")}><div className="metrics">{metrics.length ? metrics.map(([key, value]) => <article className="metric" key={key}><span>{tr(key.replaceAll("_", " "))}</span><strong>{formatNumber(value as number, locale)}</strong></article>) : <EmptyState title={tr("No dashboard metrics yet")}><Text value="Your organization metrics will appear here when data is available." /></EmptyState>}</div><SalesTrend series={series} /></Page>; }

export function Page({ title, description, actions, children }: { title: string; description?: string; actions?: ReactNode; children: ReactNode }) {
  const { t: tr } = useI18n();
  const heading = <><h1 tabIndex={-1}>{tr(title)}</h1>{description && <p>{tr(description)}</p>}</>;
  return <section className="page">
    <div className={actions ? "page-title page-title-with-actions" : "page-title"}>
      {actions ? <><div className="page-title-copy">{heading}</div><div className="page-actions">{actions}</div></> : heading}
    </div>
    {children}
  </section>;
}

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
