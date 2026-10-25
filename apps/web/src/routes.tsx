import { Text } from "./i18n/text";
import { Component, lazy, Suspense, type ReactNode, type ComponentType } from "react";
import { Navigate, Route, Routes, useLocation } from "react-router-dom";
import { navigation } from "./navigation";
import { Catalog, Dashboard, useOrganization } from "./app";
import { LoaderCircle } from "lucide-react";

const Locations = lazy(() => import("./features/operations").then((module) => ({ default: module.Locations })));
const Inventory = lazy(() => import("./features/operations").then((module) => ({ default: module.Inventory })));
const Intelligence = lazy(() => import("./features/operations").then((module) => ({ default: module.Intelligence })));
const SalesImport = lazy(() => import("./features/imports/sales-import").then((module) => ({ default: module.SalesImport })));
const PurchaseOrders = lazy(() => import("./features/workflows").then((module) => ({ default: module.PurchaseOrders })));
const Transfers = lazy(() => import("./features/workflows").then((module) => ({ default: module.Transfers })));
const Replenishments = lazy(() => import("./features/workflows").then((module) => ({ default: module.Replenishments })));
const Audit = lazy(() => import("./features/audit/audit-trail").then((module) => ({ default: module.Audit })));
const Approvals = lazy(() => import("./features/approvals/approvals").then((module) => ({ default: module.Approvals })));
const Settings = lazy(() => import("./features/settings/account-settings").then((module) => ({ default: module.Settings })));

class RouteBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    if (!this.state.failed) return this.props.children;
    return <section className="panel" role="alert"><h1><Text value="This page could not load" /></h1><p><Text value="Reload to retry, or choose another page from navigation. Your saved records remain on the server; check their latest state before retrying an action." /></p><button className="button" onClick={() => window.location.reload()}><Text value="Reload page" /></button></section>;
  }
}

export function OperationalRoutes() {
  const location = useLocation();
  const { organizationId } = useOrganization();
  return <RouteBoundary key={`${organizationId}:${location.pathname}`}><Suspense fallback={<div className="state" role="status"><LoaderCircle className="loading-icon" aria-hidden="true" size={20} /><Text value="Loading page…" /></div>}><Routes>
    {navigation.map((area) => {
      const components: Record<string, ComponentType<{ view?: string }>> = { "/catalog": Catalog, "/locations": Locations, "/inventory": Inventory, "/sales": SalesImport, "/intelligence": Intelligence, "/purchase-orders": PurchaseOrders, "/approvals": Approvals, "/transfers": Transfers, "/replenishments": Replenishments };
      const Task = components[area.path];
      if (!area.tasks.length) {
        const Direct = area.path === "/dashboard" ? Dashboard : area.path === "/audit" ? Audit : Settings;
        return <Route key={area.path} path={area.path} element={<Direct />} />;
      }
      return <Route key={area.path}>
        <Route path={area.path} element={<Navigate to={area.tasks[0].path} replace />} />
        {area.tasks.map((task) => <Route key={task.path} path={task.path} element={<Task key={task.path} view={task.view} />} />)}
      </Route>;
    })}
    <Route path="/audit" element={<Audit />} />
    <Route path="*" element={<Navigate to="/dashboard" replace />} />
  </Routes></Suspense></RouteBoundary>;
}
