import { useCallback, useEffect, useLayoutEffect, useRef, type KeyboardEvent } from "react";

// Owns only input timing. Validation, applied filters and requests stay with the feature.
export function useLiveSearch(onApply: () => void) {
  const latestApply = useRef(onApply);
  const pending = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const composing = useRef(false);
  useLayoutEffect(() => { latestApply.current = onApply; }, [onApply]);
  const cancel = useCallback(() => { clearTimeout(pending.current); pending.current = undefined; }, []);
  useEffect(() => cancel, [cancel]);
  const apply = useCallback(() => {
    cancel();
    if (!composing.current) latestApply.current();
  }, [cancel]);
  const schedule = useCallback(() => {
    cancel();
    if (!composing.current) pending.current = setTimeout(apply, 350);
  }, [apply, cancel]);
  const inputProps = {
    enterKeyHint: "search" as const,
    onCompositionStart: () => { composing.current = true; cancel(); },
    onCompositionEnd: () => { composing.current = false; schedule(); },
    onKeyDown: (event: KeyboardEvent<HTMLInputElement>) => {
      if (event.key === "Enter" && (composing.current || event.nativeEvent.isComposing || event.keyCode === 229)) event.preventDefault();
    },
  };
  return { apply, schedule, cancel, inputProps };
}
