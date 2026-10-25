import { createContext, useContext, useMemo, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

const Context = createContext<{ element: HTMLDivElement | null; attach: (element: HTMLDivElement | null) => void } | null>(null);

/** Move presentation only: feature forms, authority and recovery stay mounted. */
export function PageActionProvider({ children }: { children: ReactNode }) {
  const [element, attach] = useState<HTMLDivElement | null>(null);
  const value = useMemo(() => ({ element, attach }), [element]);
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

export function PageActionSlot({ children }: { children?: ReactNode }) {
  const context = useContext(Context);
  return <div className="page-actions" ref={context?.attach}>{children}</div>;
}

export function PageAction({ children }: { children: ReactNode }) {
  const context = useContext(Context);
  return context?.element ? createPortal(children, context.element) : <>{children}</>;
}
