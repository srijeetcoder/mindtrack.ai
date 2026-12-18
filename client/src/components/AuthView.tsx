import { useState } from "react";
import { useTranslation } from "react-i18next";
import { BrainCircuit, Sparkles } from "lucide-react";
import { api, setStoredToken, type AuthUser } from "../lib/api";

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

  const lang = (i18n.language === "bn" ? "bn" : "en") as "en" | "bn";

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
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
    } catch (err) {
      setError(err instanceof Error ? err.message : "Authentication failed");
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
    <div className="login-atmosphere relative min-h-[100dvh] overflow-hidden flex items-center justify-center px-4 py-10">
      <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
        <span className="login-wave" />
        <span className="login-wave" />
        <span className="login-wave" />
      </div>
      <div className="relative z-10 w-full max-w-md rounded-[24px] border border-white/70 bg-white/90 p-6 shadow-[0_24px_80px_rgba(49,91,76,.16)] backdrop-blur-xl sm:p-8">
        <div className="flex items-center gap-3 mb-6">
             <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#315B4C] text-white">
             <BrainCircuit className="h-6 w-6" strokeWidth={1.8} />
          </div>
          <div>
            <h1 className="text-xl font-bold text-slate-900">{t("appTitle")}</h1>
            <p className="text-xs text-slate-500">{t("appSubtitle")}</p>
          </div>
        </div>

        <div className="grid grid-cols-2 rounded-lg bg-slate-100 p-1 mb-6">
          <button
            type="button"
            onClick={() => {
              setMode("login");
              setError(null);
            }}
            className={`rounded-md py-1.5 text-sm font-medium transition ${
              mode === "login"
                ? "bg-white text-slate-900 shadow-sm"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            {t("auth.loginTab")}
          </button>
          <button
            type="button"
            onClick={() => {
              setMode("register");
              setError(null);
            }}
            className={`rounded-md py-1.5 text-sm font-medium transition ${
              mode === "register"
                ? "bg-white text-slate-900 shadow-sm"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            {t("auth.registerTab")}
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {mode === "register" && (
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                {t("auth.name")}
              </label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
              />
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              {t("auth.email")}
            </label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              {t("auth.password")}
            </label>
            <input
              type="password"
              required
              minLength={mode === "register" ? 8 : 1}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
            />
          </div>

          {mode === "register" && (
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                {t("auth.batchCode")}
              </label>
              <input
                type="text"
                value={batchCode}
                onChange={(e) => setBatchCode(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
              />
            </div>
          )}

          {error && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-xl bg-emerald-700 py-2.5 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-50 transition"
          >
            {loading ? "..." : mode === "login" ? t("auth.signInBtn") : t("auth.registerBtn")}
          </button>
        </form>

        <div className="mt-5 border-t border-slate-100 pt-4">
          <button
            type="button"
            onClick={fillDemoStudent}
            className="w-full flex items-center justify-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50/70 py-2 text-xs font-medium text-emerald-700 hover:bg-emerald-100 transition"
          >
            <Sparkles className="h-3.5 w-3.5" />
            {t("auth.demoBtn")}
          </button>
        </div>
      </div>
    </div>
  );
}
