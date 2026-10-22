import { useId } from "react";
import { useI18n } from "./provider";

export function LanguageSelect() {
  const { locale, setLocale, t } = useI18n();
  const id = useId();
  return <div className="language-select"><label htmlFor={id}>{t("Language")}</label><select id={id} value={locale} onChange={(event) => setLocale(event.target.value === "th" ? "th" : "en")}><option value="en" lang="en">English</option><option value="th" lang="th">ไทย</option></select></div>;
}
