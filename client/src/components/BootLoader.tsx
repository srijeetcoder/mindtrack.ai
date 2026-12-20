import { useTranslation } from "react-i18next";

/**
 * Branded boot loader. Mirrors the inline critical loader in index.html so
 * first paint and React mount look identical — no white flash, no jump.
 * Shown only while auth/session state resolves (plus a short minimum in
 * App to avoid a flash), then fades out over the mounted content.
 */
export function BootLoader({ leaving = false, entering = false }: { leaving?: boolean; entering?: boolean }) {
  const { t } = useTranslation();
  return (
    <div
      className={`boot-loader${leaving ? " boot-loader--leaving" : ""}${entering ? " boot-loader--entering" : ""}`}
      role="status"
      aria-label={t("common.loading")}
    >
      <div className="boot-loader__inner" aria-hidden="true">
        <span className="boot-loader__mark">
          <svg viewBox="0 0 64 64" className="boot-loader__glyph" focusable="false">
            <path d="M14 44 C14 28 26 16 38 20 C50 24 52 38 42 45 C34 51 24 46 25 37" fill="none" stroke="currentColor" strokeWidth="5.5" strokeLinecap="round" /><circle cx="14" cy="44" r="4" fill="#c9a45c" /><path d="M38 20 C38 12 44 7 51 7 C51 15 46 20 38 20Z" fill="#a8b394" />
          </svg>
        </span>
        <p className="boot-loader__wordmark">{t("appTitle")}</p>
        <p className="boot-loader__tagline">{t("brandTagline")}</p>
        <span className="boot-loader__bar"><span className="boot-loader__bar-fill" /></span>
      </div>
    </div>
  );
}
