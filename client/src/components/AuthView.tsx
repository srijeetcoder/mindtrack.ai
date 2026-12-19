import { useState } from "react";
import { useTranslation } from "react-i18next";
import { BrainCircuit, Languages, Loader2, Sparkles } from "lucide-react";
import { api, setStoredToken, type AuthUser } from "../lib/api";
import { asLanguage } from "../lib/format";

interface AuthViewProps {
  onAuthenticated: (user: AuthUser) => void;
}

export function AuthView({ onAuthenticated }: AuthViewProps) {
  const { t, i18n } = useTranslation();
  const [mode, setMode] = useState<"login" | "register">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [batchCode, setBatchCode] = useState("PS03-2026");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const lang = asLanguage(i18n.language);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (loading) return;
    setError(null);
    setLoading(true);
    try {
      const res =
        mode === "login"
          ? await api.login(email, password)
          : await api.register({
              email,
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

  function fillDemoStudent() {
    setMode("login");
    setEmail("aarav@mindtrack.test");
    setPassword("DemoPass123!");
    setError(null);
  }

  return (
    <div className="login-atmosphere relative flex min-h-[100dvh] items-center justify-center overflow-hidden px-4 py-10">
      <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
        <span className="login-wave" />
        <span className="login-wave" />
        <span className="login-wave" />
      </div>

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
              className="input-field min-h-11 w-full px-3 py-2.5 text-sm"
            />
          </div>

          <div>
            <label htmlFor="auth-password" className="mb-1 block text-xs font-medium text-[#252B29]">
              {t("auth.password")}
            </label>
            <input
              id="auth-password"
              type="password"
              required
              autoComplete={mode === "register" ? "new-password" : "current-password"}
              minLength={mode === "register" ? 8 : 1}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="input-field min-h-11 w-full px-3 py-2.5 text-sm"
            />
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

        <div className="mt-5 border-t border-[#EFEEE8] pt-4">
          <button
            type="button"
            onClick={fillDemoStudent}
            disabled={loading}
            className="btn-secondary min-h-11 w-full py-2.5 text-xs"
          >
            <Sparkles className="h-3.5 w-3.5" strokeWidth={1.8} />
            {t("auth.demoBtn")}
          </button>
        </div>
      </div>
    </div>
  );
}
