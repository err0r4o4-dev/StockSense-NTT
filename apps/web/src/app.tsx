import { formatNumber, formatDate, type Locale } from "./i18n/core";
import { LanguageSelect } from "./i18n/language-select";
import { ErrorText } from "./i18n/error-text";
import { useI18n } from "./i18n/provider";
import { Text } from "./i18n/text";
import { cloneElement, createContext, isValidElement, useCallback, useContext, useId, useState, type ReactNode } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BarChart3, Boxes, ClipboardCheck, ClipboardList, FileUp, LayoutDashboard, MapPin, Menu, PackagePlus, Repeat2, Settings as SettingsIcon, ShieldAlert, ShoppingCart, Truck, X } from "lucide-react";
import { NavLink } from "react-router-dom";
import { z } from "zod";
import { SalesTrend } from "./features/dashboard/sales-trend";
import { ApiError, apiRequest, list } from "./lib/api";
import { nonnegativeIntegerText } from "./lib/integer-text";
import { ProductMetadata } from "./features/products/product-metadata";
import { SupplierCatalog } from "./features/products/supplier-catalog";

type Item = Record<string, unknown> & { id?: string; name?: string; code?: string; created_at?: string };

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
    <label htmlFor="organization"><Text value="Organization" /></label>
    <select id="organization" value={organizationId} onChange={(event) => setOrganizationId(event.target.value)}>
      <option value=""><Text value="Choose an organization" /></option>
      {orgs.data?.items.map((org) => <option key={String(org.id)} value={String(org.id)}>{String(org.name ?? org.id)}{org.role ? ` (${String(org.role)})` : ""}</option>)}
    </select>
    <button className="organization-toggle" aria-expanded={creating} aria-controls="organization-create" onClick={() => setCreating(!creating)}><Text value="New organization" /></button>
    {creating && <div id="organization-create"><CreateForm title={tr("Create organization")} action="/organizations" onSuccess={() => setCreating(false)} schema={z.object({ name: z.string().min(2, "Enter an organization name."), currency: z.string().length(3, "Use a 3-letter currency code.") })}>
      {(register, errors) => <><Field label={tr("Organization name")} error={errors.name?.message as string}><input className={fieldClass} {...register("name")} /></Field><Field label={tr("Currency")} error={errors.currency?.message as string}><input className={fieldClass} placeholder="THB" {...register("currency")} /></Field></>}
    </CreateForm></div>}
  </section>;
}

const nav = [["/dashboard", "Dashboard", LayoutDashboard], ["/catalog", "Catalog", PackagePlus], ["/locations", "Locations", MapPin], ["/inventory", "Inventory", Boxes], ["/sales", "Sales import", FileUp], ["/intelligence", "Intelligence", BarChart3], ["/purchase-orders", "Purchase orders", ShoppingCart], ["/approvals", "Approvals", ClipboardCheck], ["/transfers", "Transfers", Truck], ["/replenishments", "Replenishments", Repeat2], ["/audit", "Audit", ClipboardList], ["/settings", "Settings", SettingsIcon]] as const;
export function Shell({ children }: { children: ReactNode }) {
  const { t: tr } = useI18n();
  const [open, setOpen] = useState(false);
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
  return <div className="app-shell"><a className="skip-link" href="#main"><Text value="Skip to content" /></a><aside className={open ? "sidebar open" : "sidebar"}><div className="brand"><span><Text value="SS" /></span><div><strong><Text value="StockSense" /></strong><small><Text value="Inventory intelligence" /></small></div></div><button className="icon-button close" aria-label={tr("Close navigation")} onClick={() => setOpen(false)}><X /></button><nav aria-label={tr("Primary navigation")}>{nav.map(([to, label, Icon]) => <NavLink key={to} to={to} onClick={() => setOpen(false)}><Icon aria-hidden="true" size={19} />{tr(label)}</NavLink>)}</nav><button className="logout" disabled={logout.isPending} onClick={() => logout.mutate()}>{logout.isPending ? tr("Signing out…") : tr("Sign out")}</button>{logout.isError && <p role="alert"><Text value="Unable to sign out. Please try again." /></p>}</aside><div className="content"><header><button className="icon-button menu" aria-label={tr("Open navigation")} onClick={() => setOpen(true)}><Menu /></button><div><p className="page-context">{organizationId ? tr("Organization context active") : tr("Choose an organization to work safely")}</p></div><LanguageSelect /><OrganizationPicker /></header><main id="main">{children}</main></div></div>;
}

