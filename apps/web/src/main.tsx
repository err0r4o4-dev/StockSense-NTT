import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { Dashboard, OrganizationContext, Shell } from "./app";
import { SessionGate } from "./features/auth/session-gate";
import { Approvals } from "./features/approvals/approvals";
import { Audit, PurchaseOrders, Replenishments, Transfers } from "./features/workflows";
import { Intelligence, Inventory, Locations, SalesImport } from "./features/operations";
import { Catalog } from "./app";
import "../../../packages/design-tokens/tokens.css";
import "./styles.css";

const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 20_000 } } });
function App() { return <SessionGate><Shell><Routes><Route path="/dashboard" element={<Dashboard />} /><Route path="/catalog" element={<Catalog />} /><Route path="/locations" element={<Locations />} /><Route path="/inventory" element={<Inventory />} /><Route path="/sales" element={<SalesImport />} /><Route path="/intelligence" element={<Intelligence />} /><Route path="/purchase-orders" element={<PurchaseOrders />} /><Route path="/approvals" element={<Approvals />} /><Route path="/transfers" element={<Transfers />} /><Route path="/replenishments" element={<Replenishments />} /><Route path="/audit" element={<Audit />} /><Route path="*" element={<Navigate to="/dashboard" replace />} /></Routes></Shell></SessionGate>; }
createRoot(document.getElementById("root")!).render(<QueryClientProvider client={client}><OrganizationContext><BrowserRouter><App /></BrowserRouter></OrganizationContext></QueryClientProvider>);
