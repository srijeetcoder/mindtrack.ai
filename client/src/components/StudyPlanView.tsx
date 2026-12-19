import { useEffect, useMemo, useState } from "react";
import { CalendarDays, CheckCircle2, ChevronLeft, ChevronRight, Clock3, Loader2, RefreshCw } from "lucide-react";
import { useTranslation } from "react-i18next";
import { api, type StudyPlan, type Subject } from "../lib/api";
import { asLanguage, formatDate } from "../lib/format";
import { parseStudyPlanList } from "../lib/studyPlanView";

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
    try { const plan = await api.generateStudyPlan({ subjectId, examDate, topics: values, dailyHours, notes }); setPlans((current) => [plan, ...current]); }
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

  return <div className="space-y-6">
    <section className="rounded-[24px] border border-[#D9E4DD] bg-[#EEF5F1]/80 p-5 shadow-[0_12px_30px_rgba(37,43,41,.05)] sm:p-7">
      <div className="flex items-start gap-3"><CalendarDays className="mt-1 h-6 w-6 text-[#315B4C]" /><div><h2 className="text-xl font-semibold">{t("plan.centerTitle")}</h2><p className="mt-1 text-sm text-[#747C76]">{t("plan.centerCopy")}</p></div></div>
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
    {plans.length > 0 && <section className="rounded-[24px] border border-[#E6E5DE] bg-white p-5 shadow-[0_12px_30px_rgba(37,43,41,.04)] sm:p-7"><div className="flex flex-wrap items-center justify-between gap-3"><select value={activePlan?.id ?? ""} onChange={(event) => setSelectedPlanId(event.target.value)} className="input-field min-h-11 px-3">{plans.map((plan) => <option key={plan.id} value={plan.id}>{plan.name} Â· {plan.subject.name}</option>)}</select>{activePlan && <button type="button" disabled={updating} onClick={async () => { setUpdating(true); try { const plan = await api.regenerateStudyPlan(activePlan.id); setPlans((current) => current.map((item) => item.id === plan.id ? plan : item)); } catch (err) { setError(err instanceof Error ? String(err) : t("plan.error")); } finally { setUpdating(false); } }} className="btn-secondary min-h-11 px-3 text-xs"><RefreshCw className="h-4 w-4" />{t("plan.regenerate")}</button>}</div>{activePlan && <><div className="mt-5 flex flex-wrap gap-2 text-xs font-semibold text-[#747C76]"><span className="rounded-full bg-[#EEF5F1] px-3 py-1">{completed}/{activePlan.sessions.length} {t("plan.completed")}</span><span className="rounded-full bg-[#FFF4D8] px-3 py-1">{t("plan.examDate")}: {activePlan.examDate ? formatDate(activePlan.examDate, lang) : ""}</span></div><div className="mt-5 flex flex-wrap items-center justify-between gap-2"><div className="flex gap-2"><button type="button" onClick={() => moveCalendar(-1)} className="btn-secondary min-h-9 px-3 text-xs" aria-label="Previous period">‹</button><button type="button" onClick={() => { setCalendarDate(new Date()); setCalendarView("today"); }} className="btn-secondary min-h-9 px-3 text-xs">{t("plan.today")}</button><button type="button" onClick={() => moveCalendar(1)} className="btn-secondary min-h-9 px-3 text-xs" aria-label="Next period">›</button></div><div className="flex gap-2" role="tablist">{(["month", "week", "today"] as const).map((view) => <button key={view} type="button" onClick={() => setCalendarView(view)} className={`btn-secondary min-h-9 px-3 text-xs ${calendarView === view ? "border-[#315B4C] bg-[#EEF5F1] text-[#315B4C]" : ""}`}>{t(`plan.${view}`)}</button>)}</div></div><div className="mt-6 grid gap-3 md:grid-cols-2">{visibleSessions.map((session) => <article key={session.id} className={`rounded-2xl border p-4 ${session.status === "COMPLETED" ? "border-[#BBD7C5] bg-[#F2F8F4]" : "border-[#E6E5DE] bg-[#FFFDF6]"}`}><button type="button" onClick={() => { setSelectedSessionId(session.id); setRescheduleDate(session.sessionDate.slice(0, 10)); }} className="w-full text-left"><div className="flex items-start justify-between gap-3"><div><p className="text-xs font-bold uppercase tracking-wide text-[#747C76]">{formatDate(session.sessionDate, lang)} Â· {session.sessionType.replaceAll("_", " ")}</p><h3 className="mt-1 font-semibold">{session.title}</h3><p className="mt-1 text-sm text-[#747C76]">{session.topic} Â· {session.durationMinutes} {t("plan.minutes")}</p></div>{session.status === "COMPLETED" ? <CheckCircle2 className="h-5 w-5 text-[#315B4C]" /> : <Clock3 className="h-5 w-5 text-[#C28A28]" />}</div></button>{selectedSessionId === session.id && <div className="mt-4 space-y-4 border-t border-[#E6E5DE] pt-4 text-sm text-[#56625C]"><div><h4 className="font-semibold text-[#252B29]">{t("plan.sessionOverview")}</h4><p className="mt-1">{session.topic} ? {formatDate(session.sessionDate, lang)} ? {session.durationMinutes} {t("plan.minutes")} ? {t(`plan.status.${session.status.toLowerCase()}`)}</p></div><div><h4 className="font-semibold text-[#252B29]">{t("plan.learningObjectives")}</h4>{parseStudyPlanList(session.objectives).length ? <ul className="mt-1 list-disc space-y-1 pl-5">{parseStudyPlanList(session.objectives).map((item) => <li key={item}>{item}</li>)}</ul> : <p className="mt-1">{t("plan.noDetails")}</p>}</div><div><h4 className="font-semibold text-[#252B29]">{t("plan.activities")}</h4>{parseStudyPlanList(session.activities).length ? <ul className="mt-1 list-disc space-y-1 pl-5">{parseStudyPlanList(session.activities).map((item) => <li key={item}>{item}</li>)}</ul> : <p className="mt-1">{t("plan.noDetails")}</p>}</div><div><h4 className="font-semibold text-[#252B29]">{t("plan.studyInstructions")}</h4><p className="mt-1 whitespace-pre-wrap">{session.instructions || t("plan.noDetails")}</p></div><div><h4 className="font-semibold text-[#252B29]">{t("plan.preparationNotes")}</h4><p className="mt-1">{activePlan.notes || t("plan.noNotes")}</p></div><div className="mt-3 flex flex-wrap gap-2"><button type="button" disabled={updating} onClick={() => void updateSession(activePlan, session.id, { status: session.status === "COMPLETED" ? "PENDING" : "COMPLETED" })} className="btn-secondary min-h-9 px-3 text-xs">{session.status === "COMPLETED" ? t("plan.reopen") : t("plan.complete")}</button><input type="date" value={rescheduleDate} onChange={(event) => setRescheduleDate(event.target.value)} className="input-field min-h-9 px-2 text-xs" /><button type="button" disabled={updating} onClick={() => void updateSession(activePlan, session.id, { sessionDate: rescheduleDate })} className="btn-secondary min-h-9 px-3 text-xs">{t("plan.reschedule")}</button></div></div>}</article>)}{visibleSessions.length === 0 && <p className="text-sm text-[#747C76]">{t("plan.noSessions")}</p>}</div></>}</section>}
  </div>;
}


