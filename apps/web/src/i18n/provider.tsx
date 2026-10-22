import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { createTranslator, localizeMessage, detectLocale, type Params, type Locale } from "./core";

export const localeStorageKey = "stocksense.locale";
const Context = createContext<{ locale: Locale; setLocale: (locale: Locale) => void }>({ locale: "en", setLocale: () => undefined });

function initialLanguage() {
  let saved: string | null = null;
  try { saved = localStorage.getItem(localeStorageKey); } catch { /* Browser storage may be disabled. */ }
  return detectLocale(saved, navigator.languages?.length ? navigator.languages : [navigator.language]);
}

export function I18nProvider({ children, initialLocale }: { children: ReactNode; initialLocale?: Locale }) {
  const [locale, updateLocale] = useState<Locale>(() => initialLocale ?? initialLanguage());
  const setLocale = (next: Locale) => {
    if (next !== "en" && next !== "th") return;
    updateLocale(next);
    try { localStorage.setItem(localeStorageKey, next); } catch { /* In-memory switching still works. */ }
  };
  useEffect(() => { document.documentElement.lang = locale; }, [locale]);
  return <Context.Provider value={{ locale, setLocale }}>{children}</Context.Provider>;
}

export function useI18n() {
  const value = useContext(Context);
  return { ...value, t: (key: string, params?: Params) => params ? createTranslator(value.locale)(key, params) : localizeMessage(key, value.locale) };
}
