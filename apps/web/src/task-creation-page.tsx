import { type ReactNode } from "react";
import { Page } from "./app";
import { ActionDialog } from "./ui/action-dialog";
import type { TranslationKey } from "./i18n/core";

export function TaskCreationPage({ title, description, actionLabel, creation, children }: {
  title: string;
  description?: string;
  actionLabel: TranslationKey;
  creation: ReactNode;
  children: ReactNode;
}) {
  return <Page title={title} description={description} actions={
    <ActionDialog title={actionLabel} triggerLabel={actionLabel}>{creation}</ActionDialog>
  }>
    {children}
  </Page>;
}
