import { useEffect, useRef, useSyncExternalStore } from "react";

const mobileQuery = "(max-width: 960px)";
const subscribe = (notify: () => void) => {
  const media = window.matchMedia?.(mobileQuery);
  media?.addEventListener("change", notify);
  return () => media?.removeEventListener("change", notify);
};
const snapshot = () => window.matchMedia?.(mobileQuery).matches ?? false;

export function useNavigationDrawer(open: boolean, close: () => void) {
  const mobile = useSyncExternalStore(subscribe, snapshot, () => false);
  const aside = useRef<HTMLElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open || !mobile) return;
    const previousOverflow = document.body.style.overflow;
    const returnFocus = trigger.current;
    document.body.style.overflow = "hidden";
    aside.current?.querySelector<HTMLButtonElement>(".close")?.focus();
    const keydown = (event: KeyboardEvent) => {
      if (event.key === "Escape") { event.preventDefault(); close(); return; }
      if (event.key !== "Tab") return;
      const controls = Array.from(aside.current?.querySelectorAll<HTMLElement>('a[href], button:not([disabled])') ?? []).filter((element) => element.getClientRects().length > 0);
      const first = controls[0], last = controls.at(-1);
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
    };
    document.addEventListener("keydown", keydown);
    return () => { document.body.style.overflow = previousOverflow; document.removeEventListener("keydown", keydown); returnFocus?.focus(); };
  }, [open, mobile, close]);
  return { mobile, aside, trigger };
}
