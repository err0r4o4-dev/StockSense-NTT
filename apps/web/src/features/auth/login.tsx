import { LanguageSelect } from "../../i18n/language-select";
import { Text } from "../../i18n/text";
import { ShieldCheck } from "lucide-react";

export function LoginScreen() {
  return <main className="login-page"><section className="login-card"><LanguageSelect /><ShieldCheck aria-hidden="true" size={36} /><h1><Text value="StockSense" /></h1><p><Text value="Inventory intelligence for disciplined decisions." /></p><div className="notice" role="status"><Text value="Use your organization's secure identity connection. If sign-in is unavailable, contact an administrator." /></div><a className="button" href="/auth/login"><Text value="Sign in securely" /></a></section></main>;
}
