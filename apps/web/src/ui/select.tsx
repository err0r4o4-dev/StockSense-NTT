import { Children, Fragment, cloneElement, forwardRef, isValidElement, useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type ComponentPropsWithoutRef, type CSSProperties, type KeyboardEvent, type ReactElement, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown, LoaderCircle, Search, SearchX, type LucideIcon } from "lucide-react";
import { useI18n } from "../i18n/provider";
import "./select.css";

type SelectProps = Omit<ComponentPropsWithoutRef<"select">, "multiple" | "size"> & {
  searchable?: boolean;
  optionIcon?: LucideIcon;
};
type Choice = { value: string; label: string; description?: string; disabled: boolean; index: number };

// Keep native options/form semantics when collapsed; the popup owns option semantics
// while expanded, so assistive technology never encounters the same choices twice.
function nativeChildren(children: ReactNode, expanded: boolean): ReactNode {
  return Children.map(children, (child) => {
    if (!isValidElement(child)) return child;
    if (child.type === "option") return cloneElement(child as ReactElement<{ "aria-hidden"?: boolean }>, { "aria-hidden": expanded || undefined });
    if (child.type === Fragment || child.type === "optgroup") {
      const group = child as ReactElement<{ children?: ReactNode }>;
      return cloneElement(group, { children: nativeChildren(group.props.children, expanded) });
    }
    return child;
  });
}

