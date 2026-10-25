import { useContext, useEffect, useRef, useState } from "react";
import { UNSAFE_DataRouterContext, useBlocker } from "react-router-dom";
import { useI18n } from "./i18n/provider";
import { ConfirmDialog } from "./ui/operational-primitives";

const draftSelector = '#main form:not([data-navigation-safe]), #main [data-navigation-draft], .action-dialog[data-navigation-draft]';
const retained = (root: HTMLElement) => Boolean(root.closest('.action-dialog[data-navigation-uncertain="true"]:not([data-navigation-busy="true"])'));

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
    if (document.querySelector('.action-dialog[data-navigation-busy="true"]')) return true;
    for (const root of document.querySelectorAll<HTMLElement>('#main [data-navigation-dirty="true"], .action-dialog[data-navigation-dirty="true"]')) {
      if (retained(root)) continue;
      if (discarded.current.get(root) !== fingerprint(root)) return true;
    }
    for (const [form, initial] of forms.current) {
      if (!form.isConnected) forms.current.delete(form);
      else if (!retained(form) && form.dataset.navigationDirty !== "false" && fingerprint(form) !== initial && discarded.current.get(form) !== fingerprint(form)) return true;
    }
    return false;
  };
  useEffect(() => {
    if (!enabled) return;
    const remember = (event: Event) => {
      const target = event.target;
      if (!(target instanceof HTMLElement)) return;
      const form = target.closest<HTMLElement>(draftSelector);
      if (form && !forms.current.has(form)) forms.current.set(form, fingerprint(form));
    };
    const unload = (event: BeforeUnloadEvent) => { if (hasChanges()) { event.preventDefault(); event.returnValue = ""; } };
    document.addEventListener("focusin", remember);
    window.addEventListener("beforeunload", unload);
    return () => { document.removeEventListener("focusin", remember); window.removeEventListener("beforeunload", unload); };
  }, [enabled]);
  const discardChanges = () => {
    document.querySelectorAll<HTMLElement>(draftSelector).forEach((root) => discarded.current.set(root, fingerprint(root)));
    forms.current.clear();
  };
  return { hasChanges, discardChanges };
}

type DraftProtection = ReturnType<typeof useUnsavedChanges>;

function Guard({ protection }: { protection?: DraftProtection }) {
  const { t } = useI18n();
  const fallback = useUnsavedChanges("", !protection);
  const { hasChanges, discardChanges } = protection ?? fallback;
  const [pending, setPending] = useState(false);
  const blocker = useBlocker(({ currentLocation, nextLocation }) => currentLocation.pathname !== nextLocation.pathname && hasChanges());
  useEffect(() => {
    if (blocker.state === "blocked") {
      const check = () => setPending(Boolean(document.querySelector('.action-dialog[data-navigation-busy="true"]')));
      check();
      const observer = new MutationObserver(check);
      observer.observe(document.body, { subtree: true, attributes: true, attributeFilter: ["data-navigation-busy"] });
      return () => observer.disconnect();
    }
  }, [blocker.state]);
  if (blocker.state !== "blocked") return null;
  return <ConfirmDialog open title={t("Unsaved changes")} description={t(pending ? "An operation is still being confirmed. Wait for its outcome." : "Leave this page and discard unsaved changes?")} cancelLabel={t("Stay on page")} confirmLabel={t("Leave page")} pending={pending} onCancel={() => blocker.reset()} onConfirm={() => { if (document.querySelector('.action-dialog[data-navigation-busy="true"]')) return; discardChanges(); blocker.proceed(); }} />;
}

export function NavigationGuard({ protection }: { protection?: DraftProtection } = {}) {
  const context = useContext(UNSAFE_DataRouterContext);
  return context ? <Guard protection={protection} /> : null;
}
