import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import en from "./locales/en.json";

const LANGUAGE_KEY = "mindtrack_lang";

export function getStoredLanguage(): "en" | "bn" | null {
  try {
    const stored = globalThis.sessionStorage?.getItem(LANGUAGE_KEY) ?? globalThis.localStorage?.getItem(LANGUAGE_KEY);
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
    globalThis.sessionStorage?.setItem(LANGUAGE_KEY, normalized);
    globalThis.localStorage?.setItem(LANGUAGE_KEY, normalized);
  } catch {
    // Storage can be unavailable in privacy-restricted contexts.
  }
  if (typeof document !== "undefined") {
    document.documentElement.lang = normalized;
  }
}

// Bengali locale + serif font load on demand so English-first visitors
// (the common case) never download them.
let bnLoading: Promise<void> | null = null;
function loadBengali(): Promise<void> {
  if (i18n.hasResourceBundle("bn", "translation")) return Promise.resolve();
  bnLoading ??= import("./locales/bn.json").catch((err) => { bnLoading = null; throw err; }).then((mod) => {
    i18n.addResourceBundle("bn", "translation", mod.default, true, true);
    if (typeof document !== "undefined" && !document.querySelector('link[data-bn-font]')) {
      const link = document.createElement("link");
      link.rel = "stylesheet";
      link.dataset.bnFont = "1";
      link.href =
        "https://fonts.googleapis.com/css2?family=Noto+Serif+Bengali:wght@400;500&display=swap";
      document.head.appendChild(link);
    }
  });
  return bnLoading;
}

export async function setLanguage(language: "en" | "bn"): Promise<void> {
  if (language === "bn") await loadBengali();
  await i18n.changeLanguage(language);
}

if (typeof document !== "undefined") {
  document.documentElement.lang = initialLanguage;
}

i18n.use(initReactI18next).init({
  resources: {
    en: { translation: en },
  },
  lng: "en",
  fallbackLng: false,
  supportedLngs: ["en", "bn"],
  interpolation: {
    escapeValue: false,
  },
});

i18n.on("languageChanged", persistLanguage);

if (initialLanguage === "bn") {
  void setLanguage("bn");
}

export { LANGUAGE_KEY };
export default i18n;
