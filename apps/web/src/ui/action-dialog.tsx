import { createContext, useCallback, useContext, useEffect, useId, useLayoutEffect, useMemo, useReducer, useRef, useState, type ButtonHTMLAttributes, type FormHTMLAttributes, type ReactNode } from "react";
import { createPortal, flushSync } from "react-dom";
import { Plus, X, type LucideIcon } from "lucide-react";
import { PageAction } from "./page-actions";
import { useI18n } from "../i18n/provider";
import "./action-dialog.css";

export type DialogFormState = { dirty: boolean; busy?: boolean; uncertain?: boolean; onDiscard?: () => void; success?: boolean; successMessage?: string };
type DialogContext = {
  formId?: string;
  complete: (message?: string) => void;
  close: () => void;
  register: (id: string, state: () => DialogFormState) => () => void;
  changed: () => void;
  actions: HTMLDivElement | null;
  busy: boolean;
};
const idle: DialogContext = { complete: () => undefined, close: () => undefined, register: () => () => undefined, changed: () => undefined, actions: null, busy: false };
const Context = createContext<DialogContext>(idle);

/** Feature forms retain their own business/recovery state; this is presentation only. */
export function useActionDialog() { return useContext(Context); }

export function useDialogForm(state: DialogFormState) {
  const { register, changed, complete } = useActionDialog();
  const id = useId();
  const latest = useRef(state);
  latest.current = state;
  useLayoutEffect(() => register(id, () => latest.current), [register, id]);
  useLayoutEffect(() => changed(), [changed, state.dirty, state.busy, state.uncertain]);
  const wasSuccessful = useRef(Boolean(state.success));
  useEffect(() => {
    if (state.success && !wasSuccessful.current) complete(state.successMessage);
    wasSuccessful.current = Boolean(state.success);
  }, [state.success, state.successMessage, complete]);
}

export function DialogLifecycle(state: DialogFormState) { useDialogForm(state); return null; }

/** For features whose form controller lives above the dialog boundary. */
export function DialogForm({ state, ...props }: FormHTMLAttributes<HTMLFormElement> & { state: DialogFormState }) {
  useDialogForm(state);
  const dialog = useActionDialog();
  return <form {...props} id={dialog.formId ?? props.id} />;
}

/** Native form association preserves validation and Enter submission outside the scroll area. */
export function DialogSubmit({ type = "submit", disabled, ...props }: ButtonHTMLAttributes<HTMLButtonElement>) {
  const context = useActionDialog();
  const button = <button {...props} type={type} disabled={disabled || context.busy} form={type === "submit" ? context.formId : undefined} />;
  return context.actions ? createPortal(button, context.actions) : button;
}

export type ActionDialogProps = {
  id?: string;
  title: string;
  triggerLabel?: string;
  triggerIcon?: boolean;
  icon?: LucideIcon;
  variant?: "primary" | "secondary" | "danger";
  placement?: "inline" | "page";
  closeLabel?: string;
  children: ReactNode;
  size?: "small" | "large";
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  initialOpen?: boolean;
  onDiscard?: () => void;
};

