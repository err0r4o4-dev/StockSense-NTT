import { I18nProvider } from "./i18n/provider";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createRoot } from "react-dom/client";
import { createBrowserRouter, RouterProvider } from "react-router-dom";
import { OrganizationContext, Shell } from "./app";
import { SessionGate } from "./features/auth/session-gate";
import { OperationalRoutes } from "./routes";
import "../../../packages/design-tokens/tokens.css";
import "./styles.css";
import "./shell-theme.css";
import "./operational-ux.css";
import "./workspace-standards.css";

const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 20_000 } } });
function App() { return <SessionGate><Shell><OperationalRoutes /></Shell></SessionGate>; }
const router = createBrowserRouter([{ path: "*", element: <App /> }]);
createRoot(document.getElementById("root")!).render(<I18nProvider><QueryClientProvider client={client}><OrganizationContext><RouterProvider router={router} /></OrganizationContext></QueryClientProvider></I18nProvider>);
