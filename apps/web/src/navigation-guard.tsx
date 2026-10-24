import { useContext, useEffect, useRef } from "react";
import { UNSAFE_DataRouterContext, useBlocker } from "react-router-dom";
import { useI18n } from "./i18n/provider";

function fingerprint(form: HTMLElement) {
  return JSON.stringify(Array.from(form instanceof HTMLFormElement ? form.elements : form.querySelectorAll("input, select, textarea")).map((element) => {
    if (element instanceof HTMLInputElement) return [[element.name, element.type === "checkbox" || element.type === "radio" ? element.checked : element.value]];
    if (element instanceof HTMLSelectElement) return [[element.name, Array.from(element.selectedOptions, (option) => option.value)]];
    if (element instanceof HTMLTextAreaElement) return [[element.name, element.value]];
    return null;
  }));
}

export function useUnsavedChanges(resetKey = "", enabled = true) {
  const forms = useRef(new Map<HTMLElement, string>());
  const discarded = useRef(new WeakMap<HTMLElement, string>());
  useEffect(() => { forms.current.clear(); discarded.current = new WeakMap(); }, [resetKey]);
  const hasChanges = () => {
    for (const root of document.querySelectorAll<HTMLElement>('#main [data-navigation-dirty="true"]')) {
      if (discarded.current.get(root) !== fingerprint(root)) return true;
    }
    for (const [form, initial] of forms.current) {
      if (!form.isConnected) forms.current.delete(form);
      else if (form.dataset.navigationDirty !== "false" && fingerprint(form) !== initial && discarded.current.get(form) !== fingerprint(form)) return true;
    }
    return false;
  };
  useEffect(() => {
    if (!enabled) return;
    const remember = (event: Event) => {
      const target = event.target;
      if (!(target instanceof HTMLElement)) return;
      const form = target.closest<HTMLElement>("#main form:not([data-navigation-safe]), #main [data-navigation-draft]");
      if (form && !forms.current.has(form)) forms.current.set(form, fingerprint(form));
    };
    const unload = (event: BeforeUnloadEvent) => { if (hasChanges()) { event.preventDefault(); event.returnValue = ""; } };
    document.addEventListener("focusin", remember);
    window.addEventListener("beforeunload", unload);
    return () => { document.removeEventListener("focusin", remember); window.removeEventListener("beforeunload", unload); };
  }, [enabled]);
  const discardChanges = () => {
    document.querySelectorAll<HTMLElement>("#main form:not([data-navigation-safe]), #main [data-navigation-draft]").forEach((root) => discarded.current.set(root, fingerprint(root)));
    forms.current.clear();
  };
  return { hasChanges, discardChanges };
}

type DraftProtection = ReturnType<typeof useUnsavedChanges>;

function Guard({ protection }: { protection?: DraftProtection }) {
  const { t } = useI18n();
  const fallback = useUnsavedChanges("", !protection);
  const { hasChanges, discardChanges } = protection ?? fallback;
  const dialog = useRef<HTMLDialogElement>(null);
  const stay = useRef<HTMLButtonElement>(null);
  const blocker = useBlocker(({ currentLocation, nextLocation }) => currentLocation.pathname !== nextLocation.pathname && hasChanges());
  useEffect(() => {
    if (blocker.state === "blocked") {
      if (dialog.current?.showModal) dialog.current.showModal();
      else dialog.current?.setAttribute("open", "");
      stay.current?.focus();
    }
  }, [blocker.state]);
  if (blocker.state !== "blocked") return null;
  return <dialog ref={dialog} aria-labelledby="unsaved-title" className="navigation-confirm" onCancel={(event) => { event.preventDefault(); blocker.reset(); }}>
    <h2 id="unsaved-title">{t("Unsaved changes")}</h2><p>{t("Leave this page and discard unsaved changes?")}</p>
    <div className="count-actions"><button ref={stay} className="button" onClick={() => blocker.reset()}>{t("Stay on page")}</button><button className="secondary-button danger-text" onClick={() => { discardChanges(); blocker.proceed(); }}>{t("Leave page")}</button></div>
  </dialog>;
}

export function NavigationGuard({ protection }: { protection?: DraftProtection } = {}) {
  const context = useContext(UNSAFE_DataRouterContext);
  return context ? <Guard protection={protection} /> : null;
}
