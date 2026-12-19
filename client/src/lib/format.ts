export type AppLanguage = "en" | "bn";

export function asLanguage(language: string | undefined | null): AppLanguage {
  return language === "bn" ? "bn" : "en";
}

export function dateLocale(language: AppLanguage): string {
  return language === "bn" ? "bn-BD" : "en-IN";
}

function toValidDate(value: string | Date | null | undefined): Date | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function formatDate(value: string | Date | null | undefined, language: AppLanguage): string | null {
  const date = toValidDate(value);
  return date ? date.toLocaleDateString(dateLocale(language)) : null;
}

export function formatDateTime(value: string | Date | null | undefined, language: AppLanguage): string | null {
  const date = toValidDate(value);
  return date ? date.toLocaleString(dateLocale(language)) : null;
}

export function prefersReducedMotion(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function scrollToSection(id: string, offset = 128): void {
  const element = document.getElementById(id);
  if (!element) return;
  const top = element.getBoundingClientRect().top + window.scrollY - offset;
  window.scrollTo({
    top: Math.max(0, top),
    behavior: prefersReducedMotion() ? "auto" : "smooth",
  });
}
