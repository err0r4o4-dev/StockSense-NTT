import { useEffect, useId, useRef, useState } from "react";
import { ChevronDown, LogOut, UserRound } from "lucide-react";
import { Link } from "react-router-dom";
import { useI18n } from "./i18n/provider";

export function WorkspaceAccount({ pending, failed, onSignOut }: { pending: boolean; failed: boolean; onSignOut: () => void }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const id = useId();
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setOpen(false);
        trigger.current?.focus();
      }
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);
  return <div className="workspace-account" ref={root} onBlur={(event) => {
    if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
  }}>
    <button ref={trigger} type="button" className="account-link" aria-label={t("Account menu")} aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>
      <UserRound aria-hidden="true" size={21} /><ChevronDown aria-hidden="true" size={15} />
    </button>
    {open && <section id={id} className="workspace-account-panel" aria-label={t("Account menu")}>
      <Link to="/settings" onClick={() => setOpen(false)}><UserRound aria-hidden="true" size={18} />{t("Profile")}</Link>
      <button type="button" disabled={pending} onClick={onSignOut}><LogOut aria-hidden="true" size={18} />{t(pending ? "Signing out…" : "Sign out")}</button>
      {failed && <p role="alert">{t("Unable to sign out. Please try again.")}</p>}
    </section>}
  </div>;
}
