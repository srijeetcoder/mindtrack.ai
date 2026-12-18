import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  BookOpen,
  Brain,
  BrainCircuit,
  History,
  Languages,
  LogOut,
} from "lucide-react";
import {
  api,
  getStoredToken,
  setStoredToken,
  type AuthUser,
  type DashboardResponse,
} from "./lib/api";
import { AuthView } from "./components/AuthView";
import { QuizPanel } from "./components/QuizPanel";
import { HistoryPanel } from "./components/HistoryPanel";
import { MemoryPanel } from "./components/MemoryPanel";

type StudentTab = "quiz" | "history" | "memory";

export default function App() {
  const { t, i18n } = useTranslation();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [bootstrapping, setBootstrapping] = useState(true);
  const [activeTab, setActiveTab] = useState<StudentTab>("quiz");
  const [dashboard, setDashboard] = useState<DashboardResponse | null>(null);
  const [loadingDashboard, setLoadingDashboard] = useState(false);

  const loadDashboard = useCallback(async () => {
    setLoadingDashboard(true);
    try {
      const data = await api.getDashboard();
      setDashboard(data);
    } catch {
      // Handled gracefully if session expired
    } finally {
      setLoadingDashboard(false);
    }
  }, []);

  useEffect(() => {
    const token = getStoredToken();
    if (!token) {
      setBootstrapping(false);
      return;
    }

    api
      .me()
      .then((res) => {
        setUser(res.user);
        if (res.user.preferredLang === "bn" || res.user.preferredLang === "en") {
          void i18n.changeLanguage(res.user.preferredLang);
        }
      })
      .catch(() => {
        setStoredToken(null);
      })
      .finally(() => {
        setBootstrapping(false);
      });
  }, [i18n]);

  useEffect(() => {
    if (user?.role === "STUDENT") {
      void loadDashboard();
    }
  }, [user, loadDashboard]);

  function toggleLanguage() {
    const next = i18n.language === "bn" ? "en" : "bn";
    void i18n.changeLanguage(next);
  }

  function handleLogout() {
    setStoredToken(null);
    setUser(null);
    setDashboard(null);
    setActiveTab("quiz");
  }

  return (
    <div className="min-h-screen bg-background text-primary">
      {/* Top Header */}
      <header className="sticky top-0 z-30 border-b border-border bg-surface/95">
        <div className="mx-auto flex h-16 max-w-5xl items-center justify-between px-4 sm:px-6">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary-accent text-white">
              <BrainCircuit className="h-5 w-5" />
            </div>
            <div>
              <span className="font-bold text-primary-text">{t("appTitle")}</span>
              <span className="hidden sm:inline text-xs text-secondary-text ml-2">
                {t("appSubtitle")}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-3">
            <button
              type="button"
              onClick={toggleLanguage}
              className="inline-flex items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-xs font-semibold text-secondary-text hover:bg-secondary hover:text-primary-text transition"
            >
              <Languages className="h-3.5 w-3.5" />
              {t("langToggle")}
            </button>

            {user && (
              <>
                <span className="hidden md:inline text-xs font-medium text-secondary-text">
                  {user.name}
                </span>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-xs font-medium text-secondary-text hover:bg-secondary transition"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">{t("logout")}</span>
                </button>
              </>
            )}
          </div>
        </div>
      </header>

      {bootstrapping ? (
        <div className="flex h-64 items-center justify-center text-sm text-secondary-text">
          Loading...
        </div>
      ) : !user ? (
        <AuthView onAuthenticated={(u) => setUser(u)} />
      ) : user.role === "TEACHER" ? (
        <main className="mx-auto max-w-3xl px-4 py-12">
          <div className="rounded-2xl border border-border bg-surface p-8 text-center space-y-2">
            <h2 className="text-lg font-semibold text-primary-text">
              {user.name} (TEACHER)
            </h2>
            <p className="text-sm text-secondary-text">{t("auth.teacherNote")}</p>
          </div>
        </main>
      ) : (
        <main className="mx-auto max-w-5xl px-4 sm:px-6 py-6 space-y-6">
          {/* Student Navigation Tabs */}
          <nav className="flex flex-wrap gap-2 border-b border-border pb-3">
            <button
              type="button"
              onClick={() => setActiveTab("quiz")}
              className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-medium transition ${
                activeTab === "quiz"
                  ? "bg-primary-accent text-white"
                  : "bg-surface text-secondary-text border border-border hover:bg-secondary"
              }`}
            >
              <BookOpen className="h-4 w-4" />
              {t("tabs.quiz")}
            </button>

            <button
              type="button"
              onClick={() => {
                setActiveTab("history");
                void loadDashboard();
              }}
              className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-medium transition ${
                activeTab === "history"
                  ? "bg-primary-accent text-white"
                  : "bg-surface text-secondary-text border border-border hover:bg-secondary"
              }`}
            >
              <History className="h-4 w-4" />
              {t("tabs.history")}
            </button>

            <button
              type="button"
              onClick={() => setActiveTab("memory")}
              className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-medium transition ${
                activeTab === "memory"
                  ? "bg-primary-accent text-white"
                  : "bg-surface text-secondary-text border border-border hover:bg-secondary"
              }`}
            >
              <Brain className="h-4 w-4" />
              {t("tabs.memory")}
            </button>
          </nav>

          {activeTab === "quiz" && (
            <QuizPanel onAttemptCompleted={() => void loadDashboard()} />
          )}
          {activeTab === "history" && (
            <HistoryPanel dashboard={dashboard} loading={loadingDashboard} />
          )}
          {activeTab === "memory" && <MemoryPanel onForgotten={handleLogout} />}
        </main>
      )}
    </div>
  );
}