export function Dashboard() {
  const { t: tr, locale } = useI18n(); const { organizationId } = useOrganization(); const query = useQuery({ queryKey: ["dashboard", organizationId], enabled: Boolean(organizationId), queryFn: () => apiRequest<Item>("/dashboard", { organizationId }) }); if (!organizationId) return <Page title={tr("Dashboard")}><p role="status"><Text value="Select an organization to view its dashboard." /></p></Page>; if (query.isPending) return <Page title={tr("Dashboard")}><div className="state"><Text value="Loading dashboard…" /></div></Page>; if (query.isError) return <Page title={tr("Dashboard")}><ErrorState error={query.error} retry={() => void query.refetch()} /></Page>; const data = query.data; const metrics = Object.entries(data).filter(([, value]) => typeof value === "number"); const series = Array.isArray(data.sales_series) ? data.sales_series as Array<Record<string, unknown>> : []; return <Page title={tr("Dashboard")} description={tr("Live operating signals from the API. No metrics are calculated in this browser.")}><div className="metrics">{metrics.length ? metrics.map(([key, value]) => <article className="metric" key={key}><span>{tr(key.replaceAll("_", " "))}</span><strong>{formatNumber(value as number, locale)}</strong></article>) : <EmptyState title={tr("No dashboard metrics yet")}><Text value="The dashboard will show measures when the API provides them." /></EmptyState>}</div><SalesTrend series={series} /></Page>; }

export function Page({ title, description, children }: { title: string; description?: string; children: ReactNode }) {
  const { t: tr } = useI18n(); return <section className="page"><div className="page-title"><h1>{tr(title)}</h1>{description && <p>{tr(description)}</p>}</div>{children}</section>; }

function OrganizationCatalog() {
  const { t: tr } = useI18n();
  const { organizationId } = useOrganization();
  const products = useQuery({ queryKey: ["products", organizationId], enabled: Boolean(organizationId), queryFn: () => list<Item>("/products", organizationId) });
  const suppliers = useQuery({ queryKey: ["suppliers", organizationId], enabled: Boolean(organizationId), queryFn: () => list<Item>("/suppliers", organizationId) });
  return <Page title={tr("Catalog")} description={tr("Define products and suppliers before stocking or purchasing.")}>
    <div className="two-col">
      <CreateForm title={tr("Create product")} action="/products" schema={z.object({ sku: z.string().min(1), name: z.string().min(1), unit: z.string().min(1), safety_stock_milli: nonnegativeIntegerText(1_000_000_000_000) })}>
        {(register, errors) => <><Field label={tr("SKU")} error={errors.sku?.message as string}><input className={fieldClass} {...register("sku")} /></Field><Field label={tr("Product name")} error={errors.name?.message as string}><input className={fieldClass} {...register("name")} /></Field><Field label={tr("Unit")} error={errors.unit?.message as string}><input className={fieldClass} placeholder="each" {...register("unit")} /></Field><Field label={tr("Safety stock (thousandths)")} error={errors.safety_stock_milli?.message as string}><input className={fieldClass} type="text" inputMode="numeric" {...register("safety_stock_milli")} /></Field></>}
      </CreateForm>
      <CreateForm title={tr("Create supplier")} action="/suppliers" schema={z.object({ name: z.string().min(1), lead_time_days: nonnegativeIntegerText(365) })}>
        {(register, errors) => <><Field label={tr("Supplier name")} error={errors.name?.message as string}><input className={fieldClass} {...register("name")} /></Field><Field label={tr("Lead time (days)")} error={errors.lead_time_days?.message as string}><input className={fieldClass} type="text" inputMode="numeric" {...register("lead_time_days")} /></Field></>}
      </CreateForm>
    </div>
    <ProductMetadata />
    <SupplierCatalog />
    <section className="panel"><h2><Text value="Products · first page" /></h2><DataState query={products} empty={tr("No products")}>{(items) => <RecordTable items={items} columns={[["sku", "SKU"], ["name", "Name"], ["unit", "Unit"], ["safety_stock_milli", "Safety stock"]]} />}</DataState></section>
    <section className="panel"><h2><Text value="Suppliers · first page" /></h2><DataState query={suppliers} empty={tr("No suppliers")}>{(items) => <RecordTable items={items} columns={[["name", "Name"], ["lead_time_days", "Lead time (days)"]]} />}</DataState></section>
  </Page>;
}

export function Catalog() {
  const { organizationId } = useOrganization();
  return <OrganizationCatalog key={organizationId} />;
}
