import { useEffect, useId, useRef, useState } from "react";
import { CircleHelp } from "lucide-react";
import { useI18n } from "./i18n/provider";

export function WorkspaceHelp() {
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
  return <div ref={root} className="workspace-help" onBlur={(event) => {
    if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
  }}>
    <button ref={trigger} type="button" className="icon-button help-toggle" aria-label={t("Workspace help")} aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}><CircleHelp aria-hidden="true" size={22} /></button>
    {open && <section id={id} className="workspace-help-panel" aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`}>{t("Workspace help")}</h2>
      <ul>
        <li>{t("Use the menu button to expand or collapse navigation.")}</li>
        <li>{t("Search menus and tasks, or press Ctrl+K / ⌘K.")}</li>
        <li>{t("Choose an organization before working with its data.")}</li>
        <li>{t("Use the breadcrumb links to return to a parent workspace.")}</li>
      </ul>
      <p>{t("Notifications are not available yet")}</p>
    </section>}
  </div>;
}
