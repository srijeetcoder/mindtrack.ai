import { useState } from "react";
import { useTranslation } from "react-i18next";
import { BrainCircuit, Eye, EyeOff, Loader2 } from "lucide-react";
import { api, setStoredToken, type AuthUser } from "../lib/api";
import { asLanguage, prefersReducedMotion } from "../lib/format";
import { BootLoader } from "./BootLoader";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function passwordStrength(password: string): 0 | 1 | 2 | 3 | 4 {
  if (!password) return 0;
  let score = 0;
  if (password.length >= 8) score += 1;
  if (password.length >= 12) score += 1;
  if (/[a-z]/.test(password) && /[A-Z]/.test(password)) score += 1;
  if (/\d/.test(password)) score += 1;
  if (/[^A-Za-z0-9]/.test(password)) score += 1;
  if (password.length < 8) return 1;
  return Math.min(4, Math.max(1, score - 1)) as 1 | 2 | 3 | 4;
}

interface AuthViewProps {
  onAuthenticated: (user: AuthUser) => void;
  initialMode?: "login" | "register";
  onBack?: () => void;
}

export function AuthView({ onAuthenticated, initialMode = "login", onBack }: AuthViewProps) {
  const { t, i18n } = useTranslation();
  const [mode, setMode] = useState<"login" | "register">(initialMode);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [batchCode, setBatchCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [emailTouched, setEmailTouched] = useState(false);
  const [leaving, setLeaving] = useState(false);

  const lang = asLanguage(i18n.language);
  const emailValid = EMAIL_PATTERN.test(email.trim());
  const showEmailError = emailTouched && email.length > 0 && !emailValid;
  const strength = passwordStrength(password);
  const strengthLabel = [t("auth.strengthWeak"), t("auth.strengthWeak"), t("auth.strengthFair"), t("auth.strengthGood"), t("auth.strengthStrong")][strength];
  const strengthColor = ["#e3dfd2", "#D98A7E", "#E3B341", "#7FB069", "#3c4f3a"][strength];

  // Calm exit: card fades/scales down while the branded veil fades in,
  // then the parent swaps views underneath it (dashboard / landing).
  function leaveTo(next: () => void) {
    if (prefersReducedMotion()) { next(); return; }
    setLeaving(true);
    window.setTimeout(next, 340);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (loading) return;
    setEmailTouched(true);
    if (!emailValid) return;
    setError(null);
    setLoading(true);
    try {
      const res =
        mode === "login"
          ? await api.login(email.trim(), password)
          : await api.register({
              email: email.trim(),
              name,
              password,
              preferredLang: lang,
              batchCode: batchCode.trim() || undefined,
            });
      setStoredToken(res.token);
      leaveTo(() => onAuthenticated(res.user));
    } catch {
      setError(mode === "login" ? t("auth.error") : t("auth.registerError"));
    } finally {
      setLoading(false);
    }
  }

  return (
    <div data-allow-paste className={`login-atmosphere relative flex min-h-[100dvh] items-center justify-center overflow-hidden px-4 py-10${leaving ? " auth-leaving" : ""}`}>
      <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
        <span className="login-wave" />
        <span className="login-wave" />
        <span className="login-wave" />
      </div>


      <div className="auth-card relative z-10 w-full max-w-[440px] rounded-[28px] border border-[#E7E1D1] bg-[#FFFDF8]/95 px-6 py-8 shadow-[0_1px_2px_rgba(42,45,36,.05),0_24px_60px_-12px_rgba(60,79,58,.22)] backdrop-blur-xl sm:px-9 sm:py-10">
        <div className="mb-8 text-center">
          <button type="button" onClick={() => onBack && leaveTo(onBack)} aria-label={t("landing.backToLanding")} className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#3c4f3a] text-white shadow-[0_10px_24px_rgba(60,79,58,.25)] transition-transform hover:scale-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3c4f3a] focus-visible:ring-offset-2">
            <BrainCircuit className="h-6 w-6" strokeWidth={1.8} />
          </button>
          <p className="mt-5 text-[11px] font-semibold uppercase tracking-[.22em] text-[#7A6A45]">{t("appTitle")}</p>
          <h1 className="landing-serif mt-2 text-[32px] leading-tight text-[#2a2d24]">
            {mode === "login" ? t("auth.welcomeBack") : t("auth.welcomeRegister")}
          </h1>
          <p className="mx-auto mt-2 max-w-[36ch] text-sm leading-relaxed text-[#65685c]">
            {mode === "login" ? t("auth.loginSub") : t("auth.registerSub")}
          </p>
        </div>

        <div className="relative mb-7 grid grid-cols-2 rounded-full border border-[#E7E1D1] bg-[#F3EFE3] p-1" role="tablist" aria-label={t("appTitle")}>
          <span
            aria-hidden="true"
            className="absolute inset-y-1 left-1 w-[calc(50%-4px)] rounded-full bg-white shadow-[0_2px_10px_rgba(42,45,36,.12)] transition-transform duration-300 ease-out"
            style={{ transform: mode === "register" ? "translateX(100%)" : "translateX(0)" }}
          />
          <button
            type="button"
            role="tab"
            aria-selected={mode === "login"}
            onClick={() => { setMode("login"); setError(null); }}
            className={`relative z-10 min-h-11 rounded-full text-sm font-semibold transition-colors duration-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3c4f3a] ${
              mode === "login" ? "text-[#3c4f3a]" : "text-[#65685c] hover:text-[#2a2d24]"
            }`}
          >
            {t("auth.loginTab")}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === "register"}
            onClick={() => { setMode("register"); setError(null); }}
            className={`relative z-10 min-h-11 rounded-full text-sm font-semibold transition-colors duration-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3c4f3a] ${
              mode === "register" ? "text-[#3c4f3a]" : "text-[#65685c] hover:text-[#2a2d24]"
            }`}
          >
            {t("auth.registerTab")}
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-5">
          {mode === "register" && (
            <div>
              <label htmlFor="auth-name" className="mb-1.5 block text-[13px] font-semibold tracking-wide text-[#3D4742]">
                {t("auth.name")}
              </label>
              <input
                id="auth-name"
                type="text"
                required
                autoComplete="name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="input-field auth-input min-h-12 w-full px-4 py-3 text-[15px]"
              />
            </div>
          )}

          <div>
            <label htmlFor="auth-email" className="mb-1.5 block text-[13px] font-semibold tracking-wide text-[#3D4742]">
              {t("auth.email")}
            </label>
            <input
              id="auth-email"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              onBlur={() => setEmailTouched(true)}
              aria-invalid={showEmailError}
              aria-describedby={showEmailError ? "auth-email-error" : undefined}
              className={`input-field auth-input min-h-12 w-full px-4 py-3 text-[15px] ${showEmailError ? "border-[#D98A7E] focus:border-[#A3392F]" : ""}`}
            />
            {showEmailError && (
              <p id="auth-email-error" role="alert" className="mt-1.5 text-xs font-medium text-[#A3392F]">
                {t("auth.invalidEmail")}
              </p>
            )}
          </div>

          <div>
            <label htmlFor="auth-password" className="mb-1.5 block text-[13px] font-semibold tracking-wide text-[#3D4742]">
              {t("auth.password")}
            </label>
            <div className="relative">
              <input
                id="auth-password"
                type={showPassword ? "text" : "password"}
                required
                autoComplete={mode === "register" ? "new-password" : "current-password"}
                minLength={mode === "register" ? 8 : 1}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                aria-describedby={mode === "register" ? "auth-password-hint" : undefined}
                className="input-field auth-input min-h-12 w-full px-4 py-3 pr-12 text-[15px]"
              />
              <button
                type="button"
                onClick={() => setShowPassword((current) => !current)}
                aria-label={showPassword ? t("auth.hidePassword") : t("auth.showPassword")}
                aria-pressed={showPassword}
                className="absolute right-1.5 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg text-[#65685c] transition-colors hover:bg-[#F5F4EF] hover:text-[#3c4f3a] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3c4f3a]"
              >
                {showPassword ? <EyeOff className="h-4 w-4" strokeWidth={1.8} /> : <Eye className="h-4 w-4" strokeWidth={1.8} />}
              </button>
            </div>
            {mode === "register" && (
              <div className="mt-2">
                <div className="flex gap-1.5" role="progressbar" aria-valuenow={strength} aria-valuemin={0} aria-valuemax={4} aria-label={t("auth.passwordStrength")}>
                  {[1, 2, 3, 4].map((segment) => (
                    <span key={segment} className="h-1.5 flex-1 rounded-full transition-colors duration-300" style={{ backgroundColor: segment <= strength ? strengthColor : "#e3dfd2" }} />
                  ))}
                </div>
                <p id="auth-password-hint" aria-live="polite" className="mt-1.5 text-xs text-[#65685c]">
                  {password ? <><span className="font-semibold" style={{ color: strengthColor }}>{t("auth.passwordStrength")}: {strengthLabel}</span>{" · "}</> : null}
                  {t("auth.passwordHint")}
                </p>
              </div>
            )}
          </div>

          {mode === "register" && (
            <div>
              <label htmlFor="auth-batch" className="mb-1.5 block text-[13px] font-semibold tracking-wide text-[#3D4742]">
                {t("auth.batchCode")}
              </label>
              <input
                id="auth-batch"
                type="text"
                value={batchCode}
                onChange={(e) => setBatchCode(e.target.value)}
                className="input-field auth-input min-h-12 w-full px-4 py-3 text-[15px]"
              />
            </div>
          )}

          {error && (
            <div role="alert" className="alert-error px-3 py-2 text-xs">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            aria-busy={loading}
            className="btn-primary btn-pill min-h-12 w-full py-3 text-[15px]"
          >
            {loading && <Loader2 className="h-4 w-4 animate-spin" />}
            {loading
              ? mode === "login" ? t("auth.submitting") : t("auth.registering")
              : mode === "login" ? t("auth.signInBtn") : t("auth.registerBtn")}
          </button>
        </form>
        <p className="mt-6 text-center text-xs text-[#8A918B]">{t("landing.poweredBy")} <span className="font-semibold text-[#3c4f3a]">Geniffy</span></p>
      </div>
      {leaving && <BootLoader entering />}
    </div>
  );
}
