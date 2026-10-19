import { ShieldCheck } from "lucide-react";

export function LoginScreen() {
  return <main className="login-page"><section className="login-card"><ShieldCheck aria-hidden="true" size={36} /><h1>StockSense</h1><p>Inventory intelligence for disciplined decisions.</p><div className="notice" role="status">Use your organization's secure identity connection. If sign-in is unavailable, contact an administrator.</div><a className="button" href="/auth/login">Sign in securely</a></section></main>;
}
