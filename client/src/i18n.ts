import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import en from "./locales/en.json";
import bn from "./locales/bn.json";

const LANGUAGE_KEY = "mindtrack_lang";

export function getStoredLanguage(): "en" | "bn" | null {
  try {
    const stored = globalThis.localStorage?.getItem(LANGUAGE_KEY);
    if (stored === "bn" || stored === "en") return stored;
    return null;
  } catch {
    return null;
  }
}

const initialLanguage = getStoredLanguage() ?? "en";

function persistLanguage(language: string): void {
  const normalized = language === "bn" ? "bn" : "en";
  try {
    globalThis.localStorage?.setItem(LANGUAGE_KEY, normalized);
  } catch {
    // Storage can be unavailable in privacy-restricted contexts.
  }
  if (typeof document !== "undefined") {
    document.documentElement.lang = normalized;
  }
}

if (typeof document !== "undefined") {
  document.documentElement.lang = initialLanguage;
}

i18n.use(initReactI18next).init({
  resources: {
    en: { translation: en },
    bn: { translation: bn },
  },
  lng: initialLanguage,
  fallbackLng: false,
  supportedLngs: ["en", "bn"],
  interpolation: {
    escapeValue: false,
  },
});

i18n.on("languageChanged", persistLanguage);

export { LANGUAGE_KEY };
export default i18n;