export function ActionDialog({ id: suppliedId, title, triggerLabel, triggerIcon = true, icon: Icon, variant, placement = "inline", closeLabel, children, size, open, onOpenChange, initialOpen = false, onDiscard }: ActionDialogProps) {
  const { t } = useI18n();
  const generatedId = useId();
  const id = suppliedId ?? generatedId;
  const dialog = useRef<HTMLDialogElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const keepEditing = useRef<HTMLButtonElement>(null);
  const states = useRef(new Map<string, () => DialogFormState>());
  const [, changed] = useReducer((value: number) => value + 1, 0);
  const [localOpen, setLocalOpen] = useState(initialOpen);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [notice, setNotice] = useState("");
  const [actions, setActions] = useState<HTMLDivElement | null>(null);
  const visible = open ?? localOpen;
  const snapshots = [...states.current.values()].map((read) => read());
  const busy = snapshots.some((state) => state.busy);
  const uncertain = snapshots.some((state) => state.uncertain);
  const setOpen = useCallback((next: boolean) => { setLocalOpen(next); onOpenChange?.(next); }, [onOpenChange]);
  const register = useCallback((key: string, read: () => DialogFormState) => {
    states.current.set(key, read); changed();
    return () => { states.current.delete(key); changed(); };
  }, []);
  const close = useCallback(() => {
    const current = [...states.current.values()].map((read) => read());
    if (current.some((state) => state.busy)) return;
    // Unknown results may be concealed, but never discarded or replaced.
    if (!current.some((state) => state.uncertain) && current.some((state) => state.dirty)) setConfirmDiscard(true);
    else setOpen(false);
  }, [setOpen]);
  const complete = useCallback((message = "Changes saved.") => { setConfirmDiscard(false); setNotice(message); setOpen(false); }, [setOpen]);
  const context = useMemo<DialogContext>(() => ({ formId: `${id}-form`, complete, close, register, changed, actions, busy }), [id, complete, close, register, actions, busy]);

  useLayoutEffect(() => {
    const node = dialog.current;
    if (!node) return;
    if (visible) {
      opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      if (!node.open) {
        if (typeof node.showModal === "function") node.showModal();
        else node.setAttribute("open", "");
      }
      node.querySelector<HTMLElement>('input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [data-dialog-initial-focus]')?.focus({ preventScroll: true });
    } else if (node.open) {
      if (typeof node.close === "function") node.close();
      else node.removeAttribute("open");
      if (opener.current?.isConnected) opener.current.focus({ preventScroll: true });
    }
  }, [visible]);
  useEffect(() => {
    if (!visible) return;
    const previous = document.documentElement.style.overflow;
    document.documentElement.style.overflow = "hidden";
    return () => { document.documentElement.style.overflow = previous; };
  }, [visible]);
  useLayoutEffect(() => { if (confirmDiscard) keepEditing.current?.focus(); }, [confirmDiscard]);
  useLayoutEffect(() => {
    const node = dialog.current;
    return () => {
      if (node?.open) {
        if (typeof node.close === "function") node.close();
        else node.removeAttribute("open");
        if (opener.current?.isConnected) opener.current.focus({ preventScroll: true });
      }
    };
  }, []);

  const discard = () => {
    const current = [...states.current.values()].map((read) => read());
    if (current.some((state) => state.busy || state.uncertain)) { setConfirmDiscard(false); return; }
    // Route-backed dialogs may navigate immediately after closing. Commit resets
    // first so the navigation guard observes the explicitly discarded draft.
    flushSync(() => { current.forEach((state) => state.onDiscard?.()); onDiscard?.(); });
    setConfirmDiscard(false);
    setOpen(false);
  };
  const TriggerIcon = Icon ?? (triggerIcon ? Plus : undefined);
  const triggerVariant = variant ?? (triggerIcon ? "primary" : "secondary");
  const trigger = triggerLabel && <button type="button" className={`${triggerVariant === "secondary" ? "secondary-button" : triggerVariant === "danger" ? "button button-danger" : "button"} task-create-trigger`} aria-hidden={visible || undefined} tabIndex={visible ? -1 : undefined} aria-haspopup="dialog" aria-expanded={visible} aria-controls={id} onClick={() => { setNotice(""); setOpen(true); }}>
    {TriggerIcon && <TriggerIcon size={18} aria-hidden="true" />}{t(triggerLabel)}
  </button>;
  return <>
    {placement === "page" ? <PageAction>{trigger}</PageAction> : trigger}
    {notice && <p className="success action-dialog-notice" role="status">{t(notice)}</p>}
    <dialog ref={dialog} id={id} data-navigation-draft data-navigation-dirty={snapshots.some((state) => state.dirty) || busy} data-navigation-busy={busy} data-navigation-uncertain={uncertain} className={`action-dialog${size ? ` action-dialog-${size}` : ""}`} aria-labelledby={`${id}-title`} onCancel={(event) => { event.preventDefault(); if (confirmDiscard) setConfirmDiscard(false); else close(); }}>
      <Context.Provider value={context}>
        <div className="action-dialog-layout">
          <header className="action-dialog-heading"><h2 id={`${id}-title`}>{t(title)}</h2><button type="button" className="icon-button" aria-label={t("Close dialog")} disabled={busy} onClick={close}><X size={22} aria-hidden="true" /></button></header>
          <div className="action-dialog-body" hidden={confirmDiscard}>{children}</div>
          {confirmDiscard && <section className="action-dialog-discard" role="alert"><h3>{t("Unsaved changes")}</h3><p>{t("Discard the changes in this form?")}</p><div className="action-dialog-confirm-actions"><button ref={keepEditing} type="button" className="button" onClick={() => setConfirmDiscard(false)}>{t("Keep editing")}</button><button type="button" className="secondary-button danger-text" onClick={discard}>{t("Discard changes")}</button></div></section>}
          <footer className="action-dialog-footer" hidden={confirmDiscard}><button type="button" className="secondary-button" disabled={busy} onClick={close}>{t(closeLabel ?? (uncertain ? "Close" : "Cancel"))}</button><div ref={setActions} className="action-dialog-primary" /></footer>
        </div>
      </Context.Provider>
    </dialog>
  </>;
}
