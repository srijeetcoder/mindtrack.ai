import { useCallback, useEffect, useRef, useState } from "react";
import {
  BarChart3, BookOpen, Brain, ChevronRight, CircleUserRound, Compass, FolderPlus,
  GraduationCap, History, Languages, LayoutDashboard, LogOut, Menu, Plus, Settings,
  Sparkles, Target, X,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { AuthView } from "./components/AuthView";
import { HistoryPanel } from "./components/HistoryPanel";
import { MemoryPanel } from "./components/MemoryPanel";
import { QuizPanel } from "./components/QuizPanel";
import { RecommendedSubjects, type RecommendedSubject } from "./components/RecommendedSubjects";
import { SubjectSetupModal } from "./components/SubjectSetupModal";
import { TopicQuickAdd } from "./components/TopicQuickAdd";
import { TopicSuggestionPanel } from "./components/TopicSuggestionPanel";
import { api, getStoredToken, setStoredToken, type AuthUser, type DashboardResponse, type Subject } from "./lib/api";

type Screen = "home" | "subjects" | "tutor" | "plan" | "progress" | "memory" | "settings";

const navItems: Array<{ id: Screen; label: string; icon: typeof Compass }> = [
  { id: "home", label: "nav.home", icon: LayoutDashboard },
  { id: "subjects", label: "nav.subjects", icon: BookOpen },
  { id: "tutor", label: "nav.tutor", icon: Brain },
  { id: "plan", label: "nav.plan", icon: Target },
  { id: "progress", label: "nav.progress", icon: BarChart3 },
  { id: "memory", label: "nav.memory", icon: History },
  { id: "settings", label: "nav.settings", icon: Settings },
];

function Surface({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return <section className={`rounded-[20px] border border-[#E6E5DE] bg-white ${className}`}>{children}</section>;
}

export default function App() {
  const { t, i18n } = useTranslation();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [screen, setScreen] = useState<Screen>("home");
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [selectedSubject, setSelectedSubject] = useState<Subject | null>(null);
  const [dashboard, setDashboard] = useState<DashboardResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [mobileNav, setMobileNav] = useState(false);
  const [showSetup, setShowSetup] = useState(false);
  const [setupPreset, setSetupPreset] = useState<RecommendedSubject | undefined>();
  const [setupReturnScreen, setSetupReturnScreen] = useState<Screen>("subjects");
  const subjectRequestRef = useRef(0);

  const refresh = useCallback(async () => {
    const language = i18n.language === "bn" ? "bn" : "en";
    const [nextSubjects, nextDashboard] = await Promise.all([api.listSubjects(), api.getDashboard(language)]);
    setSubjects(nextSubjects);
    setDashboard(nextDashboard);
  }, [i18n.language]);

  useEffect(() => {
    const token = getStoredToken();
    if (!token) { setLoading(false); return; }
    api.me().then(async ({ user: nextUser }) => {
      setUser(nextUser);
      await i18n.changeLanguage(nextUser.preferredLang === "bn" ? "bn" : "en");
      await refresh();
    }).catch(() => setStoredToken(null)).finally(() => setLoading(false));
  }, [refresh]);

  function logout() {
    setStoredToken(null); setUser(null); setDashboard(null); setSubjects([]); setSelectedSubject(null);
  }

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

  function openSubjectSetup(preset?: RecommendedSubject, returnScreen: Screen = "subjects") {
    setSetupPreset(preset);
    setSetupReturnScreen(returnScreen);
    setShowSetup(true);
  }

  async function changeLanguage() {
    const next = i18n.language === "bn" ? "en" : "bn";
    await i18n.changeLanguage(next);
    try {
      await api.updatePreferences({ preferredLang: next });
      setUser((current) => current ? { ...current, preferredLang: next } : current);
    } catch {
      // Keep the local language responsive if the preference request is unavailable.
    }
    await refresh();
  }

  async function handleSubjectCreated(subject: Subject) {
    setShowSetup(false);
    setSetupPreset(undefined);
    setSelectedSubject(await api.getSubject(subject.id).catch(() => subject));
    await refresh();
    setScreen(setupReturnScreen);
  }

  if (loading) return <div className="min-h-[100dvh] grid place-items-center bg-[#F5F4EF] text-[#747C76]">{t("common.loading")}</div>;
  if (!user) return <AuthView onAuthenticated={async (nextUser) => { setUser(nextUser); await refresh(); }} />;

  if (user.role === "TEACHER") {
    return <div className="min-h-[100dvh] bg-[#F5F4EF] p-6 text-[#252B29]"><Surface className="mx-auto max-w-4xl p-8"><p className="text-xs font-bold uppercase tracking-[.18em] text-[#315B4C]">{t("teacher.workspace")}</p><h1 className="mt-3 text-3xl font-semibold">{t("teacher.signals")}</h1><p className="mt-3 max-w-xl text-[#747C76]">{t("teacher.protected")}</p><button onClick={logout} className="mt-8 rounded-xl bg-[#315B4C] px-4 py-2 text-sm font-semibold text-white">{t("logout")}</button></Surface></div>;
  }

  const activeNav = navItems.find((item) => item.id === screen) ?? navItems[0];
  const activeMisconceptions = dashboard?.stats.activeMisconceptions ?? 0;
  const totalAttempts = dashboard?.stats.totalAttempts ?? 0;

  return (
    <div className="relative min-h-[100dvh] bg-[#F5F4EF] text-[#252B29]">
      <div className="dashboard-atmosphere" aria-hidden="true"><span className="dashboard-orb" /><span className="dashboard-orb" /><span className="dashboard-orb" /></div>
      <header className="sticky top-0 z-30 border-b border-[#E6E5DE] bg-[#F5F4EF]/95 backdrop-blur">
        <div className="mx-auto flex h-[72px] max-w-[1440px] items-center justify-between px-5 lg:px-10">
           <div className="flex items-center gap-3"><button className="lg:hidden" onClick={() => setMobileNav(!mobileNav)} aria-label={t("common.menu")}>{mobileNav ? <X /> : <Menu />}</button><div className="grid h-10 w-10 place-items-center rounded-2xl bg-[#315B4C] text-white"><GraduationCap strokeWidth={1.8} /></div><div><p className="font-semibold tracking-tight">MindTrack <span className="text-[#315B4C]">AI</span></p><p className="hidden text-[11px] text-[#747C76] sm:block">{t("brandTagline")}</p></div></div>
           <div className="flex items-center gap-3"><button onClick={() => void changeLanguage()} className="inline-flex min-h-11 items-center gap-2 rounded-full border border-[#E6E5DE] px-3 py-2 text-xs font-semibold"><Languages className="h-4 w-4" strokeWidth={1.8} />{i18n.language === "bn" ? "EN" : "বাংলা"}</button><span className="hidden text-sm font-medium sm:block">{user.name}</span><button onClick={logout} aria-label={t("logout")} className="grid h-11 w-11 place-items-center rounded-full border border-[#E6E5DE] hover:bg-white"><LogOut className="h-4 w-4" strokeWidth={1.8} /></button></div>
        </div>
      </header>
      <div className="mx-auto flex max-w-[1440px]">
        <aside className={`${mobileNav ? "block" : "hidden"} fixed inset-x-0 top-[72px] z-20 bg-[#F5F4EF] p-5 lg:static lg:block lg:w-64 lg:shrink-0 lg:px-5 lg:py-8`}>
           <nav className="space-y-1">{navItems.map(({ id, label, icon: Icon }) => <button key={id} onClick={() => { if (id === "tutor" && !selectedSubject && subjects[0]) void selectSubject(subjects[0]); setScreen(id); setMobileNav(false); }} className={`relative z-10 flex min-h-11 w-full items-center gap-3 rounded-xl px-3 py-3 text-left text-sm font-medium ${screen === id ? "bg-[#315B4C] text-white" : "text-[#747C76] hover:bg-white hover:text-[#252B29]"}`}><Icon className="h-4 w-4" strokeWidth={1.8} />{t(label)}</button>)}</nav>
           <div className="relative z-10 mt-10 rounded-2xl border border-[#E6E5DE] bg-white p-4"><p className="text-xs font-semibold">{t("home.adaptiveLoop")}</p><p className="mt-2 text-xs leading-relaxed text-[#747C76]">{t("home.adaptiveLoopCopy")}</p><div className="mt-4 flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-[#315B4C]"><Sparkles className="h-3 w-3" strokeWidth={1.8} /> {t("home.memoryOn")}</div></div>
        </aside>
         <main className="relative z-10 min-w-0 flex-1 px-5 py-8 lg:px-10">
           <div className="relative z-10 mb-8 flex items-end justify-between gap-4"><div><p className="text-xs font-bold uppercase tracking-[.18em] text-[#315B4C]">{t(activeNav.label)}</p><h1 className="mt-2 text-3xl font-semibold tracking-tight lg:text-4xl">{screen === "home" ? `${t("home.greeting")} ${user.name.split(" ")[0]}.` : t(activeNav.label)}</h1><p className="mt-2 max-w-2xl text-sm text-[#747C76]">{screen === "home" ? t("home.subtitle") : t("home.workspace")}</p></div>{(screen === "subjects" || screen === "home") && <button onClick={() => openSubjectSetup()} className="hidden min-h-11 items-center gap-2 rounded-xl bg-[#315B4C] px-4 py-2.5 text-sm font-semibold text-white sm:inline-flex"><Plus className="h-4 w-4" strokeWidth={1.8} /> {t("subjects.setup.title")}</button>}</div>
          {screen === "home" && <HomeView subjects={subjects} dashboard={dashboard} activeMisconceptions={activeMisconceptions} totalAttempts={totalAttempts} onSubjects={() => setScreen("subjects")} onTutor={() => { if (subjects[0]) void selectSubject(subjects[0]); setScreen("tutor"); }} onSelect={(subject) => { void selectSubject(subject); setScreen("subjects"); }} onCreate={openSubjectSetup} />}
          {screen === "subjects" && <SubjectsView subjects={subjects} selected={selectedSubject} onSelect={(subject) => void selectSubject(subject)} onTutor={() => setScreen("tutor")} onAdd={() => openSubjectSetup()} onCreate={openSubjectSetup} />}
          {screen === "tutor" && <TutorView subjects={subjects} selected={selectedSubject} onSelect={(subject) => void selectSubject(subject)} onAddTopics={() => setScreen("subjects")} onAddSubject={() => openSubjectSetup(undefined, "tutor")} onCreate={(preset) => openSubjectSetup(preset, "tutor")} onRefresh={() => void refresh()} onAttempt={() => void refresh()} />}
          {screen === "progress" && <HistoryPanel dashboard={dashboard} loading={!dashboard} onRefresh={() => void refresh()} />}
          {screen === "memory" && <MemoryPanel onForgotten={logout} />}
          {screen === "plan" && <EmptyView icon={Target} title={t("plan.title")} copy={t("plan.copy")} action={t("plan.action")} onClick={() => setScreen("subjects")} />}
          {screen === "settings" && <SettingsView user={user} onLanguage={() => void changeLanguage()} />}
        </main>
      </div>
      {showSetup && <SubjectSetupModal open={showSetup} preset={setupPreset} onClose={() => setShowSetup(false)} onCreated={(subject) => void handleSubjectCreated(subject)} />}
    </div>
  );
}

function HomeView({ subjects, dashboard, activeMisconceptions, totalAttempts, onSubjects, onTutor, onSelect, onCreate }: { subjects: Subject[]; dashboard: DashboardResponse | null; activeMisconceptions: number; totalAttempts: number; onSubjects: () => void; onTutor: () => void; onSelect: (s: Subject) => void; onCreate: (preset?: RecommendedSubject) => void }) {
  const { t, i18n } = useTranslation();
  const next = subjects[0];
  return <div className="space-y-6"><RecommendedSubjects onCreate={onCreate} /><div className="grid gap-5 lg:grid-cols-[1.35fr_.65fr]"><Surface className="relative overflow-hidden bg-[#315B4C] p-7 text-white"><div className="relative z-10 max-w-lg"><p className="text-xs font-bold uppercase tracking-[.18em] text-[#D4A45F]">{t("home.continue")}</p><h2 className="mt-4 text-3xl font-semibold tracking-tight">{next ? next.name : t("home.firstSubject")}</h2><p className="mt-3 text-sm leading-relaxed text-white/75">{next?.learningGoal || t("home.createPath")}</p><button onClick={next ? onTutor : onSubjects} className="mt-7 inline-flex items-center gap-2 rounded-xl bg-white px-4 py-3 text-sm font-semibold text-[#315B4C]">{next ? t("home.openTutor") : t("home.addFirst")}<ChevronRight className="h-4 w-4" /></button></div><Compass className="absolute -bottom-8 -right-4 h-48 w-48 text-white/10" /></Surface><Surface className="p-7"><p className="text-sm font-semibold">{t("home.todaySignal")}</p><p className="mt-6 text-5xl font-semibold tracking-tight text-[#315B4C]">{activeMisconceptions}</p><p className="mt-2 text-sm text-[#747C76]">{t("home.activeConcepts")}</p><button onClick={onTutor} className="mt-6 text-sm font-semibold text-[#315B4C]">{t("home.practice")} <ChevronRight className="inline h-4 w-4" /></button></Surface></div><div className="grid gap-5 sm:grid-cols-3"><Metric icon={BookOpen} label={t("subjects.recommended.title")} value={subjects.length} /><Metric icon={Target} label={t("history.totalAttempts")} value={totalAttempts} /><Metric icon={Sparkles} label={t("history.mastered")} value={dashboard?.stats.masteredMisconceptions ?? 0} /></div><div><div className="mb-3 flex items-center justify-between"><h2 className="text-lg font-semibold">{t("home.yourSubjects")}</h2><button onClick={onSubjects} className="text-sm font-semibold text-[#315B4C]">{t("home.viewLibrary")}</button></div>{subjects.length === 0 ? <EmptyView icon={FolderPlus} title={t("home.startSubject")} copy={t("home.startSubjectCopy")} action={t("subjects.setup.title")} onClick={onSubjects} /> : <div className="grid gap-4 md:grid-cols-2">{subjects.slice(0, 4).map((subject) => <button key={subject.id} onClick={() => onSelect(subject)} className="text-left"><Surface className="p-5 transition hover:-translate-y-0.5 hover:border-[#315B4C]"><div className="flex items-center justify-between"><span className="grid h-10 w-10 place-items-center rounded-xl bg-[#F5F4EF] text-[#315B4C]"><BookOpen className="h-5 w-5" /></span><ChevronRight className="h-4 w-4 text-[#747C76]" /></div><h3 className="mt-5 font-semibold">{subject.name}</h3><p className="mt-1 text-sm text-[#747C76]">{subject._count?.topics ?? 0} {t("home.topics")} · {t("home.updated")} {new Date(subject.updatedAt).toLocaleDateString(i18n.language === "bn" ? "bn-BD" : "en-US")}</p></Surface></button>)}</div>}</div></div>;
}

function Metric({ icon: Icon, label, value }: { icon: typeof BookOpen; label: string; value: number }) { return <Surface className="p-5"><Icon className="h-5 w-5 text-[#315B4C]" /><p className="mt-4 text-3xl font-semibold">{value}</p><p className="mt-1 text-sm text-[#747C76]">{label}</p></Surface>; }
function EmptyView({ icon: Icon, title, copy, action, onClick }: { icon: typeof Target; title: string; copy: string; action: string; onClick: () => void }) { return <Surface className="p-8 text-center"><Icon className="mx-auto h-8 w-8 text-[#315B4C]" /><h2 className="mt-4 text-xl font-semibold">{title}</h2><p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-[#747C76]">{copy}</p><button onClick={onClick} className="mt-6 rounded-xl bg-[#315B4C] px-4 py-2.5 text-sm font-semibold text-white">{action}</button></Surface>; }
function SubjectsView({ subjects, selected, onSelect, onTutor, onAdd, onCreate }: { subjects: Subject[]; selected: Subject | null; onSelect: (s: Subject) => void; onTutor: () => void; onAdd: () => void; onCreate: (preset?: RecommendedSubject) => void }) { const { t } = useTranslation(); return <div className="space-y-6"><RecommendedSubjects onCreate={onCreate} /><div className="grid gap-6 lg:grid-cols-[.9fr_1.1fr]"><div className="space-y-3">{subjects.map((subject) => <button key={subject.id} onClick={() => onSelect(subject)} className={`w-full rounded-2xl border p-5 text-left ${selected?.id === subject.id ? "border-[#315B4C] bg-white" : "border-[#E6E5DE] bg-white/60"}`}><div className="flex items-center justify-between"><span className="font-semibold">{subject.name}</span><ChevronRight className="h-4 w-4 text-[#747C76]" /></div><p className="mt-2 text-sm text-[#747C76]">{subject._count?.topics ?? 0} {t("home.topics")}</p></button>)}{subjects.length === 0 && <EmptyView icon={BookOpen} title={t("subjects.emptyTitle")} copy={t("subjects.emptyCopy")} action={t("subjects.setup.title")} onClick={onAdd} />}</div>{selected ? <Surface className="p-6"><p className="text-xs font-bold uppercase tracking-widest text-[#315B4C]">{t("home.learningPath")}</p><h2 className="mt-2 text-2xl font-semibold">{selected.name}</h2><p className="mt-2 text-sm text-[#747C76]">{selected.description || selected.learningGoal || t("home.addGoal")}</p><div className="mt-7 space-y-3">{(selected.topics || []).map((topic, index) => <div key={topic.id} className="flex items-center gap-3 rounded-xl bg-[#F5F4EF] p-4"><span className="grid h-7 w-7 place-items-center rounded-full bg-white text-xs font-semibold text-[#315B4C]">{index + 1}</span><div><p className="text-sm font-semibold">{topic.title}</p><p className="text-xs text-[#747C76]">{topic.status.replace("_", " ").toLowerCase()}</p></div></div>)}</div><div className="mt-5"><TopicQuickAdd subjectId={selected.id} onCreated={() => void onSelect(selected)} /></div><button onClick={onTutor} className="mt-7 inline-flex items-center gap-2 rounded-xl bg-[#315B4C] px-4 py-3 text-sm font-semibold text-white">{t("home.continueTutor")} <ChevronRight className="h-4 w-4" /></button></Surface> : <EmptyView icon={BookOpen} title={t("home.chooseSubject")} copy={t("home.chooseSubjectCopy")} action={t("subjects.setup.title")} onClick={onAdd} />}</div></div>; }
function TutorView({ subjects, selected, onSelect, onAddTopics, onAddSubject, onCreate, onRefresh, onAttempt }: { subjects: Subject[]; selected: Subject | null; onSelect: (s: Subject) => void; onAddTopics: () => void; onAddSubject: () => void; onCreate: (preset?: RecommendedSubject) => void; onRefresh: () => void; onAttempt: () => void }) {
  const { t } = useTranslation();
  const [showRecommendations, setShowRecommendations] = useState(false);
  const refreshSelected = () => { if (selected) void api.getSubject(selected.id).then(onSelect); onRefresh(); };
  return <div className="space-y-5">
    {subjects.length === 0 && <div className="space-y-4"><RecommendedSubjects onCreate={onCreate} /><button type="button" onClick={onAddSubject} className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#315B4C] px-4 text-sm font-semibold text-white shadow-sm transition hover:bg-[#26493D] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#315B4C] focus-visible:ring-offset-2"><Plus className="h-4 w-4" strokeWidth={1.8} /> {t("tutor.addAnotherSubject")}</button></div>}
    {subjects.length > 0 && <div className="space-y-3"><div className="flex flex-col gap-3 sm:flex-row sm:items-end"><label className="min-w-0 flex-1 text-xs font-semibold uppercase tracking-wide text-[#747C76]">{t("tutor.chooseSubject")}<select aria-label={t("tutor.chooseSubject")} value={selected?.id ?? ""} onChange={(e) => { const found = subjects.find((s) => s.id === e.target.value); if (found) onSelect(found); }} className="mt-2 min-h-11 w-full rounded-xl border border-[#D8D8D0] bg-white px-3 py-2.5 text-sm text-[#252B29] outline-none focus:border-[#315B4C] focus:ring-2 focus:ring-[#315B4C]/20"><option value="">{t("tutor.chooseSubject")}</option>{subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label><button type="button" onClick={onAddSubject} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-[#315B4C] px-4 text-sm font-semibold text-[#315B4C] transition hover:bg-[#EEF4EF] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#315B4C] focus-visible:ring-offset-2"><Plus className="h-4 w-4" strokeWidth={1.8} /> {t("tutor.addAnotherSubject")}</button></div><button type="button" onClick={() => setShowRecommendations((current) => !current)} className="text-sm font-semibold text-[#315B4C] underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#315B4C]">{showRecommendations ? t("tutor.hideRecommendations") : t("tutor.browseRecommendations")}</button>{showRecommendations && <RecommendedSubjects onCreate={onCreate} />}</div>}
    {selected && selected.topics?.length === 0 && <div className="grid gap-3 sm:grid-cols-2"><TopicQuickAdd subjectId={selected.id} onCreated={refreshSelected} /><TopicSuggestionPanel subjectId={selected.id} onCreated={refreshSelected} /></div>}
    <QuizPanel key={selected?.id ?? "none"} subjectId={selected?.id} topics={selected?.topics?.map((topic) => ({ id: topic.id, title: topic.title }))} onAddTopics={onAddTopics} onAttemptCompleted={onAttempt} />
  </div>;
}
function SettingsView({ user, onLanguage }: { user: AuthUser; onLanguage: () => void }) { const { t } = useTranslation(); return <div className="max-w-2xl space-y-5"><Surface className="p-6"><div className="flex items-center gap-4"><div className="grid h-12 w-12 place-items-center rounded-full bg-[#315B4C] text-white"><CircleUserRound strokeWidth={1.8} /></div><div><h2 className="font-semibold">{user.name}</h2><p className="text-sm text-[#747C76]">{user.email}</p></div></div></Surface><Surface className="divide-y divide-[#E6E5DE]"><button onClick={onLanguage} className="flex min-h-16 w-full items-center justify-between p-5 text-left"><span><span className="block text-sm font-semibold">{t("settings.language")}</span><span className="mt-1 block text-xs text-[#747C76]">{t("settings.languageCopy")}</span></span><Languages className="h-4 w-4" strokeWidth={1.8} /></button><div className="p-5"><p className="text-sm font-semibold">{t("settings.preferences")}</p><p className="mt-1 text-xs text-[#747C76]">{t("settings.preferencesCopy")}</p></div></Surface></div>; }
