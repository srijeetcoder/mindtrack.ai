import { useEffect, useMemo, useState } from "react";
import { CalendarDays, CheckCircle2, Clock3, Loader2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { api, type StudyPlan, type Subject } from "../lib/api";
import { asLanguage, formatDate } from "../lib/format";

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

  const selected = subjectDetail ?? subjects.find((subject) => subject.id === subjectId);
  const activePlan = plans[0];
  const completed = activePlan?.sessions.filter((session) => session.status === "COMPLETED").length ?? 0;

  useEffect(() => { void api.listStudyPlans().then(setPlans).catch(() => setPlans([])); }, []);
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

  async function complete(plan: StudyPlan, sessionId: string) {
    const updated = await api.updateStudySession(plan.id, sessionId, { status: "COMPLETED" });
    setPlans((current) => current.map((item) => item.id === plan.id ? { ...item, sessions: item.sessions.map((session) => session.id === sessionId ? updated : session) } : item));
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
    {activePlan && <section className="rounded-[24px] border border-[#E6E5DE] bg-white p-5 shadow-[0_12px_30px_rgba(37,43,41,.04)] sm:p-7"><div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-xl font-semibold">{activePlan.name}</h2><p className="mt-1 text-sm text-[#747C76]">{activePlan.subject.name} · {t("plan.examDate")}: {activePlan.examDate ? formatDate(activePlan.examDate, lang) : "—"}</p></div><span className="rounded-full bg-[#EEF5F1] px-3 py-1 text-xs font-bold text-[#315B4C]">{completed}/{activePlan.sessions.length}</span></div><div className="mt-6 grid gap-3 md:grid-cols-2">{activePlan.sessions.map((session) => <article key={session.id} className={`rounded-2xl border p-4 ${session.status === "COMPLETED" ? "border-[#BBD7C5] bg-[#F2F8F4]" : "border-[#E6E5DE] bg-[#FFFDF6]"}`}><div className="flex items-start justify-between gap-3"><div><p className="text-xs font-bold uppercase tracking-wide text-[#747C76]">{formatDate(session.sessionDate, lang)} · {session.sessionType.replaceAll("_", " ")}</p><h3 className="mt-1 font-semibold">{session.title}</h3><p className="mt-1 text-sm text-[#747C76]">{session.topic} · {session.durationMinutes} {t("plan.minutes")}</p></div>{session.status === "COMPLETED" ? <CheckCircle2 className="h-5 w-5 text-[#315B4C]" /> : <Clock3 className="h-5 w-5 text-[#C28A28]" />}</div>{session.status !== "COMPLETED" && <button type="button" onClick={() => void complete(activePlan, session.id)} className="btn-secondary mt-4 min-h-9 px-3 text-xs">{t("plan.complete")}</button>}</article>)}</div></section>}
  </div>;
}
