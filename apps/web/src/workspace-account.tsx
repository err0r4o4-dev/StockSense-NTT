import { useEffect, useId, useRef, useState } from "react";
import { ChevronDown, LogOut, UserRound } from "lucide-react";
import { Link } from "react-router-dom";
import { useI18n } from "./i18n/provider";

export function WorkspaceAccount({ pending, failed, onSignOut, hasUnsavedChanges = () => false }: { pending: boolean; failed: boolean; onSignOut: () => void; hasUnsavedChanges?: () => boolean }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const confirmation = useRef<HTMLDialogElement>(null);
  const keepEditing = useRef<HTMLButtonElement>(null);
  const signOut = useRef<HTMLButtonElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const id = useId();
  const dismissConfirmation = () => { confirmation.current?.close?.(); setConfirming(false); signOut.current?.focus(); };
  useEffect(() => {
    if (!confirming) return;
    if (confirmation.current?.showModal) confirmation.current.showModal();
    else confirmation.current?.setAttribute("open", "");
    keepEditing.current?.focus();
  }, [confirming]);
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !confirming) {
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
  }, [open, confirming]);
  return <div className="workspace-account" ref={root} onBlur={(event) => {
    if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
  }}>
    <button ref={trigger} type="button" className="account-link" aria-label={t("Account menu")} aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>
      <UserRound aria-hidden="true" size={21} /><ChevronDown aria-hidden="true" size={15} />
    </button>
    {open && <section id={id} className="workspace-account-panel" aria-label={t("Account menu")}>
      <Link to="/settings" onClick={() => setOpen(false)}><UserRound aria-hidden="true" size={18} />{t("Profile")}</Link>
      <button ref={signOut} className="sign-out-action" type="button" disabled={pending} onClick={() => { if (hasUnsavedChanges()) setConfirming(true); else onSignOut(); }}><LogOut aria-hidden="true" size={18} />{t(pending ? "Signing out…" : "Sign out")}</button>
      {failed && <p role="alert">{t("Unable to sign out. Please try again.")}</p>}
    </section>}
    {confirming && <dialog ref={confirmation} className="navigation-confirm" aria-labelledby={`${id}-sign-out-title`} onCancel={(event) => { event.preventDefault(); dismissConfirmation(); }}>
      <h2 id={`${id}-sign-out-title`}>{t("Sign out with unsaved changes?")}</h2>
      <p>{t("Your unsaved changes will be lost. Keep editing or discard them and sign out.")}</p>
      <div className="count-actions"><button ref={keepEditing} type="button" className="secondary-button" onClick={dismissConfirmation}>{t("Keep editing")}</button><button type="button" className="button button-danger" disabled={pending} onClick={() => { setConfirming(false); onSignOut(); }}>{t("Discard changes and sign out")}</button></div>
    </dialog>}
  </div>;
}
