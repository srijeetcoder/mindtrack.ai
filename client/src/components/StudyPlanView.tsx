import { useEffect, useMemo, useState } from "react";
import { CalendarDays, CheckCircle2, ChevronDown, ChevronLeft, ChevronRight, Clock3, Loader2, RefreshCw } from "lucide-react";
import { useTranslation } from "react-i18next";
import { api, type StudyPlan, type StudySession, type Subject } from "../lib/api";
import { asLanguage, formatDate } from "../lib/format";
import { parseStudyPlanList } from "../lib/studyPlanView";
import { VideoSuggestions } from "./VideoSuggestions";
import { SmoothExpand } from "./SmoothExpand";

const SESSION_TYPE_STYLES: Record<StudySession["sessionType"], { badge: string; border: string }> = {
  LEARNING: { badge: "bg-[#eef0e4] text-[#3c4f3a]", border: "border-l-[#3c4f3a]" },
  PRACTICE: { badge: "bg-[#FFF4D8] text-[#8A5A12]", border: "border-l-[#E3B341]" },
  REVISION: { badge: "bg-[#EAF0FB] text-[#35507E]", border: "border-l-[#7FA3D9]" },
  MOCK_PREPARATION: { badge: "bg-[#F6EAF7] text-[#6E3A78]", border: "border-l-[#B07CC0]" },
  FINAL_REVISION: { badge: "bg-[#FDECEA] text-[#8C3A30]", border: "border-l-[#D98A7E]" },
};

