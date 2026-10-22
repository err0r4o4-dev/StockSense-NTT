import type { TranslationKey } from "./core";
import { useI18n } from "./provider";

/** Only use for developer-owned copy, never names or other user-supplied content. */
export function Text({ value }: { value: TranslationKey }) {
  const { t } = useI18n();
  return <>{t(value)}</>;
}
