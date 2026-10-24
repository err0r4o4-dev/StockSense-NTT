import { Plus } from "lucide-react";
import { useId, useRef, useState, type ReactNode } from "react";
import { Page } from "./app";
import { Text } from "./i18n/text";
import type { TranslationKey } from "./i18n/core";

export function TaskCreationPage({ title, description, actionLabel, creation, children }: {
  title: string;
  description?: string;
  actionLabel: TranslationKey;
  creation: ReactNode;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const formId = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  return <Page title={title} description={description} actions={
    <button ref={trigger} type="button" className="button task-create-trigger" aria-expanded={open} aria-controls={formId} onClick={() => setOpen((current) => !current)}>
      <Plus size={18} aria-hidden="true" /><Text value={actionLabel} />
    </button>
  }>
    {/* Keep forms mounted so hiding them preserves drafts and in-flight recovery. */}
    <div id={formId} className="task-create" hidden={!open}>
      {creation}
      <div className="task-create-actions"><button type="button" className="secondary-button" onClick={() => { setOpen(false); trigger.current?.focus(); }}><Text value="Hide form" /></button></div>
    </div>
    {children}
  </Page>;
}
