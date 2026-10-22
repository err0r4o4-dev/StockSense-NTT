import { I18nProvider } from "./i18n/provider";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import { OrganizationContext, Shell } from "./app";
import { SessionGate } from "./features/auth/session-gate";
import { OperationalRoutes } from "./routes";
import "../../../packages/design-tokens/tokens.css";
import "./styles.css";

const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 20_000 } } });
function App() { return <SessionGate><Shell><OperationalRoutes /></Shell></SessionGate>; }
createRoot(document.getElementById("root")!).render(<I18nProvider><QueryClientProvider client={client}><OrganizationContext><BrowserRouter><App /></BrowserRouter></OrganizationContext></QueryClientProvider></I18nProvider>);
