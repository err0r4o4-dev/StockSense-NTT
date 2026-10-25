import type { ReactNode } from "react";
import type { TranslationKey } from "../i18n/core";
import { Text } from "../i18n/text";

/** Progressive disclosure for caveats that should not compete with the primary task. */
export function InfoDetails({ summary, children }: { summary: TranslationKey; children: ReactNode }) {
  return <details className="data-notes"><summary role="button"><Text value={summary} /></summary>{children}</details>;
}
