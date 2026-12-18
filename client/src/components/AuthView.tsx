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
    <div className="min-h-[calc(100vh-4rem)] flex items-center justify-center px-4 py-10">
      <div className="w-full max-w-md rounded-2xl border border-border bg-surface p-6 sm:p-8 shadow-sm">
        <div className="flex items-center gap-3 mb-6">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-primary-accent text-white">
            <BrainCircuit className="h-6 w-6" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-primary-text">{t("appTitle")}</h1>
            <p className="text-xs text-secondary-text">{t("appSubtitle")}</p>
          </div>
        </div>

        <div className="grid grid-cols-2 rounded-lg bg-secondary/5 p-1 mb-6">
          <button
            type="button"
            onClick={() => {
              setMode("login");
              setError(null);
            }}
            className={`rounded-md py-1.5 text-sm font-medium transition ${
              mode === "login"
                ? "bg-surface text-primary-text shadow-sm"
                : "text-secondary-text hover:text-primary-text"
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
                ? "bg-surface text-primary-text shadow-sm"
                : "text-secondary-text hover:text-primary-text"
            }`}
          >
            {t("auth.registerTab")}
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {mode === "register" && (
            <div>
              <label className="block text-xs font-medium text-primary-text mb-1">
                {t("auth.name")}
              </label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full rounded-xl border border-border px-3 py-2 text-sm focus:border-primary-accent focus:outline-none focus:ring-2 focus:ring-primary-accent/20"
              />
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-primary-text mb-1">
              {t("auth.email")}
            </label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full rounded-xl border border-border px-3 py-2 text-sm focus:border-primary-accent focus:outline-none focus:ring-2 focus:ring-primary-accent/20"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-primary-text mb-1">
              {t("auth.password")}
            </label>
            <input
              type="password"
              required
              minLength={mode === "register" ? 8 : 1}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full rounded-xl border border-border px-3 py-2 text-sm focus:border-primary-accent focus:outline-none focus:ring-2 focus:ring-primary-accent/20"
            />
          </div>

          {mode === "register" && (
            <div>
              <label className="block text-xs font-medium text-primary-text mb-1">
                {t("auth.batchCode")}
              </label>
              <input
                type="text"
                value={batchCode}
                onChange={(e) => setBatchCode(e.target.value)}
                className="w-full rounded-xl border border-border px-3 py-2 text-sm focus:border-primary-accent focus:outline-none focus:ring-2 focus:ring-primary-accent/20"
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
            className="w-full rounded-xl bg-primary-accent py-2.5 text-sm font-semibold text-white hover:bg-primary-accent/90 disabled:opacity-50 transition"
          >
            {loading ? "..." : mode === "login" ? t("auth.signInBtn") : t("auth.registerBtn")}
          </button>
        </form>

        <div className="mt-5 border-t border-border pt-4">
          <button
            type="button"
            onClick={fillDemoStudent}
            className="w-full flex items-center justify-center gap-2 rounded-xl border border-primary-accent/30 bg-primary-accent/5 py-2 text-xs font-medium text-primary-accent hover:bg-primary-accent/10 transition"
          >
            <Sparkles className="h-3.5 w-3.5" />
            {t("auth.demoBtn")}
          </button>
        </div>
      </div>
    </div>
  );
}