export function StudyPlanView({ subjects }: { subjects: Subject[] }) {
  const { t, i18n } = useTranslation();
  const lang = asLanguage(i18n.language);
  const [plans, setPlans] = useState<StudyPlan[]>([]);
  const [subjectId, setSubjectId] = useState("");
  const [subjectDetail, setSubjectDetail] = useState<Subject | null>(null);
  const [examDate, setExamDate] = useState("");
  const [topics, setTopics] = useState("");
  const [dailyHours, setDailyHours] = useState(2);
  const [notes, setNotes] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [loadError, setLoadError] = useState("");
  const [selectedPlanId, setSelectedPlanId] = useState("");
  const [selectedSessionId, setSelectedSessionId] = useState<string | null>(null);
  const [rescheduleDate, setRescheduleDate] = useState("");
  const [updating, setUpdating] = useState(false);
  const [calendarView, setCalendarView] = useState<"month" | "week" | "today">("month");
  const [calendarDate, setCalendarDate] = useState(() => new Date());

  const selected = subjectDetail ?? subjects.find((subject) => subject.id === subjectId);
  const activePlan = plans.find((plan) => plan.id === selectedPlanId) ?? plans[0];
  const completed = activePlan?.sessions.filter((session) => session.status === "COMPLETED").length ?? 0;
  const totalSessions = activePlan?.sessions.length ?? 0;
  const progressPercent = totalSessions > 0 ? Math.round((completed / totalSessions) * 100) : 0;
  const visibleSessions = activePlan?.sessions.filter((session) => {
    const date = new Date(session.sessionDate);
    const now = calendarDate;
    if (calendarView === "today") return date.toDateString() === now.toDateString();
    if (calendarView === "week") {
      const start = new Date(now); start.setDate(now.getDate() - now.getDay());
      const end = new Date(start); end.setDate(start.getDate() + 7);
      return date >= start && date < end;
    }
    return date.getMonth() === now.getMonth() && date.getFullYear() === now.getFullYear();
  }) ?? [];
  const calendarLabel = calendarView === "month"
    ? calendarDate.toLocaleDateString(lang === "bn" ? "bn-BD" : "en-GB", { month: "long", year: "numeric" })
    : formatDate(calendarDate.toISOString(), lang);

  function moveCalendar(direction: number) {
    setCalendarDate((current) => {
      const next = new Date(current);
      if (calendarView === "month") next.setMonth(next.getMonth() + direction);
      else if (calendarView === "week") next.setDate(next.getDate() + direction * 7);
      else next.setDate(next.getDate() + direction);
      return next;
    });
  }

  useEffect(() => { void api.listStudyPlans().then((items) => { setPlans(items); setSelectedPlanId(items[0]?.id ?? ""); }).catch((err) => setLoadError(err instanceof Error ? err.message : t("plan.error"))); }, [t]);
  useEffect(() => {
    if (!subjectId) { setSubjectDetail(null); return; }
    void api.getSubject(subjectId).then(setSubjectDetail).catch(() => setSubjectDetail(null));
  }, [subjectId]);
  const topicOptions = useMemo(() => selected?.topics?.map((topic) => topic.title) ?? [], [selected]);

  async function generate() {
    setError("");
    const values = topics.split(",").map((value) => value.trim()).filter(Boolean);
    if (!subjectId || !examDate || values.length === 0) { setError(t("plan.validation")); return; }
    if (new Date(`${examDate}T23:59:59`) <= new Date()) { setError(t("plan.futureDate")); return; }
    setLoading(true);
    try { const plan = await api.generateStudyPlan({ subjectId, examDate, topics: values, dailyHours, notes }); setPlans((current) => [plan, ...current]); setSelectedPlanId(plan.id); }
    catch (err) { setError(err instanceof Error ? err.message : t("plan.error")); }
    finally { setLoading(false); }
  }

  async function updateSession(plan: StudyPlan, sessionId: string, payload: { status?: "PENDING" | "COMPLETED" | "MISSED"; sessionDate?: string }) {
    setUpdating(true); setError("");
    try {
      const updated = await api.updateStudySession(plan.id, sessionId, payload);
      setPlans((current) => current.map((item) => item.id === plan.id ? { ...item, sessions: item.sessions.map((session) => session.id === sessionId ? updated : session) } : item));
    } catch (err) { setError(err instanceof Error ? err.message : t("plan.error")); }
    finally { setUpdating(false); }
  }

  async function regenerate(plan: StudyPlan) {
    setUpdating(true);
    try {
      const updated = await api.regenerateStudyPlan(plan.id);
      setPlans((current) => current.map((item) => item.id === updated.id ? updated : item));
    } catch (err) { setError(err instanceof Error ? String(err) : t("plan.error")); }
    finally { setUpdating(false); }
  }

  return <div className="space-y-6">
    <section className="rounded-[24px] border border-[#dde0cd] bg-[#eef0e4]/80 p-5 shadow-[0_12px_30px_rgba(42,45,36,.05)] sm:p-7">
      <div className="flex items-start gap-3"><CalendarDays className="mt-1 h-6 w-6 text-[#3c4f3a]" /><div><h2 className="text-xl font-semibold">{t("plan.centerTitle")}</h2><p className="mt-1 text-sm text-[#65685c]">{t("plan.centerCopy")}</p></div></div>
      <div className="mt-6 grid gap-4 sm:grid-cols-2">
        <label className="text-sm font-semibold">{t("plan.subject")}<select value={subjectId} onChange={(event) => setSubjectId(event.target.value)} className="input-field mt-2 min-h-11 w-full px-3"><option value="">{t("plan.chooseSubject")}</option>{subjects.map((subject) => <option key={subject.id} value={subject.id}>{subject.name}</option>)}</select></label>
        <label className="text-sm font-semibold">{t("plan.examDate")}<input type="date" value={examDate} onChange={(event) => setExamDate(event.target.value)} className="input-field mt-2 min-h-11 w-full px-3" /></label>
        <label className="text-sm font-semibold sm:col-span-2">{t("plan.topics")}<input value={topics} onChange={(event) => setTopics(event.target.value)} placeholder={topicOptions.join(", ")} className="input-field mt-2 min-h-11 w-full px-3" /></label>
        <label className="text-sm font-semibold">{t("plan.hours")}<input type="number" min="0.5" max="16" step="0.5" value={dailyHours} onChange={(event) => setDailyHours(Number(event.target.value))} className="input-field mt-2 min-h-11 w-full px-3" /></label>
        <label className="text-sm font-semibold">{t("plan.notes")}<input value={notes} onChange={(event) => setNotes(event.target.value)} className="input-field mt-2 min-h-11 w-full px-3" /></label>
      </div>
      {error && <p className="mt-4 rounded-xl bg-[#FBEEEE] px-3 py-2 text-sm text-[#A3392F]">{error}</p>}
      <button type="button" onClick={() => void generate()} disabled={loading} className="btn-primary mt-5 min-h-11 px-4">{loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <CalendarDays className="h-4 w-4" />}{loading ? t("common.loading") : t("plan.generate")}</button>
    </section>
    {loadError && <p className="rounded-xl bg-[#FBEEEE] px-3 py-2 text-sm text-[#A3392F]">{loadError}</p>}

    {plans.length > 0 && activePlan && (
      <section className="rounded-[24px] border border-[#e3dfd2] bg-white/90 p-5 shadow-[0_12px_30px_rgba(42,45,36,.05)] sm:p-7">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <select value={activePlan.id} onChange={(event) => setSelectedPlanId(event.target.value)} className="input-field min-h-11 px-3" aria-label={t("plan.centerTitle")}>
            {plans.map((plan) => <option key={plan.id} value={plan.id}>{plan.name} · {plan.subject.name}</option>)}
          </select>
          <button type="button" disabled={updating} onClick={() => void regenerate(activePlan)} className="btn-secondary min-h-11 px-3 text-xs">
            <RefreshCw className={`h-4 w-4 ${updating ? "animate-spin" : ""}`} />{t("plan.regenerate")}
          </button>
        </div>

        <div className="mt-5 rounded-2xl bg-[#F7F8F3] p-4">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-semibold text-[#565a4c]">
            <span>{t("plan.progress")}: {completed}/{totalSessions} {t("plan.completed")} · {progressPercent}%</span>
            {activePlan.examDate && <span className="rounded-full bg-[#FFF4D8] px-3 py-1 text-[#8A5A12]">{t("plan.examDate")}: {formatDate(activePlan.examDate, lang)}</span>}
          </div>
          <div className="mt-3 h-2.5 overflow-hidden rounded-full bg-[#e3dfd2]" role="progressbar" aria-valuenow={progressPercent} aria-valuemin={0} aria-valuemax={100} aria-label={t("plan.progress")}>
            <div className="h-full rounded-full bg-gradient-to-r from-[#3c4f3a] to-[#7FB069] transition-[width] duration-700 ease-out" style={{ width: `${progressPercent}%` }} />
          </div>
        </div>

        <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <button type="button" onClick={() => moveCalendar(-1)} className="btn-secondary min-h-9 px-2.5 text-xs" aria-label={t("plan.previousPeriod")}><ChevronLeft className="h-4 w-4" /></button>
            <span className="min-w-28 text-center text-sm font-semibold text-[#2a2d24]">{calendarLabel}</span>
            <button type="button" onClick={() => moveCalendar(1)} className="btn-secondary min-h-9 px-2.5 text-xs" aria-label={t("plan.nextPeriod")}><ChevronRight className="h-4 w-4" /></button>
            <button type="button" onClick={() => { setCalendarDate(new Date()); setCalendarView("today"); }} className="btn-secondary min-h-9 px-3 text-xs">{t("plan.today")}</button>
          </div>
          <div className="flex rounded-xl bg-[#F5F4EF] p-1" role="tablist" aria-label={t("plan.centerTitle")}>
            {(["month", "week", "today"] as const).map((view) => (
              <button key={view} type="button" role="tab" aria-selected={calendarView === view} onClick={() => setCalendarView(view)}
                className={`min-h-9 rounded-lg px-3 text-xs font-semibold transition-all duration-200 ${calendarView === view ? "bg-[#3c4f3a] text-white shadow-sm" : "text-[#65685c] hover:bg-white hover:text-[#2a2d24]"}`}>
                {t(`plan.${view}`)}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-6 flex flex-wrap items-start gap-3">
          {visibleSessions.map((session) => {
            const isSelected = selectedSessionId === session.id;
            const isCompleted = session.status === "COMPLETED";
            const typeStyle = SESSION_TYPE_STYLES[session.sessionType];
            const sessionDate = new Date(session.sessionDate);
            return (
              <article key={session.id} data-open={isSelected}
                className={`session-card w-full rounded-2xl border border-l-4 p-4 ${isSelected ? "shadow-[0_18px_40px_rgba(60,79,58,.16)] ring-2 ring-[#3c4f3a]/40 md:w-full" : "hover:-translate-y-0.5 hover:shadow-[0_14px_30px_rgba(42,45,36,.10)] md:w-[calc(50%-6px)]"} ${typeStyle.border} ${isCompleted ? "border-[#BBD7C5] bg-[#F2F8F4]" : "border-[#e3dfd2] bg-[#FFFDF6]"}`}>
                <button type="button" aria-expanded={isSelected}
                  onClick={() => { setSelectedSessionId(isSelected ? null : session.id); setRescheduleDate(session.sessionDate.slice(0, 10)); }}
                  className="w-full text-left">
                  <div className="flex items-start gap-3">
                    <div className="flex h-12 w-12 shrink-0 flex-col items-center justify-center rounded-xl bg-white shadow-[inset_0_0_0_1px_#e3dfd2]">
                      <span className="text-base font-bold leading-none text-[#2a2d24]">{sessionDate.getDate()}</span>
                      <span className="mt-0.5 text-[10px] font-bold uppercase tracking-wide text-[#65685c]">{sessionDate.toLocaleDateString(lang === "bn" ? "bn-BD" : "en-GB", { month: "short" })}</span>
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${typeStyle.badge}`}>{session.sessionType.replaceAll("_", " ")}</span>
                        <span className="text-xs font-semibold text-[#65685c]">{formatDate(session.sessionDate, lang)}</span>
                      </div>
                      <h3 className={`mt-1.5 font-semibold leading-snug ${isCompleted ? "text-[#565a4c] line-through decoration-[#7FB069]" : ""}`}>{session.title}</h3>
                      <p className="mt-1 text-sm text-[#65685c]">{session.topic} · {session.durationMinutes} {t("plan.minutes")}</p>
                    </div>
                    {isCompleted ? <CheckCircle2 className="h-5 w-5 shrink-0 text-[#3c4f3a]" /> : <Clock3 className="h-5 w-5 shrink-0 text-[#C28A28]" />}
                    <ChevronDown className="session-chevron mt-0.5 h-5 w-5 shrink-0 text-[#65685c]" aria-hidden="true" />
                  </div>
                </button>
                <SmoothExpand open={isSelected}>
                  <div className="mt-4 grid items-start gap-5 border-t border-[#e3dfd2] pt-4 text-sm text-[#565a4c] xl:grid-cols-[minmax(0,2fr)_minmax(280px,340px)]">
                    <div className="min-w-0 space-y-4">
                    <div><h4 className="font-semibold text-[#2a2d24]">{t("plan.sessionOverview")}</h4><p className="mt-1">{session.topic} · {formatDate(session.sessionDate, lang)} · {session.durationMinutes} {t("plan.minutes")} · {t(`plan.status.${session.status.toLowerCase()}`)}</p></div>
                    <div><h4 className="font-semibold text-[#2a2d24]">{t("plan.learningObjectives")}</h4>{parseStudyPlanList(session.objectives).length ? <ul className="mt-1 list-disc space-y-1 pl-5">{parseStudyPlanList(session.objectives).map((item) => <li key={item}>{item}</li>)}</ul> : <p className="mt-1">{t("plan.noDetails")}</p>}</div>
                    <div><h4 className="font-semibold text-[#2a2d24]">{t("plan.activities")}</h4>{parseStudyPlanList(session.activities).length ? <ul className="mt-1 list-disc space-y-1 pl-5">{parseStudyPlanList(session.activities).map((item) => <li key={item}>{item}</li>)}</ul> : <p className="mt-1">{t("plan.noDetails")}</p>}</div>
                    <div><h4 className="font-semibold text-[#2a2d24]">{t("plan.studyInstructions")}</h4><p className="mt-1 whitespace-pre-wrap">{session.instructions || t("plan.noDetails")}</p></div>
                    <div><h4 className="font-semibold text-[#2a2d24]">{t("plan.preparationNotes")}</h4><p className="mt-1">{activePlan.notes || t("plan.noNotes")}</p></div>
                    <div className="mt-3 flex flex-wrap gap-2">
                      <button type="button" disabled={updating} onClick={() => void updateSession(activePlan, session.id, { status: isCompleted ? "PENDING" : "COMPLETED" })} className="btn-secondary min-h-9 px-3 text-xs">{isCompleted ? t("plan.reopen") : t("plan.complete")}</button>
                      <input type="date" value={rescheduleDate} onChange={(event) => setRescheduleDate(event.target.value)} className="input-field min-h-9 px-2 text-xs" aria-label={t("plan.reschedule")} />
                      <button type="button" disabled={updating} onClick={() => void updateSession(activePlan, session.id, { sessionDate: rescheduleDate })} className="btn-secondary min-h-9 px-3 text-xs">{t("plan.reschedule")}</button>
                    </div>
                    </div>
                    <aside aria-label={t("video.title")} className="min-w-0 xl:sticky xl:top-24">
                      <VideoSuggestions variant="rail" queryParts={[activePlan.subject.name, session.topic, session.title]} />
                    </aside>
                  </div>
                </SmoothExpand>
              </article>
            );
          })}
          {visibleSessions.length === 0 && (
            <div className="w-full rounded-2xl border border-dashed border-[#dde0cd] bg-[#F7F8F3] px-4 py-10 text-center">
              <CalendarDays className="mx-auto h-8 w-8 text-[#9DB8AA]" />
              <p className="mt-2 text-sm font-medium text-[#65685c]">{t("plan.noSessions")}</p>
            </div>
          )}
        </div>
      </section>
    )}
  </div>;
}
