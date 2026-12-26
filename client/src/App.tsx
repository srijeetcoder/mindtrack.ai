import { Suspense, lazy, useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { MathText } from "./components/MathText";
import {
  BarChart3, BookOpen, Brain, ChevronDown, ChevronRight, CircleUserRound, Compass, FolderPlus,
  ArrowLeft, GraduationCap, History, Languages, LayoutDashboard, LogOut, Plus, RotateCcw, Search,
  Settings, Sparkles, Target, Trash2, Users, X, MessageCircle,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { BootLoader } from "./components/BootLoader";
import Logo from "./components/Logo";
import { LandingPage } from "./components/LandingPage";
import { ConfirmDialog } from "./components/ConfirmDialog";
import type { RecommendedSubject } from "./components/RecommendedSubjects";
import { useToast } from "./components/Toast";
import { TopicQuickAdd } from "./components/TopicQuickAdd";
import { SmoothExpand } from "./components/SmoothExpand";
import { MemoryJourney } from "./components/MemoryJourney";
import { setLanguage } from "./i18n";
import { reloadOnceForChunkError } from "./lib/resilience";
import { useModalFocus } from "./lib/useModalFocus";

// Heavy views load on demand so the landing page ships a small bundle.
// A deploy replaces hashed chunks; a long-inactive tab navigating later can
// request a chunk that no longer exists — reload once to fetch fresh assets
// instead of dying into a blank page.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function lazyWithReload<T extends React.ComponentType<any>>(load: () => Promise<{ default: T }>) {
  return lazy(() =>
    load().catch((error) => {
      reloadOnceForChunkError(error);
      throw error;
    }),
  );
}
const SmoothFX = lazyWithReload(() => import("./components/SmoothFX").then((m) => ({ default: m.SmoothFX })));
const SectionNav = lazyWithReload(() => import("./components/SectionNav").then((m) => ({ default: m.SectionNav })));
const BackToTop = lazyWithReload(() => import("./components/SectionNav").then((m) => ({ default: m.BackToTop })));
const AuthView = lazyWithReload(() => import("./components/AuthView").then((m) => ({ default: m.AuthView })));
const HistoryPanel = lazyWithReload(() => import("./components/HistoryPanel").then((m) => ({ default: m.HistoryPanel })));
const MemoryPanel = lazyWithReload(() => import("./components/MemoryPanel").then((m) => ({ default: m.MemoryPanel })));
const MockExamsView = lazyWithReload(() => import("./components/MockExamsView").then((m) => ({ default: m.MockExamsView })));
const QuizPanel = lazyWithReload(() => import("./components/QuizPanel").then((m) => ({ default: m.QuizPanel })));
const RecommendedSubjects = lazyWithReload(() => import("./components/RecommendedSubjects").then((m) => ({ default: m.RecommendedSubjects })));
const SubjectSetupModal = lazyWithReload(() => import("./components/SubjectSetupModal").then((m) => ({ default: m.SubjectSetupModal })));
const StudyPlanView = lazyWithReload(() => import("./components/StudyPlanView").then((m) => ({ default: m.StudyPlanView })));
const BatchNetworkTeacher = lazyWithReload(() => import("./components/BatchNetwork").then((m) => ({ default: m.TeacherDashboard })));
const StudentBatchSection = lazyWithReload(() => import("./components/BatchNetwork").then((m) => ({ default: m.StudentBatchSection })));
const NotesFlashcards = lazyWithReload(() => import("./components/NotesFlashcards").then((m) => ({ default: m.NotesFlashcards })));
const BoardAI = lazyWithReload(() => import("./components/BoardAI").then((m) => ({ default: m.BoardAI })));
const PeerChat = lazyWithReload(() => import("./components/PeerChat").then((m) => ({ default: m.PeerChat })));
const TopicSuggestionPanel = lazyWithReload(() => import("./components/TopicSuggestionPanel").then((m) => ({ default: m.TopicSuggestionPanel })));

function ViewFallback() {
  return <div aria-busy="true" className="min-h-[40vh] animate-pulse rounded-[22px] border border-[#e3dfd2] bg-white/60" />;
}
import { api, ApiError, getStoredToken, setStoredToken, type AuthUser, type DashboardResponse, type MistakeReplayResponse, type RevisionQueueResponse, type Subject, type UserProfile } from "./lib/api";
import { ProfileAvatar, ProfileBanner, ProfileModal } from "./components/Profile";
import { asLanguage, formatDate, prefersReducedMotion, scrollToSection } from "./lib/format";

type Screen = "home" | "subjects" | "tutor" | "notes" | "plan" | "mock" | "progress" | "memory" | "batch" | "board" | "chat" | "settings";

const navItems: Array<{ id: Screen; label: string; icon: typeof Compass }> = [
  { id: "home", label: "nav.home", icon: LayoutDashboard },
  { id: "subjects", label: "nav.subjects", icon: BookOpen },
  { id: "tutor", label: "nav.tutor", icon: Brain },
  { id: "notes", label: "nav.notes", icon: BookOpen },
  { id: "plan", label: "nav.plan", icon: Target },
  { id: "mock", label: "nav.mock", icon: Target },
  { id: "progress", label: "nav.progress", icon: BarChart3 },
  { id: "memory", label: "nav.memory", icon: History },
  { id: "batch", label: "nav.batch", icon: Users },
  { id: "board", label: "nav.board", icon: GraduationCap },
  { id: "chat", label: "nav.chat", icon: MessageCircle },
  { id: "settings", label: "nav.settings", icon: Settings },
];

function Surface({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return <section className={`rounded-[22px] border border-[#e3dfd2] bg-white ${className}`}>{children}</section>;
}

export default function App() {
  const { t, i18n } = useTranslation();
  const toast = useToast();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [screen, setScreen] = useState<Screen>("home");
  // AI Tutor stays mounted (hidden) after first visit so an ongoing
  // question, typed reasoning and feedback survive tab switches.
  const [tutorVisited, setTutorVisited] = useState(false);
  const tutorScrollRef = useRef(0);
  const [preferredTopic, setPreferredTopic] = useState<{ topicId: string; nonce: number } | null>(null);
  useEffect(() => { if (screen === "tutor") setTutorVisited(true); }, [screen]);
  // Block copy/cut/context-menu site-wide and paste outside auth
  // (answers/reasoning/teach-back must be typed, not pasted).
  useEffect(() => {
    const allowed = (e: Event) => (e.target as HTMLElement | null)?.closest?.("[data-allow-paste]");
    const block = (e: Event) => { if (!allowed(e)) e.preventDefault(); };
    const blockPaste = (e: Event) => { if (!allowed(e)) e.preventDefault(); };
    document.addEventListener("copy", block);
    document.addEventListener("cut", block);
    document.addEventListener("contextmenu", block);
    document.addEventListener("paste", blockPaste, true);
    document.addEventListener("drop", blockPaste, true);
    return () => {
      document.removeEventListener("copy", block);
      document.removeEventListener("cut", block);
      document.removeEventListener("contextmenu", block);
      document.removeEventListener("paste", blockPaste, true);
      document.removeEventListener("drop", blockPaste, true);
    };
  }, []);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [selectedSubject, setSelectedSubject] = useState<Subject | null>(null);
  const [dashboard, setDashboard] = useState<DashboardResponse | null>(null);
  const [loading, setLoading] = useState(true);
  // Boot loader phases: "loading" (session resolving) -> "leaving" (content
  // mounted underneath, loader fading) -> "done" (unmounted).
  const [bootPhase, setBootPhase] = useState<"loading" | "leaving" | "done">("loading");
  const bootStartRef = useRef(Date.now());
  const [dashboardLoading, setDashboardLoading] = useState(false);
  const [mobileNav, setMobileNav] = useState(false);
  const [authMode, setAuthMode] = useState<"landing" | "login" | "register">("landing");
  const [showLanding, setShowLanding] = useState(false);
  // Branded veil bridging auth -> dashboard (fades out over the shell).
  const [veil, setVeil] = useState<"hidden" | "covering" | "leaving">("hidden");
  const [showSetup, setShowSetup] = useState(false);
  // CP25 profile: own profile drives the incomplete banner; a fresh
  // registration opens the complete-profile prompt once it loads.
  const [ownProfile, setOwnProfile] = useState<UserProfile | null>(null);
  const [profileOpen, setProfileOpen] = useState<{ prompt: boolean } | null>(null);
  // CP30: teacher Notes mount (chunk + API) only when opened, not on login.
  const [teacherNotesOpen, setTeacherNotesOpen] = useState(false);
  const justRegisteredRef = useRef(false);
  const [setupPreset, setSetupPreset] = useState<RecommendedSubject | undefined>();
  const [setupReturnScreen, setSetupReturnScreen] = useState<Screen>("subjects");
  const subjectRequestRef = useRef(0);
  const userRef = useRef<AuthUser | null>(null);
  const sessionCheckRef = useRef(false);
  const lastSessionCheckRef = useRef(0);
  useEffect(() => { userRef.current = user; }, [user]);

  const refresh = useCallback(async () => {
    if (userRef.current?.role === "TEACHER") return;
    const tokenAtStart = getStoredToken();
    const language = asLanguage(i18n.language);
    setDashboardLoading(true);
    try {
      // Partial success keeps the dashboard usable on a fresh account;
      // only toast when everything failed.
      const [subjectsResult, dashboardResult] = await Promise.allSettled([
        api.listSubjects(), api.getDashboard(language),
      ]);
      if (getStoredToken() !== tokenAtStart) return; // account switched mid-refresh
      if (subjectsResult.status === "fulfilled") {
        const nextSubjects = subjectsResult.value;
        setSubjects(nextSubjects);
        setSelectedSubject((current) => {
          if (!current) return current;
          const fresh = nextSubjects.find((subject) => subject.id === current.id);
          return fresh ? { ...current, ...fresh, topics: current.topics } : current;
        });
      }
      if (dashboardResult.status === "fulfilled") setDashboard(dashboardResult.value);
      if (subjectsResult.status === "rejected" && dashboardResult.status === "rejected") {
        toast.notify(t("common.refreshError"), "error");
      }
    } finally {
      setDashboardLoading(false);
    }
  }, [i18n.language, t, toast]);

  const resolveSession = useCallback(async () => {
    if (sessionCheckRef.current) return;
    if (Date.now() - lastSessionCheckRef.current < 15_000) return;
    lastSessionCheckRef.current = Date.now();
    sessionCheckRef.current = true;
    try {
      const { user: nextUser } = await api.me();
      setUser(nextUser);
      // Account preference wins: shared storage may hold another tab's /
      // account's language and must not overwrite this user's preference.
      const preferredLanguage = asLanguage(nextUser.preferredLang);
      if (asLanguage(i18n.language) !== preferredLanguage) {
        await setLanguage(preferredLanguage).catch(() => undefined);
      }
      // Dashboard data loads in the background — never block first paint on it.
      if (nextUser.role !== "TEACHER") void refresh();
    } catch (error) {
      // Only an explicit auth rejection ends the session. A cold/slow API
      // (network error, timeout, 5xx) keeps the token so a later retry —
      // e.g. when the tab becomes visible again — can still sign the
      // student back in instead of dumping them on a blank/auth page.
      if (error instanceof ApiError && (error.status === 401 || error.status === 403)) {
        setStoredToken(null);
      }
    } finally {
      sessionCheckRef.current = false;
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!getStoredToken()) {
      setLoading(false);
      return;
    }
    void resolveSession();
    // Hard cap: even if the API is cold-starting (30-60s on free tier),
    // show the landing page within a few seconds. resolveSession keeps
    // running and swaps in the dashboard when it lands.
    const hardCap = window.setTimeout(() => setLoading(false), 5_000);
    return () => window.clearTimeout(hardCap);
  }, [resolveSession]);

  // Returning to an inactive tab: unstick paused animations, reveal any
  // in-viewport sections the observer missed while hidden, and quietly
  // revalidate the session if we never got one — without blanking the UI.
  useEffect(() => {
    const onReturn = () => {
      if (document.hidden) return;
      document.documentElement.classList.remove("tab-hidden");
      document.querySelectorAll(".landing-reveal:not(.is-visible)").forEach((el) => {
        const rect = el.getBoundingClientRect();
        if (rect.top < window.innerHeight && rect.bottom > 0) el.classList.add("is-visible");
      });
      if (getStoredToken() && !userRef.current) void resolveSession();
    };
    document.addEventListener("visibilitychange", onReturn);
    window.addEventListener("focus", onReturn);
    window.addEventListener("pageshow", onReturn);
    return () => {
      document.removeEventListener("visibilitychange", onReturn);
      window.removeEventListener("focus", onReturn);
      window.removeEventListener("pageshow", onReturn);
    };
  }, [resolveSession]);

  // Fade the boot loader out once the session resolves. A short minimum
  // (~320ms from first paint) avoids a flash on fast loads; content mounts
  // underneath as the fade begins, so nothing is artificially delayed.
  useEffect(() => {
    if (loading) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const wait = reduced ? 0 : Math.max(0, 320 - (Date.now() - bootStartRef.current));
    const leaveTimer = window.setTimeout(() => setBootPhase("leaving"), wait);
    const doneTimer = window.setTimeout(() => setBootPhase("done"), wait + (reduced ? 60 : 480));
    // If the tab was hidden, timers may have been throttled for minutes;
    // never let the loader overlay linger over real content.
    const onVisible = () => { if (!document.hidden) setBootPhase("done"); };
    document.addEventListener("visibilitychange", onVisible);
    return () => { window.clearTimeout(leaveTimer); window.clearTimeout(doneTimer); document.removeEventListener("visibilitychange", onVisible); };
  }, [loading]);

  useEffect(() => {
    if (!user || showLanding) {
      document.title = "MindTrack AI — Adaptive Tutoring";
    } else if (user.role === "TEACHER") {
      document.title = `${t("teacher.workspace")} · MindTrack AI`;
    } else {
      const item = navItems.find((entry) => entry.id === screen);
      document.title = item ? `${t(item.label)} · MindTrack AI` : "MindTrack AI";
    }
  }, [i18n.language, t, user, screen, showLanding]);

  useEffect(() => {
    if (!mobileNav) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMobileNav(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [mobileNav]);

  // Load own profile whenever the signed-in account changes (fail-soft:
  // no banner/prompt if the profile endpoint is unreachable).
  useEffect(() => {
    if (!user) { setOwnProfile(null); return; }
    let alive = true;
    api.myProfile()
      .then(({ profile }) => {
        if (!alive) return;
        setOwnProfile(profile);
        if (justRegisteredRef.current) {
          justRegisteredRef.current = false;
          if (!profile.isComplete) setProfileOpen({ prompt: true });
        }
      })
      .catch(() => undefined);
    return () => { alive = false; };
  }, [user?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  async function handleAuthenticated(nextUser: AuthUser, justRegistered = false) {
    justRegisteredRef.current = justRegistered;
    // Auth card already faded under the veil; mount the dashboard beneath
    // it and let the veil dissolve while sections rise in stagger.
    if (!prefersReducedMotion()) {
      setVeil("covering");
      window.setTimeout(() => setVeil("leaving"), 70);
      window.setTimeout(() => setVeil("hidden"), 620);
    }
    setUser(nextUser);
    userRef.current = nextUser;
    const preferred = asLanguage(nextUser.preferredLang);
    if (preferred !== asLanguage(i18n.language)) {
      await setLanguage(preferred).catch(() => undefined);
    }
    if (nextUser.role !== "TEACHER") await refresh();
  }

  function logout() {
    subjectRequestRef.current += 1;
    setPreferredTopic(null);
    setSetupPreset(undefined);
    setStoredToken(null);
    setUser(null);
    setDashboard(null);
    setSubjects([]);
    setSelectedSubject(null);
    setMobileNav(false);
    setShowSetup(false);
    setOwnProfile(null);
    setProfileOpen(null);
    setTeacherNotesOpen(false);
    justRegisteredRef.current = false;
    setShowLanding(false);
    setAuthMode("landing");
    setScreen("home");
    setTutorVisited(false);
    tutorScrollRef.current = 0;
  }

  // Cross-tab logout + global 401: a revoked/expired session or a logout in
  // another tab must not leave this tab rendering a stale account.
  useEffect(() => {
    const onExpired = () => { if (userRef.current) logout(); };
    const onStorage = (e: StorageEvent) => {
      // CP21: only log out if the removed persistent token was THIS tab's
      // account; another tab (teacher vs student) logging out must not
      // kill this tab's tab-scoped session.
      if (e.key === "mindtrack_token" && !e.newValue && userRef.current &&
          e.oldValue && e.oldValue === getStoredToken()) logout();
    };
    window.addEventListener("mindtrack:session-expired", onExpired);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener("mindtrack:session-expired", onExpired);
      window.removeEventListener("storage", onStorage);
    };
    // logout is stable enough (reads refs/setters only).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function selectSubject(subject: Subject) {
    const requestId = ++subjectRequestRef.current;
    setSelectedSubject(subject);
    try {
      const detail = await api.getSubject(subject.id);
      if (requestId === subjectRequestRef.current) setSelectedSubject(detail);
    } catch {
      if (requestId === subjectRequestRef.current) setSelectedSubject(subject);
    }
  }

  function navigate(next: Screen, options?: { toTop?: boolean }) {
    setMobileNav(false);
    if (screen === "tutor" && next !== "tutor") tutorScrollRef.current = window.scrollY;
    if (next === "tutor") setTutorVisited(true);
    if (next === "tutor" && !selectedSubject && subjects[0]) void selectSubject(subjects[0]);
    setScreen(next);
    if (options?.toTop === false) return;
    const target = next === "tutor" ? tutorScrollRef.current : 0;
    window.requestAnimationFrame(() => {
      window.scrollTo({ top: target, behavior: next === "tutor" || prefersReducedMotion() ? "auto" : "smooth" });
    });
  }

  function openSubjectSetup(preset?: RecommendedSubject, returnScreen: Screen = "subjects") {
    setMobileNav(false);
    setSetupPreset(preset);
    setSetupReturnScreen(returnScreen);
    setShowSetup(true);
  }

  function handleOpenSubject(subject: Subject) {
    void selectSubject(subject);
    window.setTimeout(() => scrollToSection("subject-detail", 138), 110);
  }

  function handleOpenSubjectFromHome(subject: Subject) {
    void selectSubject(subject);
    navigate("subjects", { toTop: false });
    window.setTimeout(() => scrollToSection("subject-detail", 138), 140);
  }

  async function changeLanguage() {
    const next = i18n.language === "bn" ? "en" : "bn";
    setDashboard(null);
    setDashboardLoading(true);
    try { await setLanguage(next); } catch { setDashboardLoading(false); toast.notify(t("common.refreshError"), "error"); if (userRef.current?.role !== "TEACHER") await refresh(); return; }
    try {
      await api.updatePreferences({ preferredLang: next });
      setUser((current) => current ? { ...current, preferredLang: next } : current);
    } catch {
      // Keep the local language responsive if the preference request is unavailable.
    }
    if (userRef.current?.role !== "TEACHER") await refresh();
  }

  async function handleSubjectCreated(subject: Subject) {
    setShowSetup(false);
    setSetupPreset(undefined);
    setSelectedSubject(await api.getSubject(subject.id).catch(() => subject));
    await refresh();
    setScreen(setupReturnScreen);
    toast.notify(t("subjects.library.createdSuccess"), "success");
  }

  async function handleDeleteSubject(subject: Subject): Promise<boolean> {
    try {
      await api.deleteSubject(subject.id);
      if (selectedSubject?.id === subject.id) setSelectedSubject(null);
      await refresh();
      toast.notify(t("subjects.library.subjectDeleted"), "success");
      return true;
    } catch {
      toast.notify(t("common.errorGeneric"), "error");
      return false;
    }
  }

  async function handleDeleteTopic(subjectId: string, topicId: string): Promise<boolean> {
    try {
      await api.deleteTopic(subjectId, topicId);
      if (selectedSubject?.id === subjectId) {
        const detail = await api.getSubject(subjectId).catch(() => null);
        if (detail) setSelectedSubject(detail);
      }
      await refresh();
      toast.notify(t("subjects.library.topicRemoved"), "success");
      return true;
    } catch {
      toast.notify(t("common.errorGeneric"), "error");
      return false;
    }
  }

  async function handleSubjectChanged() {
    if (selectedSubject) {
      const detail = await api.getSubject(selectedSubject.id).catch(() => null);
      if (detail) setSelectedSubject(detail);
    }
    await refresh();
  }

  if (loading || bootPhase === "loading") {
    return <BootLoader />;
  }
  const bootOverlay = bootPhase !== "done" ? <BootLoader leaving /> : null;
  const veilOverlay = veil !== "hidden" ? <BootLoader leaving={veil === "leaving"} /> : null;

  if (!user) {
    if (authMode === "landing") {
      return <>{bootOverlay}<Suspense fallback={null}><SmoothFX /></Suspense><LandingPage onStart={() => setAuthMode("register")} onSignIn={() => setAuthMode("login")} /></>;
    }
    return <>{bootOverlay}<Suspense fallback={null}><SmoothFX /></Suspense><Suspense fallback={<BootLoader />}><AuthView initialMode={authMode} onBack={() => setAuthMode("landing")} onAuthenticated={(nextUser, justRegistered) => void handleAuthenticated(nextUser, justRegistered)} /></Suspense></>;
  }

  if (showLanding) {
    return (
      <>
        {bootOverlay}<Suspense fallback={null}><SmoothFX /></Suspense>
        <LandingPage
          isAuthenticated
          onOpenDashboard={() => setShowLanding(false)}
          onStart={() => setShowLanding(false)}
          onSignIn={() => setShowLanding(false)}
        />
      </>
    );
  }

  if (user.role === "TEACHER") {
    return (
      <div className="relative min-h-[100dvh] bg-[#F5F4EF] text-[#2a2d24]">
        {bootOverlay}<Suspense fallback={null}><SmoothFX /></Suspense>{veilOverlay}
        <div className="dashboard-atmosphere" aria-hidden="true"><span className="dashboard-orb" /><span className="dashboard-orb" /><span className="dashboard-orb" /></div>
        <header className="app-header sticky top-0 z-40 border-b border-[#e3dfd2] bg-[#F5F4EF]/92 backdrop-blur">
          <div className="mx-auto flex h-[72px] max-w-[1440px] items-center justify-between gap-3 px-4 lg:px-8">
            <button type="button" onClick={() => setShowLanding(true)} aria-label={t("landing.backToLanding")} className="flex min-h-11 min-w-0 items-center gap-2.5 rounded-2xl text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3c4f3a]">
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-[#3c4f3a] text-white"><Logo className="h-8 w-8" /></span>
              <span className="min-w-0">
                <span className="block truncate text-sm font-semibold sm:text-base">{t("common.brand")} <span className="text-[#3c4f3a]">{t("common.aiLabel")}</span></span>
                <span className="hidden truncate text-[11px] text-[#65685c] sm:block">{t("teacher.workspace")}</span>
              </span>
            </button>
            <div className="flex shrink-0 items-center gap-1 rounded-full border border-[#e3dfd2] bg-white/70 p-1 shadow-[0_6px_18px_rgba(42,45,36,.05)] backdrop-blur">
              <span className="hidden max-w-[140px] truncate pl-2 text-sm font-medium text-[#2a2d24] xl:block">{ownProfile?.displayName || user.name}</span>
              <button type="button" onClick={() => setProfileOpen({ prompt: false })} aria-label={t("profile.myProfile")} title={t("profile.myProfile")} className="grid h-11 w-11 shrink-0 place-items-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3c4f3a]">
                <ProfileAvatar name={user.name} displayName={ownProfile?.displayName} avatarColor={ownProfile?.avatarColor} />
              </button>
              <button type="button" onClick={() => void changeLanguage()} className="inline-flex min-h-9 items-center gap-1.5 rounded-full px-3 text-xs font-semibold text-[#4c5044] transition-colors hover:bg-[#F1F0EA] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3c4f3a]" aria-label={t("settings.language")}>
                <Languages className="h-4 w-4" strokeWidth={1.8} />{t("langToggle")}
              </button>
              <span className="h-5 w-px bg-[#e3dfd2]" aria-hidden="true" />
              <button type="button" onClick={logout} aria-label={t("logout")} title={t("logout")} className="inline-flex min-h-9 items-center gap-1.5 rounded-full px-3 text-xs font-semibold text-[#9b3d2e] transition-colors hover:bg-[#f7e8e3] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#9b3d2e]">
                <LogOut className="h-4 w-4" strokeWidth={1.8} /><span className="hidden sm:inline">{t("logout")}</span>
              </button>
            </div>
          </div>
        </header>
        <main className="relative z-10">
          <div className="mx-auto w-full max-w-[1440px] px-4 pt-6 sm:px-6 lg:px-8 [&>div]:mb-0">
            {ownProfile && !ownProfile.isComplete && <ProfileBanner onOpen={() => setProfileOpen({ prompt: false })} />}
          </div>
          <Suspense fallback={<ViewFallback />}>
            <BatchNetworkTeacher key={user.id} userName={user.name} />
          </Suspense>
          <div className="mx-auto w-full max-w-[1440px] px-4 pb-16 sm:px-6 lg:px-8">
            <Suspense fallback={<ViewFallback />}><BoardAI key={`teacher-board-${user.id}`} /></Suspense>
          </div>
          <div className="mx-auto w-full max-w-[1440px] px-4 pb-16 sm:px-6 lg:px-8">
            <button
              type="button"
              onClick={() => setTeacherNotesOpen((open) => !open)}
              aria-expanded={teacherNotesOpen}
              aria-controls="teacher-notes-panel"
              className="flex min-h-11 w-full items-center justify-between gap-3 rounded-[22px] border border-[#e3dfd2] bg-white/80 px-5 py-4 text-left shadow-[0_8px_28px_rgba(42,45,36,.045)] backdrop-blur-[14px] transition-colors hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3c4f3a] sm:px-6"
            >
              <span className="min-w-0">
                <span className="flex items-center gap-2 font-semibold text-[#2a2d24]">
                  <BookOpen className="h-5 w-5 shrink-0 text-[#3c4f3a]" aria-hidden="true" />{t("nav.notes")}
                </span>
                <span className="mt-1 block text-sm leading-relaxed text-[#65685c]">{t("notes.subtitle")}</span>
              </span>
              <ChevronDown className={`h-5 w-5 shrink-0 text-[#3c4f3a] transition-transform duration-300 motion-reduce:transition-none ${teacherNotesOpen ? "rotate-180" : ""}`} aria-hidden="true" />
            </button>
            {teacherNotesOpen && (
              <div id="teacher-notes-panel" className="mt-5">
                <Suspense fallback={<ViewFallback />}>
                  <NotesFlashcards key={`notes-${user.id}`} />
                </Suspense>
              </div>
            )}
          </div>
        </main>
        {profileOpen && (
          <ProfileModal
            userId={user.id} isSelf prompt={profileOpen.prompt}
            onClose={() => setProfileOpen(null)}
            onSaved={(profile) => { setOwnProfile(profile); toast.notify(t("profile.saved"), "success"); }}
          />
        )}
      </div>
    );
  }

  const activeNav = navItems.find((item) => item.id === screen) ?? navItems[0];
  const activeMisconceptions = dashboard?.stats.activeMisconceptions ?? 0;
  const totalAttempts = dashboard?.stats.totalAttempts ?? 0;
  const pageTitle = screen === "home"
    ? `${t("home.greeting")} ${user.name.split(" ")[0]}.`
    : t(activeNav.label);
  const pageDescription = screen === "home" ? t("home.subtitle") : t("home.workspace");

  return (
    <div className="relative min-h-[100dvh] bg-[#F5F4EF] text-[#2a2d24]">
      {bootOverlay}<Suspense fallback={null}><SmoothFX /></Suspense>
      {veilOverlay}
      <div className="dashboard-atmosphere" aria-hidden="true">
        <span className="dashboard-orb" />
        <span className="dashboard-orb" />
        <span className="dashboard-orb" />
      </div>

      <a href="#main-content" className="skip-link">{t("common.skipToContent")}</a>

      <header className="app-header dash-enter sticky top-0 z-40 border-b border-[#e3dfd2] bg-[#F5F4EF]/92 backdrop-blur">
        <div className={`mx-auto flex h-[72px] items-center justify-between gap-3 px-4 transition-[max-width] duration-500 lg:px-8 ${screen === "tutor" || screen === "plan" ? "max-w-[1680px]" : "max-w-[1440px]"}`}>
          <div className="flex min-w-0 items-center gap-2.5">
            <button
              type="button"
              onClick={() => setMobileNav((open) => !open)}
              aria-label={mobileNav ? t("common.closeMenu") : t("common.openMenu")}
              aria-expanded={mobileNav}
              aria-controls="app-navigation"
              className="btn-secondary grid h-11 w-11 shrink-0 place-items-center rounded-xl lg:hidden"
            >
              <span className="hamburger" data-open={mobileNav} aria-hidden="true">
                <span /><span /><span />
              </span>
            </button>
            <button
              type="button"
              onClick={() => setShowLanding(true)}
              className="flex min-h-11 min-w-0 items-center gap-2.5 rounded-2xl text-left transition-transform duration-200 hover:-translate-y-px focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3c4f3a] focus-visible:ring-offset-2"
              aria-label={t("landing.backToLanding")}
            >
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-[#3c4f3a] text-white shadow-[0_8px_18px_rgba(60,79,58,.22)]">
                <Logo className="h-8 w-8" />
              </span>
              <span className="min-w-0">
                <span className="block truncate text-sm font-semibold tracking-tight sm:text-base">
                  {t("common.brand")} <span className="text-[#3c4f3a]">{t("common.aiLabel")}</span>
                </span>
                <span className="hidden truncate text-[11px] text-[#65685c] sm:block">{t("brandTagline")}</span>
              </span>
            </button>
          </div>

          <div className="flex shrink-0 items-center gap-1 rounded-full border border-[#e3dfd2] bg-white/70 p-1 shadow-[0_6px_18px_rgba(42,45,36,.05)] backdrop-blur">
            <span className="hidden max-w-[140px] truncate pl-2 text-sm font-medium text-[#2a2d24] xl:block">{ownProfile?.displayName || user.name}</span>
            <button type="button" onClick={() => setProfileOpen({ prompt: false })} aria-label={t("profile.myProfile")} title={t("profile.myProfile")} className="grid h-9 w-9 shrink-0 place-items-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3c4f3a]">
              <ProfileAvatar name={user.name} displayName={ownProfile?.displayName} avatarColor={ownProfile?.avatarColor} />
            </button>
            <button type="button" onClick={() => void changeLanguage()} className="inline-flex min-h-9 items-center gap-1.5 rounded-full px-3 text-xs font-semibold text-[#4c5044] transition-colors hover:bg-[#F1F0EA] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3c4f3a]" aria-label={t("settings.language")}>
              <Languages className="h-4 w-4" strokeWidth={1.8} />{t("langToggle")}
            </button>
            <span className="h-5 w-px bg-[#e3dfd2]" aria-hidden="true" />
            <button type="button" onClick={logout} aria-label={t("logout")} title={t("logout")} className="inline-flex min-h-9 items-center gap-1.5 rounded-full px-3 text-xs font-semibold text-[#9b3d2e] transition-colors hover:bg-[#f7e8e3] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#9b3d2e]">
              <LogOut className="h-4 w-4" strokeWidth={1.8} /><span className="hidden sm:inline">{t("logout")}</span>
            </button>
          </div>
        </div>
      </header>

      <div className={`relative mx-auto flex items-start lg:z-10 transition-[max-width] duration-500 lg:gap-6 lg:px-6 ${screen === "tutor" || screen === "plan" ? "max-w-[1680px]" : "max-w-[1440px]"}`}>
        <button
          type="button"
          aria-label={t("common.closeMenu")}
          aria-hidden={!mobileNav}
          tabIndex={mobileNav ? 0 : -1}
          onClick={() => setMobileNav(false)}
          className={`nav-backdrop fixed inset-0 z-[70] bg-[#2a2d24]/45 lg:hidden ${mobileNav ? "nav-backdrop-open" : ""}`}
        />

        <aside
          id="app-navigation"
          aria-label={t("common.menu")}
          data-open={mobileNav}
          className={`nav-drawer dash-enter-aside fixed inset-y-0 left-0 z-[80] flex w-[280px] max-w-[86vw] flex-col border-r border-[#e3dfd2] bg-[#FFFDF6] p-5 shadow-2xl transition-[translate,visibility] duration-500 ease-[cubic-bezier(.22,1,.36,1)] lg:sticky lg:top-[96px] lg:z-20 lg:my-6 lg:h-[calc(100dvh-120px)] lg:w-[240px] lg:shrink-0 lg:translate-x-0 lg:rounded-none lg:border-transparent lg:bg-transparent lg:p-4 lg:shadow-none lg:backdrop-blur-none ${
            mobileNav ? "visible translate-x-0" : "invisible -translate-x-full lg:visible lg:translate-x-0"
          }`}
        >
          <div className="mb-4 flex items-center justify-between gap-2 lg:hidden">
            <button
              type="button"
              onClick={() => { setMobileNav(false); setShowLanding(true); }}
              aria-label={t("landing.backToLanding")}
              className="flex min-h-11 items-center gap-2.5 rounded-2xl text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3c4f3a]"
            >
              <span className="grid h-9 w-9 place-items-center rounded-xl bg-[#3c4f3a] text-white">
                <Logo className="h-7 w-7" />
              </span>
              <span>
                <span className="block text-sm font-semibold">{t("common.brand")} <span className="text-[#3c4f3a]">{t("common.aiLabel")}</span></span>
                <span className="block text-[10px] text-[#65685c]">{t("brandTagline")}</span>
              </span>
            </button>
            <button
              type="button"
              onClick={() => setMobileNav(false)}
              aria-label={t("common.closeMenu")}
              className="btn-secondary grid h-11 w-11 shrink-0 place-items-center rounded-xl"
            >
              <X className="h-5 w-5" strokeWidth={1.8} />
            </button>
          </div>

          <div className="sidebar-card rounded-[20px] border border-white/65 bg-[#FFFDF6]/[.68] p-2 shadow-[0_8px_28px_rgba(42,45,36,.045)] backdrop-blur-[14px]">
            <nav className="smooth-scroll space-y-1.5 overflow-y-auto pr-0.5" aria-label={t("common.menu")}>
              {navItems.map(({ id, label, icon: Icon }, navIndex) => {
                const active = screen === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => navigate(id)}
                    aria-current={active ? "page" : undefined}
                    style={{ "--nav-delay": `${60 + navIndex * 45}ms` } as React.CSSProperties}
                    className={`nav-drawer-item sidebar-link group flex min-h-12 w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-medium transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3c4f3a] focus-visible:ring-offset-2 focus-visible:ring-offset-[#FFFDF6] ${
                      active
                        ? "bg-[#3c4f3a] text-white shadow-[0_10px_22px_rgba(60,79,58,.2)]"
                        : "text-[#565a4c] hover:bg-[#F1F0EA] hover:text-[#2a2d24] active:bg-[#E9E7DE]"
                    }`}
                  >
                    <Icon className={`h-5 w-5 shrink-0 ${active ? "text-white" : "text-[#6a6e60] group-hover:text-[#3c4f3a]"}`} strokeWidth={1.8} />
                    <span className="min-w-0 flex-1 break-words leading-snug">{t(label)}</span>
                    {active && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#FFF4D8]" aria-hidden="true" />}
                  </button>
                );
              })}
            </nav>
          </div>

          <div className="mt-5 shrink-0 rounded-2xl border border-[#e3dfd2] bg-white p-4 shadow-[0_8px_20px_rgba(42,45,36,.04)]">
            <div className="flex items-center gap-2 text-[#3c4f3a]">
              <span className="grid h-7 w-7 place-items-center rounded-xl bg-[#eef0e4]">
                <Sparkles className="h-3.5 w-3.5" strokeWidth={1.8} />
              </span>
              <p className="text-xs font-semibold leading-snug">{t("home.adaptiveLoop")}</p>
            </div>
            <p className="mt-2 text-[11px] leading-relaxed text-[#65685c]">{t("home.adaptiveLoopCopy")}</p>
            <div className="mt-3 inline-flex items-center gap-1 rounded-full bg-[#eef0e4] px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-[#3c4f3a]">
              <Sparkles className="h-3 w-3" strokeWidth={1.9} /> {t("home.memoryOn")}
            </div>
          </div>
        </aside>

        <main id="main-content" className="dash-enter-main relative z-10 min-w-0 flex-1 px-4 pb-16 pt-6 sm:px-6 lg:px-8 lg:pt-8">
          <Suspense fallback={<ViewFallback />}>
          <div key={screen} className="view-enter">
          {ownProfile && !ownProfile.isComplete && <ProfileBanner onOpen={() => setProfileOpen({ prompt: false })} />}
          <div className="mb-7 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
            <div className="min-w-0">
              <p className="text-xs font-bold uppercase tracking-[.18em] text-[#3c4f3a]">{t(activeNav.label)}</p>
              <h1 className="mt-2 text-2xl font-semibold tracking-tight text-[#2a2d24] sm:text-3xl lg:text-4xl">{pageTitle}</h1>
              <p className="mt-2 max-w-2xl text-sm leading-relaxed text-[#65685c]">{pageDescription}</p>
            </div>
            {(screen === "subjects" || screen === "home") && (
              <button
                type="button"
                onClick={() => openSubjectSetup(undefined, "subjects")}
                className="btn-primary min-h-11 w-full shrink-0 px-4 text-sm sm:w-auto"
              >
                <Plus className="h-4 w-4" strokeWidth={1.9} /> {t("subjects.library.addSubject")}
              </button>
            )}
          </div>

          {screen === "home" && (
            <HomeView
              subjects={subjects}
              dashboard={dashboard}
              activeMisconceptions={activeMisconceptions}
              totalAttempts={totalAttempts}
              onSubjects={() => navigate("subjects")}
               onProgress={() => navigate("progress")}
               onTutor={() => {
                if (subjects[0]) void selectSubject(subjects[0]);
                navigate("tutor");
              }}
              onReplay={(replay) => {
                const subject = subjects.find((item) => item.id === replay.subjectId) ?? subjects[0];
                if (subject) void selectSubject(subject);
                if (replay.topicId) setPreferredTopic({ topicId: replay.topicId, nonce: Date.now() });
                navigate("tutor");
              }}
              onSelect={handleOpenSubjectFromHome}
              onCreate={(preset) => openSubjectSetup(preset, "subjects")}
            />
          )}

          {screen === "subjects" && (
            <SubjectsView
              subjects={subjects}
              selected={selectedSubject}
              onSelect={(subject) => void selectSubject(subject)}
              onOpenSubject={handleOpenSubject}
              onStartLearning={(subject) => { void selectSubject(subject); navigate("tutor"); }}
              onAdd={() => openSubjectSetup(undefined, "subjects")}
              onCreate={(preset) => openSubjectSetup(preset, "subjects")}
              onDeleteSubject={handleDeleteSubject}
              onDeleteTopic={handleDeleteTopic}
              onDetailChanged={() => void handleSubjectChanged()}
            />
          )}

          {screen === "progress" && <Suspense fallback={<ViewFallback />}><HistoryPanel key={user.id} dashboard={dashboard} loading={dashboardLoading} onRefresh={() => void refresh()} /></Suspense>}
          {screen === "memory" && <Suspense fallback={<ViewFallback />}><MemoryPanel key={user.id} onForgotten={logout} /></Suspense>}
          {screen === "plan" && <Suspense fallback={<ViewFallback />}><StudyPlanView key={user.id} subjects={subjects} /></Suspense>}
          {screen === "mock" && (
            <Suspense fallback={<ViewFallback />}>
              <MockExamsView key={user.id}
                subjects={subjects}
                onStudyPlan={() => navigate("plan")}
                onPracticeTopic={(subjectName, topicTitle) => {
                  const subject =
                    subjects.find((item) => item.name === subjectName) ?? subjects[0];
                  if (subject) void selectSubject(subject);
                  const topic = subject?.topics?.find((item) => item.title === topicTitle);
                  if (topic) setPreferredTopic({ topicId: topic.id, nonce: Date.now() });
                  navigate("tutor");
                }}
              />
            </Suspense>
          )}

          {screen === "notes" && <Suspense fallback={<ViewFallback />}><NotesFlashcards key={user.id} /></Suspense>}
          {screen === "batch" && <Suspense fallback={<ViewFallback />}><StudentBatchSection key={user.id} /></Suspense>}
          {screen === "board" && <Suspense fallback={<ViewFallback />}><BoardAI key={user.id} /></Suspense>}
          {screen === "chat" && <Suspense fallback={<ViewFallback />}><PeerChat key={user.id} userId={user.id} /></Suspense>}
          {screen === "settings" && <SettingsView user={user} onLanguage={() => void changeLanguage()} onDeleted={logout} />}
          </div>
          {tutorVisited && (
            <div
              key={`tutor-${user.id}`}
              hidden={screen !== "tutor"}
              aria-hidden={screen !== "tutor"}
              className={screen === "tutor" ? "view-enter" : "hidden"}
            >
              <TutorView
                preferredTopic={preferredTopic}
                subjects={subjects}
                selected={selectedSubject}
                onSelect={(subject) => void selectSubject(subject)}
                onAddTopics={() => navigate("subjects")}
                onAddSubject={() => openSubjectSetup(undefined, "tutor")}
                onCreate={(preset) => openSubjectSetup(preset, "tutor")}
                onChanged={() => void handleSubjectChanged()}
              />
            </div>
          )}
          </Suspense>
        </main>
      </div>

      {showSetup && (
        <Suspense fallback={null}>
        <SubjectSetupModal
          open={showSetup}
          preset={setupPreset}
          existingSubjects={subjects}
          onClose={() => { setShowSetup(false); setSetupPreset(undefined); }}
          onCreated={(subject) => void handleSubjectCreated(subject)}
        />
        </Suspense>
      )}

      <Suspense fallback={null}><BackToTop /></Suspense>
      {profileOpen && (
        <ProfileModal
          userId={user.id} isSelf prompt={profileOpen.prompt}
          onClose={() => setProfileOpen(null)}
          onSaved={(profile) => { setOwnProfile(profile); toast.notify(t("profile.saved"), "success"); }}
        />
      )}
    </div>
  );
}

function HomeView({
  subjects, dashboard, activeMisconceptions, totalAttempts, onSubjects, onProgress, onTutor, onSelect, onCreate, onReplay,
}: {
  onReplay: (replay: NonNullable<MistakeReplayResponse["replay"]>) => void;
  subjects: Subject[];
  dashboard: DashboardResponse | null;
  activeMisconceptions: number;
  totalAttempts: number;
  onSubjects: () => void;
  onProgress: () => void;
  onTutor: () => void;
  onSelect: (subject: Subject) => void;
  onCreate: (preset?: RecommendedSubject) => void;
}) {
  const { t, i18n } = useTranslation();
  const lang = asLanguage(i18n.language);
  const [replay, setReplay] = useState<MistakeReplayResponse["replay"]>(null);
  const [revision, setRevision] = useState<RevisionQueueResponse | null>(null);
  useEffect(()=>{let c=false;api.getRevisionQueue().then(d=>{if(!c)setRevision(d)}).catch(()=>{if(!c)setRevision(null)});return()=>{c=true}},[dashboard?.stats.totalAttempts]);
  useEffect(() => {
    let cancelled = false;
    api.getMistakeReplay()
      .then((data) => { if (!cancelled) setReplay(data.replay); })
      .catch(() => { if (!cancelled) setReplay(null); });
    return () => { cancelled = true; };
  }, [dashboard?.stats.totalAttempts]);
  const next = subjects[0];
  const nextDate = next?.progress?.lastStudiedAt ? formatDate(next.progress.lastStudiedAt, lang) : null;
  const latest = dashboard?.attempts?.[0];

  return (
    <div className="space-y-6">
      <div className="grid gap-5 lg:grid-cols-[1.35fr_.65fr]">
        <Surface className="continue-card relative overflow-hidden border-none p-7 text-white">
          <div className="relative z-10 max-w-lg">
            <p className="text-xs font-bold uppercase tracking-[.18em] text-[#FFF4D8]">{t("home.continue")}</p>
            <h2 className="mt-4 text-3xl font-semibold tracking-tight">{latest ? latest.topic : next ? next.name : t("home.firstSubject")}</h2>
            <p className="mt-3 text-sm leading-relaxed text-white/80">{latest ? <MathText text={latest.questionText}/> : next?.learningGoal || next?.description || t("home.createPath")}</p>
            {latest ? <div className="mt-3 space-y-1 text-xs text-white/80"><p>{formatDate(latest.createdAt, lang)} · {latest.isCorrect ? t("home.correct") : t("home.needsRevision")}</p><p className="line-clamp-2"><MathText text={latest.aiFeedback || latest.studentAnswer}/></p></div> : (
              <p className="mt-3 text-sm text-white/80">{t("home.noActivity")}</p>
            )}
            {next && next.progress && next.progress.attempts > 0 && (
              <p className="mt-3 inline-flex flex-wrap items-center gap-1 rounded-full bg-white/10 px-3 py-1.5 text-xs font-medium text-white/90">
                <span>{t("subjects.library.progressMastery", { percent: next.progress.percent ?? 0 })}</span>
                {nextDate && <span>· {t("subjects.library.lastStudied")}: {nextDate}</span>}
              </p>
            )}
            <button
              type="button"
              onClick={latest ? onProgress : next ? onTutor : onSubjects}
              className="mt-7 inline-flex min-h-11 items-center gap-2 rounded-xl bg-white px-4 py-3 text-sm font-semibold text-[#3c4f3a] transition hover:bg-[#FFF4D8] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-[#3c4f3a]"
            >
              {latest ? t("home.reviewActivity") : next ? t("home.openTutor") : t("home.addFirst")}
              <ChevronRight className="h-4 w-4" strokeWidth={1.9} />
            </button>
          </div>
          <Compass className="absolute -bottom-8 -right-4 h-48 w-48 text-white/10" strokeWidth={1.2} aria-hidden="true" />
        </Surface>

        <Surface className="p-7">
          <p className="text-sm font-semibold text-[#2a2d24]">{t("home.todaySignal")}</p>
          <p className="mt-6 text-5xl font-semibold tracking-tight text-[#3c4f3a]">{activeMisconceptions}</p>
          <p className="mt-2 text-sm leading-relaxed text-[#65685c]">{t("home.activeConcepts")}</p>
          <button type="button" onClick={onTutor} className="btn-quiet mt-6 min-h-11 px-0 text-sm">
            {t("home.practice")} <ChevronRight className="h-4 w-4" strokeWidth={1.9} />
          </button>
        </Surface>
      </div>

      <div className="grid gap-5 sm:grid-cols-3">
        <Metric icon={BookOpen} label={t("home.yourSubjects")} value={subjects.length} />
        <Metric icon={Target} label={t("history.totalAttempts")} value={totalAttempts} />
        <Metric icon={Sparkles} label={t("history.mastered")} value={dashboard?.stats.masteredMisconceptions ?? 0} />
      </div>

      <Surface className="glass-card p-6 sm:p-7">
        <div className="flex items-center justify-between gap-3"><h2 className="text-lg font-semibold text-[#2a2d24]">{t("revision.title")}</h2><span className="rounded-full bg-[#eef3e8] px-3 py-1 text-xs font-bold text-[#3c4f3a]">{revision?.dueToday ?? 0}</span></div>
        {!revision || revision.items.length===0 ? <p className="mt-3 text-sm text-[#65685c]">{t("revision.empty")}</p> : (
          <ul className="mt-4 space-y-3">{revision.items.slice(0,5).map(item=>(
            <li key={item.id} className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#e7e2d4] bg-white/60 px-4 py-3">
              <div><p className="text-sm font-semibold text-[#2a2d24]">{item.topic} · {item.status}</p><p className="text-xs text-[#65685c]">{item.description} · {item.overdueDays>0?t("revision.overdue",{count:item.overdueDays}):t("revision.due")}</p></div>
              <button type="button" onClick={onTutor} className="btn-primary min-h-11 px-4 text-sm">{t("revision.practice")}</button>
            </li>))}</ul>)}
      </Surface>

      {replay && (
        <Surface className="glass-card relative overflow-hidden p-6 sm:p-7">
          <div className="flex flex-wrap items-center gap-2">
            <span className="grid h-9 w-9 place-items-center rounded-2xl bg-[#FFF4D8] text-[#7A5A1C]">
              <RotateCcw className="h-4.5 w-4.5" strokeWidth={1.8} />
            </span>
            <p className="text-xs font-bold uppercase tracking-[.18em] text-[#7A5A1C]">{t("replay.title")}</p>
            <span className="text-xs text-[#65685c]">{replay.topic} · {formatDate(replay.createdAt, lang)}</span>
            {replay.confidence === "SURE" && (
              <span className="rounded-full border border-[#EAD9AD] bg-[#FFF4D8] px-2 py-0.5 text-[10px] font-semibold text-[#7A5A1C]">
                {t("confidence.badge.SURE")}
              </span>
            )}
          </div>
          <p className="mt-4 text-base font-medium leading-relaxed text-[#2a2d24]"><MathText text={replay.questionText}/></p>
          <p className="mt-2 text-sm leading-relaxed text-[#565a4c]">
            {t("replay.youSaid", { answer: "" })}<MathText text={replay.studentAnswer}/>
          </p>
          {replay.studentReasoning && (
            <p className="mt-1 line-clamp-2 text-xs italic leading-relaxed text-[#65685c]">“<MathText text={replay.studentReasoning}/>”</p>
          )}
          <p className="mt-3 text-sm font-semibold text-[#3c4f3a]">{t("replay.stillAgree")}</p>
          <div className="mt-4 flex flex-wrap gap-2">
            <button type="button" onClick={() => onReplay(replay)} className="btn-primary min-h-11 px-4 py-2.5 text-sm">
              {t("replay.changedMind")}
            </button>
            <button type="button" onClick={() => onReplay(replay)} className="btn-secondary min-h-11 px-4 py-2.5 text-sm">
              {t("replay.stillThink")}
            </button>
          </div>
        </Surface>
      )}

      <MemoryJourney dashboard={dashboard} compact />

      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-semibold tracking-tight text-[#2a2d24]">{t("home.yourSubjects")}</h2>
          <button type="button" onClick={onSubjects} className="btn-quiet min-h-11 px-2 text-sm">
            {t("home.viewLibrary")} <ChevronRight className="h-4 w-4" strokeWidth={1.9} />
          </button>
        </div>
        {subjects.length === 0 ? (
          <EmptyView
            icon={FolderPlus}
            title={t("home.startSubject")}
            copy={t("home.startSubjectCopy")}
            action={t("subjects.library.addSubject")}
            onClick={() => onCreate()}
          />
        ) : (
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {subjects.slice(0, 6).map((subject) => {
              const progress = subject.progress;
              const hasProgress = Boolean(progress && progress.attempts > 0 && progress.percent !== null);
              const studied = progress?.lastStudiedAt ? formatDate(progress.lastStudiedAt, lang) : null;
              return (
                <article key={subject.id} className="h-full">
                  <Surface className="h-full p-5 transition duration-200 hover:-translate-y-0.5 hover:border-[#3c4f3a]/50 hover:shadow-[0_14px_34px_rgba(42,45,36,.07)]">
                    <div className="flex items-start justify-between gap-3">
                      <span className="grid h-10 w-10 place-items-center rounded-2xl bg-[#eef0e4] text-[#3c4f3a]">
                        <BookOpen className="h-5 w-5" strokeWidth={1.8} />
                      </span>
                      <button
                        type="button"
                        onClick={() => onSelect(subject)}
                        className="btn-quiet min-h-11 px-2 text-xs"
                      >
                        {t("subjects.library.openSubject")} <ChevronRight className="h-3.5 w-3.5" strokeWidth={1.9} />
                      </button>
                    </div>
                    <h3 className="mt-4 text-base font-semibold tracking-tight text-[#2a2d24]">{subject.name}</h3>
                    <p className="mt-1 line-clamp-2 min-h-[2.25rem] text-xs leading-relaxed text-[#65685c]">
                      {subject.description || subject.learningGoal || t("subjects.library.noDescription")}
                    </p>
                    <div className="mt-4 space-y-2 border-t border-[#EFEEE8] pt-3 text-[11px] text-[#65685c]">
                      <div className="flex flex-wrap items-center justify-between gap-1">
                        <span>{t("subjects.library.savedTopics", { count: subject._count?.topics ?? subject.topics?.length ?? 0 })}</span>
                        {hasProgress && progress && (
                          <span className="font-semibold text-[#3c4f3a]">
                            {t("subjects.library.progressMastery", { percent: progress.percent ?? 0 })}
                          </span>
                        )}
                      </div>
                      {hasProgress && progress?.percent !== null && (
                        <div className="h-1.5 overflow-hidden rounded-full bg-[#F5F4EF]">
                          <div className="h-full rounded-full bg-[#3c4f3a]" style={{ width: `${progress?.percent ?? 0}%` }} />
                        </div>
                      )}
                      <p>
                        {studied ? `${t("subjects.library.lastStudied")}: ${studied}` : t("subjects.library.notStudied")}
                      </p>
                    </div>
                  </Surface>
                </article>
              );
            })}
          </div>
        )}
      </section>

      <div className="pt-2">
        <RecommendedSubjects
          onCreate={onCreate}
          savedSubjects={subjects}
          onOpenSaved={onSelect}
          showCatalog={false}
        />
      </div>
    </div>
  );
}

function SubjectsView({
  subjects, selected, onSelect, onOpenSubject, onStartLearning, onAdd, onCreate, onDeleteSubject, onDeleteTopic, onDetailChanged,
}: {
  subjects: Subject[];
  selected: Subject | null;
  onSelect: (subject: Subject) => void;
  onOpenSubject: (subject: Subject) => void;
  onStartLearning: (subject: Subject) => void;
  onAdd: () => void;
  onCreate: (preset?: RecommendedSubject) => void;
  onDeleteSubject: (subject: Subject) => Promise<boolean>;
  onDeleteTopic: (subjectId: string, topicId: string) => Promise<boolean>;
  onDetailChanged: () => void;
}) {
  const { t, i18n } = useTranslation();
  const lang = asLanguage(i18n.language);
  const [query, setQuery] = useState("");
  const [pendingDeleteSubject, setPendingDeleteSubject] = useState<Subject | null>(null);
  const [pendingRemoveTopic, setPendingRemoveTopic] = useState<{ subjectId: string; topicId: string; title: string } | null>(null);
  const [deletingSubject, setDeletingSubject] = useState(false);
  const [removingTopic, setRemovingTopic] = useState(false);

  const normalizedQuery = query.trim().toLowerCase();
  const filteredSubjects = subjects.filter((subject) => {
    if (!normalizedQuery) return true;
    const haystack = [subject.name, subject.description, subject.learningGoal, subject.academicLevel]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();
    return haystack.includes(normalizedQuery);
  });

  const checkpoints = [
    { id: "subjects-saved", label: t("subjects.checkpoints.saved") },
    { id: "subjects-recommended", label: t("subjects.checkpoints.recommended") },
    { id: "subjects-catalog", label: t("subjects.checkpoints.catalog") },
  ];

  const selectedProgress = selected?.progress;
  const selectedAttempts = selectedProgress?.attempts ?? 0;

  return (
    <div className="space-y-6">
      <Suspense fallback={null}><SectionNav items={checkpoints} ariaLabel={t("subjects.checkpoints.label")} /></Suspense>

      <section id="subjects-saved" className="scroll-section space-y-5">
        <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-end">
          <div className="max-w-2xl">
            <p className="text-[11px] font-bold uppercase tracking-[.18em] text-[#3c4f3a]">{t("subjects.library.eyebrow")}</p>
            <h2 className="mt-2 text-2xl font-semibold tracking-tight text-[#2a2d24]">{t("subjects.library.heading")}</h2>
            <p className="mt-1.5 text-sm leading-relaxed text-[#65685c]">{t("subjects.library.description")}</p>
          </div>
          <div className="relative w-full lg:max-w-xs">
            <label htmlFor="saved-subjects-search" className="sr-only">{t("subjects.library.searchLabel")}</label>
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#65685c]" strokeWidth={1.8} />
            <input
              id="saved-subjects-search"
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={t("subjects.library.searchPlaceholder")}
              className="input-field min-h-11 w-full pl-10 pr-10 text-sm"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery("")}
                aria-label={t("common.clearSearch")}
                className="absolute right-2.5 top-1/2 grid h-8 w-8 -translate-y-1/2 place-items-center rounded-full text-[#65685c] transition-colors hover:bg-[#F5F4EF] hover:text-[#2a2d24] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3c4f3a]"
              >
                <X className="h-4 w-4" strokeWidth={1.8} />
              </button>
            )}
          </div>
        </div>

        {subjects.length > 0 && filteredSubjects.length > 0 && (
          <p className="text-xs font-medium text-[#65685c]">
            {t("subjects.library.searchResults", { count: filteredSubjects.length })}
          </p>
        )}

        {subjects.length === 0 ? (
          <EmptyView
            icon={FolderPlus}
            title={t("subjects.library.emptyTitle")}
            copy={t("subjects.library.emptyCopy")}
            action={t("subjects.library.addSubject")}
            onClick={onAdd}
          />
        ) : filteredSubjects.length === 0 ? (
          <div className="rounded-[22px] border border-dashed border-[#dde0cd] bg-[#FFFDF6] p-8 text-center">
            <Search className="mx-auto h-7 w-7 text-[#3c4f3a]" strokeWidth={1.6} />
            <h3 className="mt-3 text-base font-semibold text-[#2a2d24]">{t("subjects.library.noResultsTitle")}</h3>
            <p className="mt-1 text-xs text-[#65685c]">{t("subjects.library.noResultsCopy")}</p>
            <button type="button" onClick={() => setQuery("")} className="btn-secondary mt-4 min-h-11 px-4 text-xs">
              {t("subjects.library.clearSearch")}
            </button>
          </div>
        ) : (
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {filteredSubjects.map((subject) => {
              const progress = subject.progress;
              const attempts = progress?.attempts ?? 0;
              const percent = progress?.percent;
              const hasProgress = attempts > 0 && percent !== null && percent !== undefined;
              const studied = progress?.lastStudiedAt ? formatDate(progress.lastStudiedAt, lang) : null;
              const isSelected = selected?.id === subject.id;
              const topicsCount = subject._count?.topics ?? subject.topics?.length ?? 0;
              return (
                <article
                  key={subject.id}
                  className={`flex h-full flex-col rounded-[22px] border bg-white p-5 shadow-[0_8px_24px_rgba(42,45,36,.035)] transition duration-200 hover:-translate-y-0.5 hover:shadow-[0_16px_36px_rgba(42,45,36,.09)] ${
                    isSelected ? "border-[#3c4f3a]/60 ring-1 ring-[#e0e3d2]" : "border-[#e3dfd2] hover:border-[#3c4f3a]/45"
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-[#eef0e4] text-[#3c4f3a]">
                      <BookOpen className="h-5 w-5" strokeWidth={1.8} />
                    </span>
                    {subject.academicLevel && (
                      <span className="inline-flex max-w-[65%] items-center gap-1 rounded-full border border-[#e3dfd2] bg-[#FFFDF6] px-2.5 py-1 text-[10px] font-semibold leading-tight text-[#4c5044]">
                        <GraduationCap className="h-3 w-3 shrink-0" strokeWidth={1.9} />
                        <span className="break-words">{subject.academicLevel}</span>
                      </span>
                    )}
                  </div>

                  <h3 className="mt-4 text-lg font-semibold leading-snug tracking-tight text-[#2a2d24]">{subject.name}</h3>
                  <p className="mt-1.5 line-clamp-2 min-h-[2.5rem] text-sm leading-relaxed text-[#65685c]">
                    {subject.description || subject.learningGoal || t("subjects.library.noDescription")}
                  </p>

                  <div className="mt-4 flex-1 space-y-3 border-t border-[#EFEEE8] pt-3.5">
                    <p className="text-xs font-medium text-[#4c5044]">
                      {t("subjects.library.savedTopics", { count: topicsCount })}
                    </p>

                    {hasProgress && progress ? (
                      <div>
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="text-[#65685c]">{t("subjects.library.progressLabel")}</span>
                          <span className="font-semibold text-[#3c4f3a]">
                            {t("subjects.library.progressMastery", { percent: progress.percent ?? 0 })}
                          </span>
                        </div>
                        <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-[#F5F4EF]" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress.percent ?? 0} aria-label={t("subjects.library.progressLabel")}>
                          <div className="h-full rounded-full bg-[#3c4f3a] transition-[width] duration-500" style={{ width: `${progress.percent ?? 0}%` }} />
                        </div>
                        <p className="mt-1.5 text-[11px] text-[#65685c]">
                          {t("subjects.library.progressDetail", { correct: progress.correctAttempts, total: progress.attempts })}
                        </p>
                      </div>
                    ) : (
                      <p className="text-xs text-[#65685c]">{t("subjects.library.progressNotStarted")}</p>
                    )}

                    <p className="text-[11px] text-[#65685c]">
                      {studied ? `${t("subjects.library.lastStudied")}: ${studied}` : t("subjects.library.notStudied")}
                    </p>
                  </div>

                  <div className="mt-5 grid grid-cols-2 gap-2">
                    <button type="button" onClick={() => { onSelect(subject); onOpenSubject(subject); }} className="btn-secondary min-h-11 px-3 py-2 text-xs">
                      {t("subjects.library.openSubject")}
                    </button>
                    <button type="button" onClick={() => onStartLearning(subject)} className="btn-primary min-h-11 px-3 py-2 text-xs">
                      {t("subjects.library.startLearning")}
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}

        {selected && (
          <section id="subject-detail" className="scroll-section mt-6">
            <Surface className="p-5 sm:p-6">
              <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-start">
                <div className="min-w-0">
                  <p className="text-[11px] font-bold uppercase tracking-[.18em] text-[#3c4f3a]">{t("home.learningPath")}</p>
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <h2 className="text-2xl font-semibold tracking-tight text-[#2a2d24]">{selected.name}</h2>
                    {selected.academicLevel && (
                      <span className="rounded-full border border-[#e3dfd2] bg-[#FFFDF6] px-2.5 py-1 text-[10px] font-semibold text-[#4c5044]">
                        {selected.academicLevel}
                      </span>
                    )}
                  </div>
                  <p className="mt-2 max-w-2xl text-sm leading-relaxed text-[#65685c]">
                    {selected.description || selected.learningGoal || t("subjects.library.noDescription")}
                  </p>

                  <div className="mt-4 max-w-md space-y-2">
                    {selectedAttempts > 0 && selectedProgress ? (
                      <>
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="text-[#65685c]">{t("subjects.library.progressLabel")}</span>
                          <span className="font-semibold text-[#3c4f3a]">
                            {t("subjects.library.progressMastery", { percent: selectedProgress.percent ?? 0 })}
                          </span>
                        </div>
                        <div className="h-2 overflow-hidden rounded-full bg-[#F5F4EF]">
                          <div className="h-full rounded-full bg-[#3c4f3a]" style={{ width: `${selectedProgress.percent ?? 0}%` }} />
                        </div>
                        <p className="text-[11px] text-[#65685c]">
                          {t("subjects.library.progressDetail", { correct: selectedProgress.correctAttempts, total: selectedProgress.attempts })}
                        </p>
                      </>
                    ) : (
                      <p className="text-xs text-[#65685c]">{t("subjects.library.progressNotStarted")}</p>
                    )}
                    <p className="text-[11px] text-[#65685c]">
                      {selectedProgress?.lastStudiedAt
                        ? `${t("subjects.library.lastStudied")}: ${formatDate(selectedProgress.lastStudiedAt, lang)}`
                        : t("subjects.library.notStudied")}
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setPendingDeleteSubject(selected)}
                  className="btn-destructive inline-flex min-h-11 shrink-0 items-center gap-2 self-start rounded-xl px-3 py-2 text-xs font-semibold"
                >
                  <Trash2 className="h-3.5 w-3.5" strokeWidth={1.8} /> {t("subjects.library.deleteSubject")}
                </button>
              </div>

              <div className="mt-6 border-t border-[#EFEEE8] pt-5">
                <h3 className="text-sm font-semibold text-[#2a2d24]">{t("subjects.library.topicsHeading")}</h3>
                <div className="mt-3 space-y-2.5">
                  {(selected.topics || []).length === 0 ? (
                    <p className="text-sm leading-relaxed text-[#65685c]">{t("subjects.library.noTopics")}</p>
                  ) : (
                    (selected.topics || []).map((topic, index) => {
                      const effectiveStatus = topic.progress?.[0]?.status ?? topic.status ?? "NOT_STARTED";
                      const masteryLevel = topic.progress?.[0]?.masteryLevel;
                      return (
                        <div key={topic.id} className="flex flex-wrap items-center gap-3 rounded-2xl border border-[#EFEEE8] bg-[#FFFDF6] p-3.5">
                          <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-white text-xs font-semibold text-[#3c4f3a] shadow-sm">
                            {index + 1}
                          </span>
                          <div className="min-w-0 flex-1">
                            <p className="text-sm font-semibold leading-snug text-[#2a2d24]">{topic.title}</p>
                            <p className="mt-0.5 text-xs text-[#65685c]">
                              {t(`subjects.topicStatus.${effectiveStatus}`)}
                              {typeof masteryLevel === "number" ? ` · ${t("subjects.library.progressMastery", { percent: masteryLevel })}` : ""}
                            </p>
                          </div>
                          <button
                            type="button"
                            aria-label={`${t("subjects.library.removeTopic")}: ${topic.title}`}
                            onClick={() => setPendingRemoveTopic({ subjectId: selected.id, topicId: topic.id, title: topic.title })}
                            className="btn-destructive inline-flex min-h-11 items-center gap-1.5 rounded-xl px-2.5 py-2 text-[11px] font-semibold"
                          >
                            <Trash2 className="h-3.5 w-3.5" strokeWidth={1.8} />
                            <span>{t("subjects.library.removeTopic")}</span>
                          </button>
                        </div>
                      );
                    })
                  )}
                </div>

                <div className="mt-4 grid gap-3 sm:grid-cols-2">
                  <div>
                    <TopicQuickAdd subjectId={selected.id} onCreated={onDetailChanged} />
                  </div>
                  <div>
                    <TopicSuggestionPanel subjectId={selected.id} onCreated={onDetailChanged} />
                  </div>
                </div>
              </div>

              <div className="mt-6 flex flex-wrap items-center gap-3">
                <button type="button" onClick={() => onStartLearning(selected)} className="btn-primary min-h-11 px-4 text-sm">
                  {t("home.continueTutor")} <ChevronRight className="h-4 w-4" strokeWidth={1.9} />
                </button>
              </div>
            </Surface>
          </section>
        )}
      </section>

      <RecommendedSubjects
        onCreate={onCreate}
        savedSubjects={subjects}
        onOpenSaved={onOpenSubject}
        showCatalog
      />

      <ConfirmDialog
        open={pendingDeleteSubject !== null}
        title={t("subjects.library.deleteSubjectTitle")}
        description={t("subjects.library.deleteSubjectCopy")}
        confirmLabel={t("subjects.library.deleteConfirm")}
        cancelLabel={t("common.cancel")}
        loading={deletingSubject}
        onCancel={() => { if (!deletingSubject) setPendingDeleteSubject(null); }}
        onConfirm={async () => {
          if (!pendingDeleteSubject || deletingSubject) return;
          setDeletingSubject(true);
          const success = await onDeleteSubject(pendingDeleteSubject);
          setDeletingSubject(false);
          if (success) setPendingDeleteSubject(null);
        }}
      />

      <ConfirmDialog
        open={pendingRemoveTopic !== null}
        title={t("subjects.library.removeTopicTitle")}
        description={t("subjects.library.removeTopicCopy")}
        confirmLabel={t("subjects.library.removeTopic")}
        cancelLabel={t("common.cancel")}
        loading={removingTopic}
        onCancel={() => { if (!removingTopic) setPendingRemoveTopic(null); }}
        onConfirm={async () => {
          if (!pendingRemoveTopic || removingTopic) return;
          setRemovingTopic(true);
          const success = await onDeleteTopic(pendingRemoveTopic.subjectId, pendingRemoveTopic.topicId);
          setRemovingTopic(false);
          if (success) setPendingRemoveTopic(null);
        }}
      />
    </div>
  );
}

function TutorView({
  subjects, selected, onSelect, onAddTopics, onAddSubject, onCreate, onChanged, preferredTopic,
}: {
  preferredTopic?: { topicId: string; nonce: number } | null;
  subjects: Subject[];
  selected: Subject | null;
  onSelect: (subject: Subject) => void;
  onAddTopics: () => void;
  onAddSubject: () => void;
  onCreate: (preset?: RecommendedSubject) => void;
  onChanged: () => void;
}) {
  const { t } = useTranslation();
  const [showRecommendations, setShowRecommendations] = useState(false);

  return (
    <div className="space-y-5">
      {subjects.length === 0 && (
        <div className="space-y-4">
          <RecommendedSubjects
            onCreate={onCreate}
            savedSubjects={subjects}
            onOpenSaved={onSelect}
            showCatalog={false}
          />
          <button type="button" onClick={onAddSubject} className="btn-primary min-h-11 px-4 text-sm">
            <Plus className="h-4 w-4" strokeWidth={1.9} /> {t("tutor.addAnotherSubject")}
          </button>
        </div>
      )}

      {subjects.length > 0 && (
        <div className="space-y-3 rounded-[22px] border border-[#e3dfd2] bg-white p-5 shadow-[0_10px_28px_rgba(42,45,36,.04)]">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <label className="min-w-0 flex-1 text-xs font-semibold uppercase tracking-wide text-[#65685c]">
              {t("tutor.chooseSubject")}
              <select
                aria-label={t("tutor.chooseSubject")}
                value={selected?.id ?? ""}
                onChange={(event) => {
                  const found = subjects.find((subject) => subject.id === event.target.value);
                  if (found) onSelect(found);
                }}
                className="input-field mt-2 min-h-11 w-full px-3 py-2.5 text-sm"
              >
                <option value="">{t("tutor.chooseSubject")}</option>
                {subjects.map((subject) => (
                  <option key={subject.id} value={subject.id}>{subject.name}</option>
                ))}
              </select>
            </label>
            <button type="button" onClick={onAddSubject} className="btn-secondary min-h-11 px-4 text-sm">
              <Plus className="h-4 w-4" strokeWidth={1.9} /> {t("tutor.addAnotherSubject")}
            </button>
          </div>
          <button
            type="button"
            onClick={() => setShowRecommendations((current) => !current)}
            aria-expanded={showRecommendations}
            className="btn-quiet min-h-11 px-1.5 text-sm"
          >
            {showRecommendations ? t("tutor.hideRecommendations") : t("tutor.browseRecommendations")}
          </button>
          <SmoothExpand open={showRecommendations}>
            <div className="pt-2">
              <RecommendedSubjects
                onCreate={onCreate}
                savedSubjects={subjects}
                onOpenSaved={onSelect}
                showCatalog={false}
              />
            </div>
          </SmoothExpand>
        </div>
      )}

      {selected && selected.topics?.length === 0 && (
        <div className="grid gap-3 sm:grid-cols-2">
          <TopicQuickAdd subjectId={selected.id} onCreated={onChanged} />
          <TopicSuggestionPanel subjectId={selected.id} onCreated={onChanged} />
        </div>
      )}

      <QuizPanel
        key={selected?.id ?? "none"}
        subjectId={selected?.id}
        subjectName={selected?.name}
        topics={selected?.topics?.map((topic) => ({ id: topic.id, title: topic.title }))}
        onAddTopics={onAddTopics}
        preferredTopic={preferredTopic}
        onAttemptCompleted={onChanged}
      />
    </div>
  );
}

function Metric({ icon: Icon, label, value }: { icon: typeof BookOpen; label: string; value: number }) {
  return (
    <Surface className="p-5">
      <span className="grid h-9 w-9 place-items-center rounded-xl bg-[#eef0e4] text-[#3c4f3a]">
        <Icon className="h-4.5 w-4.5" strokeWidth={1.8} />
      </span>
      <p className="mt-4 text-3xl font-semibold tracking-tight text-[#2a2d24]">{value}</p>
      <p className="mt-1 text-sm text-[#65685c]">{label}</p>
    </Surface>
  );
}

function EmptyView({
  icon: Icon, title, copy, action, onClick,
}: {
  icon: typeof Target;
  title: string;
  copy: string;
  action: string;
  onClick: () => void;
}) {
  return (
    <Surface className="p-8 text-center">
      <span className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-[#eef0e4] text-[#3c4f3a]">
        <Icon className="h-6 w-6" strokeWidth={1.7} />
      </span>
      <h2 className="mt-4 text-xl font-semibold tracking-tight text-[#2a2d24]">{title}</h2>
      <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-[#65685c]">{copy}</p>
      <button type="button" onClick={onClick} className="btn-primary mt-6 min-h-11 px-4 text-sm">
        {action}
      </button>
    </Surface>
  );
}

function SettingsView({ user, onLanguage, onDeleted }: { user: AuthUser; onLanguage: () => void; onDeleted: () => void }) {
  const { t } = useTranslation();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [password, setPassword] = useState("");
  const [typed, setTyped] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const canDelete = password.length > 0 && typed === "DELETE" && !deleting;
  const deleteDialogRef = useModalFocus<HTMLDivElement>(confirmOpen, () => setConfirmOpen(false), { escapeEnabled: !deleting, lockScroll: true });

  async function handleDeleteAccount() {
    if (!canDelete) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      await api.deleteAccount(password);
      onDeleted();
    } catch (err) {
      const message = err instanceof Error ? err.message : "";
      setDeleteError(message.toLowerCase().includes("password") ? t("settings.deleteWrongPassword") : t("settings.deleteFailed"));
      setDeleting(false);
    }
  }
  return (
    <div className="max-w-2xl space-y-5">
      <Surface className="p-6">
        <div className="flex items-center gap-4">
          <div className="grid h-12 w-12 place-items-center rounded-full bg-[#3c4f3a] text-white">
            <CircleUserRound strokeWidth={1.8} />
          </div>
          <div className="min-w-0">
            <h2 className="truncate font-semibold text-[#2a2d24]">{user.name}</h2>
            <p className="truncate text-sm text-[#65685c]">{user.email}</p>
          </div>
        </div>
      </Surface>
      <Surface className="divide-y divide-[#EFEEE8]">
        <button
          type="button"
          onClick={onLanguage}
          className="flex min-h-16 w-full items-center justify-between gap-4 p-5 text-left transition-colors hover:bg-[#FFFDF6] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#3c4f3a]"
        >
          <span>
            <span className="block text-sm font-semibold text-[#2a2d24]">{t("settings.language")}</span>
            <span className="mt-1 block text-xs text-[#65685c]">{t("settings.languageCopy")}</span>
          </span>
          <span className="inline-flex items-center gap-2 rounded-full border border-[#e3dfd2] bg-[#FFFDF6] px-3 py-1.5 text-xs font-semibold text-[#3c4f3a]">
            <Languages className="h-4 w-4" strokeWidth={1.8} />
            {t("langToggle")}
          </span>
        </button>
        <div className="p-5">
          <p className="text-sm font-semibold text-[#2a2d24]">{t("settings.preferences")}</p>
          <p className="mt-1 text-xs leading-relaxed text-[#65685c]">{t("settings.preferencesCopy")}</p>
        </div>
      </Surface>
      <section className="rounded-[28px] border border-[#e5c4bd] bg-[#fdf3f0]/80 p-6" aria-labelledby="danger-zone-title">
        <p id="danger-zone-title" className="text-xs font-bold uppercase tracking-[.16em] text-[#A3392F]">{t("settings.dangerZone")}</p>
        <h3 className="mt-2 text-base font-semibold text-[#6B3A36]">{t("settings.deleteAccount")}</h3>
        <p className="mt-1 text-sm leading-relaxed text-[#6B3A36]">{t("settings.deleteAccountCopy")}</p>
        <button
          type="button"
          onClick={() => { setConfirmOpen(true); setDeleteError(null); }}
          className="mt-4 inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#A3392F] px-4 text-sm font-semibold text-white transition hover:bg-[#8c2f27] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#A3392F] focus-visible:ring-offset-2"
        >
          <Trash2 className="h-4 w-4" strokeWidth={1.9} />
          {t("settings.deleteAccount")}
        </button>
      </section>
      {confirmOpen && createPortal(
        <div ref={deleteDialogRef} tabIndex={-1} className="fixed inset-0 z-[90] flex items-center justify-center bg-[#2a2d24]/50 p-4 backdrop-blur-[2px]" role="dialog" aria-modal="true" aria-labelledby="delete-account-title">
          <div className="w-full max-w-md rounded-[28px] bg-[#FFFDF6] p-6 shadow-2xl">
            <h3 id="delete-account-title" className="text-lg font-semibold text-[#6B3A36]">{t("settings.deleteConfirmTitle")}</h3>
            <p className="mt-2 text-sm leading-relaxed text-[#65685c]">{t("settings.deleteConfirmCopy")}</p>
            <label className="mt-5 block text-sm font-semibold text-[#2a2d24]" htmlFor="delete-password">{t("settings.deletePasswordLabel")}</label>
            <input
              id="delete-password"
              data-autofocus
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="mt-2 min-h-11 w-full rounded-xl border border-[#e3dfd2] bg-white px-3 text-sm outline-none focus:border-[#A3392F] focus:ring-2 focus:ring-[#A3392F]/25"
            />
            <label className="mt-4 block text-sm font-semibold text-[#2a2d24]" htmlFor="delete-type">{t("settings.deleteTypeLabel")}</label>
            <input
              id="delete-type"
              type="text"
              autoComplete="off"
              placeholder={t("settings.deleteTypePlaceholder")}
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              className="mt-2 min-h-11 w-full rounded-xl border border-[#e3dfd2] bg-white px-3 text-sm outline-none focus:border-[#A3392F] focus:ring-2 focus:ring-[#A3392F]/25"
            />
            {deleteError && <p className="mt-3 rounded-xl bg-[#fdf3f0] px-3 py-2 text-sm text-[#A3392F]" role="alert">{deleteError}</p>}
            <div className="mt-6 flex flex-wrap justify-end gap-3">
              <button type="button" disabled={deleting} onClick={() => setConfirmOpen(false)} className="min-h-11 rounded-xl border border-[#e3dfd2] px-4 text-sm font-semibold text-[#2a2d24] disabled:opacity-50">
                {t("settings.deleteCancel")}
              </button>
              <button type="button" disabled={!canDelete} onClick={() => void handleDeleteAccount()} className="min-h-11 rounded-xl bg-[#A3392F] px-4 text-sm font-semibold text-white transition enabled:hover:bg-[#8c2f27] disabled:cursor-not-allowed disabled:opacity-40">
                {deleting ? t("settings.deleting") : t("settings.deleteConfirmBtn")}
              </button>
            </div>
          </div>
        </div>, document.body)}
    </div>
  );
}

