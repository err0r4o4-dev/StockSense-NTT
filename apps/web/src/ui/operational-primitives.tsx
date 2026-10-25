import { useEffect, useId, useRef, type ReactNode } from "react";
import { Boxes, LoaderCircle, ShieldAlert } from "lucide-react";

export function AsyncState({ status, loading = "Loading operational data…", empty, error, retryLabel = "Retry", onRetry, children }: {
  status: "loading" | "empty" | "error" | "ready";
  loading?: ReactNode;
  empty?: ReactNode;
  error?: ReactNode;
  retryLabel?: ReactNode;
  onRetry?: () => void;
  children?: ReactNode;
}) {
  if (status === "ready") return <>{children}</>;
  if (status === "loading") return <div className="state" role="status"><LoaderCircle className="loading-icon" aria-hidden="true" size={20} />{loading}</div>;
  if (status === "empty") return <div className="state empty"><Boxes aria-hidden="true" size={28} /><strong>{empty}</strong></div>;
  return <div className="state error" role="alert"><ShieldAlert aria-hidden="true" /><div>{error}</div>{onRetry && <button type="button" onClick={onRetry}>{retryLabel}</button>}</div>;
}

export function SectionHeader({ title, description, actions, level = 2, headingId }: {
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  level?: 2 | 3;
  headingId?: string;
}) {
  const Heading = level === 3 ? "h3" : "h2";
  return <div className="section-header">
    <div className="section-header-copy">
      <Heading id={headingId}>{title}</Heading>
      {description && <p>{description}</p>}
    </div>
    {actions && <div className="section-header-actions">{actions}</div>}
  </div>;
}

export function FormActions({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={className ? `form-actions ${className}` : "form-actions"}>{children}</div>;
}

export function PaginationBar({ label, page, previousDisabled, nextDisabled, onPrevious, onNext, previousLabel = "Previous page", nextLabel = "Next page", pageLabel = "Page" }: {
  label: string;
  page?: number;
  previousDisabled: boolean;
  nextDisabled: boolean;
  onPrevious: () => void;
  onNext: () => void;
  previousLabel?: ReactNode;
  nextLabel?: ReactNode;
  pageLabel?: ReactNode;
}) {
  return <nav className="pagination-bar" aria-label={label} data-live-page={page ?? 1}>
    <button type="button" className="secondary-button" disabled={previousDisabled} onClick={onPrevious}>{previousLabel}</button>
    {page !== undefined && <span aria-live="polite">{pageLabel} {page}</span>}
    <button type="button" className="secondary-button" disabled={nextDisabled} onClick={onNext}>{nextLabel}</button>
  </nav>;
}

export function ConfirmDialog({ open, title, description, cancelLabel, confirmLabel, danger = false, pending = false, onCancel, onConfirm }: {
  open: boolean;
  title: string;
  description: ReactNode;
  cancelLabel: string;
  confirmLabel: string;
  danger?: boolean;
  pending?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const descriptionId = useId();
  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (open && !element.open) {
      if (typeof element.showModal === "function") element.showModal();
      else element.setAttribute("open", "");
    } else if (!open && element.open) {
      element.close();
    }
  }, [open]);
  return <dialog ref={dialog} className="confirm-dialog" aria-labelledby={`${descriptionId}-title`} aria-describedby={descriptionId} onCancel={(event) => { event.preventDefault(); if (!pending) onCancel(); }}>
    <h2 id={`${descriptionId}-title`}>{title}</h2>
    <div id={descriptionId}>{description}</div>
    <div className="action-group">
      <button type="button" className="secondary-button" disabled={pending} onClick={onCancel}>{cancelLabel}</button>
      <button type="button" className={danger ? "button button-danger" : "button"} disabled={pending} onClick={onConfirm}>{confirmLabel}</button>
    </div>
  </dialog>;
}
