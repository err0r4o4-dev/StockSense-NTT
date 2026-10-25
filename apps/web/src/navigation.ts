import { BarChart3, Boxes, ClipboardCheck, ClipboardList, FileUp, LayoutDashboard, MapPin, PackagePlus, Repeat2, Settings, ShoppingCart, Truck, type LucideIcon } from "lucide-react";

export type NavigationTask = { path: string; label: string; view: string; hidden?: boolean };
export type NavigationArea = { path: string; label: string; icon: LucideIcon; tasks: readonly NavigationTask[] };
const task = (base: string, view: string, label: string, hidden = false): NavigationTask => ({ path: `${base}/${view}`, label, view, ...(hidden ? { hidden: true } : {}) });
export const navigation: readonly NavigationArea[] = [
  { path: "/dashboard", label: "Dashboard", icon: LayoutDashboard, tasks: [] },
  { path: "/catalog", label: "Catalog", icon: PackagePlus, tasks: [task("/catalog", "products", "Products"), task("/catalog", "categories", "Product categories"), task("/catalog", "suppliers", "Suppliers"), task("/catalog", "supplier-terms", "Supplier catalog terms")] },
  { path: "/locations", label: "Branches & locations", icon: MapPin, tasks: [task("/locations", "branches", "Branches"), task("/locations", "storage", "Storage locations")] },
  { path: "/inventory", label: "Inventory", icon: Boxes, tasks: [task("/inventory", "balances", "Inventory balances"), task("/inventory", "movements", "Stock movements"), task("/inventory", "adjustments", "Adjust stock"), task("/inventory", "counts", "Count stock"), task("/inventory", "count-history", "Count history")] },
  { path: "/sales", label: "Sales import", icon: FileUp, tasks: [task("/sales", "history", "Sales import history"), task("/sales", "new", "Import sales data", true)] },
  { path: "/intelligence", label: "Intelligence", icon: BarChart3, tasks: [task("/intelligence", "forecasts", "Demand forecasts"), task("/intelligence", "risks", "Risks and recommendations")] },
  { path: "/purchase-orders", label: "Purchase orders", icon: ShoppingCart, tasks: [task("/purchase-orders", "list", "Purchase order list"), task("/purchase-orders", "new", "Create purchase order", true), task("/purchase-orders", "receive", "Receive purchase order"), task("/purchase-orders", "receipts", "Purchase receipt history")] },
  { path: "/approvals", label: "Approvals", icon: ClipboardCheck, tasks: [task("/approvals", "inbox", "Pending approvals"), task("/approvals", "history", "Approval history"), task("/approvals", "policies", "Approval policies")] },
  { path: "/transfers", label: "Transfers", icon: Truck, tasks: [task("/transfers", "list", "Transfer list"), task("/transfers", "new", "Create transfer", true), task("/transfers", "dispatch", "Dispatch transfers"), task("/transfers", "receive", "Receive transfers"), task("/transfers", "receipts", "Transfer receipt history")] },
  { path: "/replenishments", label: "Replenishments", icon: Repeat2, tasks: [task("/replenishments", "list", "Replenishment list"), task("/replenishments", "new", "Create replenishment", true)] },
  { path: "/audit", label: "Audit", icon: ClipboardList, tasks: [] },
  { path: "/settings", label: "My account and access", icon: Settings, tasks: [] },
];

export function navigationContext(pathname: string) {
  const area = navigation.find((entry) => pathname === entry.path || pathname.startsWith(`${entry.path}/`));
  return { area, task: area?.tasks.find((entry) => entry.path === pathname) };
}