/** A single-value native form control enhanced with StockSense's portalled list. */
export const Select = forwardRef<HTMLSelectElement, SelectProps>(function Select({
  children, className = "", searchable, optionIcon: OptionIcon,
  onChange, onKeyDown, onMouseDown, onClick, disabled, id, ...props
}, forwardedRef) {
  const { t } = useI18n();
  const generatedId = useId();
  const controlId = id ?? generatedId;
  const listId = `${controlId}-choices`;
  const control = useRef<HTMLSelectElement | null>(null);
  const popup = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [choices, setChoices] = useState<Choice[]>([]);
  const [term, setTerm] = useState("");
  const [active, setActive] = useState<number | null>(null);
  const [position, setPosition] = useState<CSSProperties>({});
  const typeahead = useRef({ text: "", at: 0 });
  const nativeSelectionClick = useRef(false);
  const open = expanded && !disabled;
  const canSearch = searchable ?? choices.length > 8;
  const filtered = choices.filter((choice) => `${choice.label} ${choice.description ?? ""}`.toLocaleLowerCase().includes(term.trim().toLocaleLowerCase()));
  const enabled = filtered.filter((choice) => !choice.disabled);
  const activeChoice = filtered.find((choice) => choice.index === active);
  const activeId = activeChoice ? `${listId}-${activeChoice.index}` : undefined;
  const setRef = useCallback((element: HTMLSelectElement | null) => {
    control.current = element;
    if (typeof forwardedRef === "function") forwardedRef(element);
    else if (forwardedRef) forwardedRef.current = element;
  }, [forwardedRef]);

  const close = (restoreFocus = false) => {
    setExpanded(false);
    if (restoreFocus) control.current?.focus({ preventScroll: true });
  };
  const show = (initialText = "") => {
    const select = control.current;
    if (!select || select.matches(":disabled")) return;
    typeahead.current = { text: initialText.toLocaleLowerCase(), at: Date.now() };
    const options = Array.from(select.options);
    setTerm((searchable ?? options.length > 8) ? initialText : "");
    setActive(initialText ? options.findIndex((option) => !option.disabled && !option.hidden && !option.closest("optgroup")?.disabled && option.label.toLocaleLowerCase().startsWith(initialText.toLocaleLowerCase())) : select.selectedIndex);
    setExpanded(true);
  };

  useLayoutEffect(() => { if (disabled) setExpanded(false); }, [disabled]);

  useLayoutEffect(() => {
    if (!open || !control.current) return;
    const select = control.current;
    const read = () => {
      const next = Array.from(select.options).flatMap((option, index): Choice[] => option.hidden ? [] : [{
        value: option.value, label: option.label, description: option.dataset.description,
        disabled: option.disabled || Boolean(option.closest("optgroup")?.disabled), index,
      }]);
      setChoices((prior) => JSON.stringify(prior) === JSON.stringify(next) ? prior : next);
    };
    read();
    const observer = new MutationObserver(read);
    observer.observe(select, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ["disabled", "hidden", "label", "value", "data-description"] });
    return () => observer.disconnect();
  }, [open]);

  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const select = control.current;
      if (!select || select.matches(":disabled") || select.closest("[inert]")) { setExpanded(false); return; }
      const rect = select.getBoundingClientRect();
      const viewport = window.visualViewport;
      const leftEdge = viewport?.offsetLeft ?? 0;
      const topEdge = viewport?.offsetTop ?? 0;
      const width = viewport?.width ?? window.innerWidth;
      const height = viewport?.height ?? window.innerHeight;
      const roomBelow = topEdge + height - rect.bottom - 14;
      const roomAbove = rect.top - topEdge - 14;
      const above = roomBelow < 240 && roomAbove > roomBelow;
      const maxHeight = Math.max(0, Math.min(360, above ? roomAbove : roomBelow));
      const popupWidth = Math.min(Math.max(rect.width, 280), width - 16);
      setPosition({ left: Math.max(leftEdge + 8, Math.min(rect.left, leftEdge + width - popupWidth - 8)), width: popupWidth, maxHeight,
        ...(above ? { bottom: window.innerHeight - rect.top + 6, top: undefined } : { top: rect.bottom + 6, bottom: undefined }) });
    };
    const onScroll = (event: Event) => { if (!popup.current?.contains(event.target as Node)) place(); };
    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", onScroll, true);
    window.visualViewport?.addEventListener("resize", place);
    window.visualViewport?.addEventListener("scroll", place);
    const observer = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(place);
    if (control.current) observer?.observe(control.current);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", onScroll, true);
      window.visualViewport?.removeEventListener("resize", place);
      window.visualViewport?.removeEventListener("scroll", place);
      observer?.disconnect();
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    if (canSearch) search.current?.focus({ preventScroll: true });
    const outside = (event: Event) => {
      const target = event.target as Node;
      if (target !== control.current && !popup.current?.contains(target)) setExpanded(false);
    };
    const reset = () => setExpanded(false);
    const form = control.current?.form;
    document.addEventListener("pointerdown", outside);
    document.addEventListener("focusin", outside);
    form?.addEventListener("reset", reset);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("focusin", outside);
      form?.removeEventListener("reset", reset);
    };
  }, [open, canSearch]);

  useEffect(() => {
    if (open && activeId) document.getElementById(activeId)?.scrollIntoView?.({ block: "nearest" });
  }, [open, activeId]);

  // Dispatch through the real select so RHF, feature authorization handlers and
  // controlled-value rejection remain authoritative. Never call consumers directly.
  const commit = (choice: Choice) => {
    const select = control.current;
    const option = select?.options[choice.index];
    if (!select || select.matches(":disabled") || !option || option.value !== choice.value || option.disabled || option.closest("optgroup")?.disabled) { close(); return; }
    if (select.value !== choice.value) {
      select.value = choice.value;
      select.dispatchEvent(new Event("input", { bubbles: true }));
      select.dispatchEvent(new Event("change", { bubbles: true }));
    }
    close(true);
  };

  const keyDown = (event: KeyboardEvent<HTMLSelectElement | HTMLInputElement>) => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "Tab") {
      if (open) {
        // Continue the browser's normal tab sequence from the form control,
        // rather than from the popup portal at the end of the document.
        if (event.target === search.current) control.current?.focus({ preventScroll: true });
        close();
      }
      return;
    }
    if (event.key === "Escape" && open) { event.preventDefault(); event.stopPropagation(); close(true); return; }
    if (["ArrowDown", "ArrowUp", "Enter", " ", "Home", "End"].includes(event.key)) {
      if (event.target === search.current && [" ", "Home", "End"].includes(event.key)) return;
      event.preventDefault();
      if (!open) { show(); return; }
      if (event.key === "Enter" || event.key === " ") { if (activeChoice && !activeChoice.disabled) commit(activeChoice); return; }
      if (event.key === "Home" || event.key === "End") { setActive((event.key === "Home" ? enabled[0] : enabled.at(-1))?.index ?? null); return; }
      const current = enabled.findIndex((choice) => choice.index === active);
      const next = current < 0 ? (event.key === "ArrowDown" ? 0 : enabled.length - 1) : Math.max(0, Math.min(enabled.length - 1, current + (event.key === "ArrowDown" ? 1 : -1)));
      setActive(enabled[next]?.index ?? null);
    } else if (event.target === control.current && event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
      event.preventDefault();
      if (!open) { show(event.key); return; }
      const now = Date.now();
      const text = (now - typeahead.current.at < 700 ? typeahead.current.text : "") + event.key.toLocaleLowerCase();
      typeahead.current = { text, at: now };
      setActive(enabled.find((choice) => choice.label.toLocaleLowerCase().startsWith(text))?.index ?? active);
    }
  };

  const name = props["aria-label"] ?? (props["aria-labelledby"] ? props["aria-labelledby"].split(/\s+/).map((label) => document.getElementById(label)?.textContent ?? "").join(" ") : Array.from(control.current?.labels ?? []).map((label) => label.textContent).join(" "));
  return <div className="ss-select" data-open={open}>
    <select {...props} id={controlId} ref={setRef} disabled={disabled} className={`${className} ss-select-control`}
      aria-expanded={open} aria-controls={open ? listId : undefined} aria-activedescendant={open && !canSearch ? activeId : undefined}
      onChange={(event) => { nativeSelectionClick.current = true; queueMicrotask(() => { nativeSelectionClick.current = false; }); onChange?.(event); setExpanded(false); }}
      onMouseDown={(event) => { nativeSelectionClick.current = false; onMouseDown?.(event); if (!event.defaultPrevented && event.button === 0) event.preventDefault(); }}
      onClick={(event) => { onClick?.(event); if (event.defaultPrevented) return; event.preventDefault(); if (nativeSelectionClick.current) { nativeSelectionClick.current = false; return; } control.current?.focus({ preventScroll: true }); if (open) close(); else show(); }}
      onKeyDown={(event) => { nativeSelectionClick.current = false; onKeyDown?.(event); if (!event.defaultPrevented) keyDown(event); }}>
      {nativeChildren(children, open)}
    </select>
    {props["aria-busy"] === true ? <LoaderCircle className="ss-select-chevron loading-icon" size={17} aria-hidden="true" /> : <ChevronDown className="ss-select-chevron" size={17} aria-hidden="true" />}
    {open && createPortal(<div ref={popup} className="ss-select-popup" style={position}>
      {canSearch && <div className="ss-select-search"><Search size={17} aria-hidden="true" /><input ref={search} type="search" aria-label={t("Search loaded choices")} placeholder={t("Search loaded choices")} aria-controls={listId} aria-activedescendant={activeId} aria-describedby={`${listId}-scope`} autoComplete="off" value={term} onChange={(event) => { setTerm(event.target.value); setActive(null); }} onKeyDown={keyDown} /></div>}
      {canSearch && <p className="ss-select-scope" id={`${listId}-scope`}>{t("Searches loaded choices only. Load more from the field when available.")}</p>}
      <div className="ss-select-options" id={listId} role="listbox" aria-label={name || t("Choices")}>
        {filtered.map((choice) => <div key={choice.index} id={`${listId}-${choice.index}`} role="option" aria-selected={control.current?.value === choice.value} aria-disabled={choice.disabled || undefined} data-active={choice.index === active} className="ss-select-option"
          onPointerMove={(event) => { if (event.pointerType !== "touch" && !choice.disabled) setActive(choice.index); }} onMouseDown={(event) => event.preventDefault()} onClick={() => { if (!choice.disabled) commit(choice); }}>
          {OptionIcon && choice.value && <OptionIcon className="ss-select-option-icon" size={18} aria-hidden="true" />}
          <span className="ss-select-option-copy"><span>{choice.label}</span>{choice.description && <small>{choice.description}</small>}</span>
          {control.current?.value === choice.value && <Check className="ss-select-check" size={18} aria-hidden="true" />}
        </div>)}
      </div>
      {!filtered.length && <div className="ss-select-empty" role="status"><SearchX size={20} aria-hidden="true" />{t(term ? "No loaded choices match." : "No choices available.")}</div>}
    </div>, control.current?.closest("dialog[open]") ?? document.body)}
  </div>;
});
