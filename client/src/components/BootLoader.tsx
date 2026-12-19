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
            <path d="M17 43V21h6l9 11 9-11h6v22h-6V31l-9 11-9-11v12z" fill="currentColor" />
          </svg>
        </span>
        <p className="boot-loader__wordmark">{t("appTitle")}</p>
        <p className="boot-loader__tagline">{t("brandTagline")}</p>
        <span className="boot-loader__bar"><span className="boot-loader__bar-fill" /></span>
      </div>
    </div>
  );
}
