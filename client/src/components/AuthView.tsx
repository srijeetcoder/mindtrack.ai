import { useState } from "react";
import { useTranslation } from "react-i18next";
import { BrainCircuit, Eye, EyeOff, Languages, Loader2 } from "lucide-react";
import { api, setStoredToken, type AuthUser } from "../lib/api";
import { asLanguage } from "../lib/format";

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

  const lang = asLanguage(i18n.language);
  const emailValid = EMAIL_PATTERN.test(email.trim());
  const showEmailError = emailTouched && email.length > 0 && !emailValid;
  const strength = passwordStrength(password);
  const strengthLabel = [t("auth.strengthWeak"), t("auth.strengthWeak"), t("auth.strengthFair"), t("auth.strengthGood"), t("auth.strengthStrong")][strength];
  const strengthColor = ["#E6E5DE", "#D98A7E", "#E3B341", "#7FB069", "#315B4C"][strength];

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
      onAuthenticated(res.user);
    } catch {
      setError(mode === "login" ? t("auth.error") : t("auth.registerError"));
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="login-atmosphere relative flex min-h-[100dvh] items-center justify-center overflow-hidden px-4 py-10">
      <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
        <span className="login-wave" />
        <span className="login-wave" />
        <span className="login-wave" />
      </div>

      {onBack && (
        <button type="button" onClick={onBack} className="btn-secondary absolute left-4 top-4 z-20 min-h-11 px-3 text-xs">
          ← {t("landing.back")}
        </button>
      )}
      <button
        type="button"
        onClick={() => void i18n.changeLanguage(i18n.language === "bn" ? "en" : "bn")}
        aria-label={t("common.switchLanguage")}
        className="btn-secondary absolute right-4 top-4 z-20 min-h-11 px-3 text-xs"
      >
        <Languages className="h-4 w-4" strokeWidth={1.8} />
        {t("langToggle")}
      </button>

      <div className="relative z-10 w-full max-w-md rounded-[26px] border border-white/70 bg-white/90 p-6 shadow-[0_24px_80px_rgba(49,91,76,.16)] backdrop-blur-xl sm:p-8">
        <div className="mb-6 flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[#315B4C] text-white shadow-[0_10px_24px_rgba(49,91,76,.22)]">
            <BrainCircuit className="h-6 w-6" strokeWidth={1.8} />
          </div>
          <div>
            <h1 className="text-xl font-bold tracking-tight text-[#252B29]">{t("appTitle")}</h1>
            <p className="text-xs text-[#747C76]">{t("appSubtitle")}</p>
          </div>
        </div>

        <div className="mb-6 grid grid-cols-2 rounded-xl bg-[#F5F4EF] p-1" role="tablist" aria-label={t("appTitle")}>
          <button
            type="button"
            role="tab"
            aria-selected={mode === "login"}
            onClick={() => { setMode("login"); setError(null); }}
            className={`min-h-11 rounded-lg text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#315B4C] ${
              mode === "login" ? "bg-white text-[#315B4C] shadow-sm" : "text-[#747C76] hover:text-[#252B29]"
            }`}
          >
            {t("auth.loginTab")}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === "register"}
            onClick={() => { setMode("register"); setError(null); }}
            className={`min-h-11 rounded-lg text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#315B4C] ${
              mode === "register" ? "bg-white text-[#315B4C] shadow-sm" : "text-[#747C76] hover:text-[#252B29]"
            }`}
          >
            {t("auth.registerTab")}
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {mode === "register" && (
            <div>
              <label htmlFor="auth-name" className="mb-1 block text-xs font-medium text-[#252B29]">
                {t("auth.name")}
              </label>
              <input
                id="auth-name"
                type="text"
                required
                autoComplete="name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="input-field min-h-11 w-full px-3 py-2.5 text-sm"
              />
            </div>
          )}

          <div>
            <label htmlFor="auth-email" className="mb-1 block text-xs font-medium text-[#252B29]">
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
              className={`input-field min-h-11 w-full px-3 py-2.5 text-sm ${showEmailError ? "border-[#D98A7E] focus:border-[#A3392F]" : ""}`}
            />
            {showEmailError && (
              <p id="auth-email-error" role="alert" className="mt-1.5 text-xs font-medium text-[#A3392F]">
                {t("auth.invalidEmail")}
              </p>
            )}
          </div>

          <div>
            <label htmlFor="auth-password" className="mb-1 block text-xs font-medium text-[#252B29]">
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
                className="input-field min-h-11 w-full px-3 py-2.5 pr-11 text-sm"
              />
              <button
                type="button"
                onClick={() => setShowPassword((current) => !current)}
                aria-label={showPassword ? t("auth.hidePassword") : t("auth.showPassword")}
                aria-pressed={showPassword}
                className="absolute right-1.5 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg text-[#747C76] transition-colors hover:bg-[#F5F4EF] hover:text-[#315B4C] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#315B4C]"
              >
                {showPassword ? <EyeOff className="h-4 w-4" strokeWidth={1.8} /> : <Eye className="h-4 w-4" strokeWidth={1.8} />}
              </button>
            </div>
            {mode === "register" && (
              <div className="mt-2">
                <div className="flex gap-1.5" role="progressbar" aria-valuenow={strength} aria-valuemin={0} aria-valuemax={4} aria-label={t("auth.passwordStrength")}>
                  {[1, 2, 3, 4].map((segment) => (
                    <span key={segment} className="h-1.5 flex-1 rounded-full transition-colors duration-300" style={{ backgroundColor: segment <= strength ? strengthColor : "#E6E5DE" }} />
                  ))}
                </div>
                <p id="auth-password-hint" aria-live="polite" className="mt-1.5 text-xs text-[#747C76]">
                  {password ? <><span className="font-semibold" style={{ color: strengthColor }}>{t("auth.passwordStrength")}: {strengthLabel}</span>{" · "}</> : null}
                  {t("auth.passwordHint")}
                </p>
              </div>
            )}
          </div>

          {mode === "register" && (
            <div>
              <label htmlFor="auth-batch" className="mb-1 block text-xs font-medium text-[#252B29]">
                {t("auth.batchCode")}
              </label>
              <input
                id="auth-batch"
                type="text"
                value={batchCode}
                onChange={(e) => setBatchCode(e.target.value)}
                className="input-field min-h-11 w-full px-3 py-2.5 text-sm"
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
            className="btn-primary min-h-11 w-full py-2.5 text-sm"
          >
            {loading && <Loader2 className="h-4 w-4 animate-spin" />}
            {loading
              ? mode === "login" ? t("auth.submitting") : t("auth.registering")
              : mode === "login" ? t("auth.signInBtn") : t("auth.registerBtn")}
          </button>
        </form>

      </div>
    </div>
  );
}
