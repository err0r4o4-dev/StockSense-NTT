import { useI18n } from "./provider";

export function LanguageSelect() {
  const { locale, setLocale, t } = useI18n();
  return <div className="language-select" role="group" aria-label={t("Language")}>
    <button type="button" lang="th" aria-pressed={locale === "th"} onClick={() => setLocale("th")}>TH</button>
    <button type="button" lang="en" aria-pressed={locale === "en"} onClick={() => setLocale("en")}>EN</button>
  </div>;
}
