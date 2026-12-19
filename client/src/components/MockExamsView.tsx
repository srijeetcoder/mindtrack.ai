import { useEffect, useMemo, useState } from "react";
import { CheckCircle2, Clock3, Flag, Loader2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { api, type MockExamActive, type MockExamConfig, type MockExamResult, type MockExamSummary, type Subject } from "../lib/api";

export function MockExamsView({ subjects }: { subjects: Subject[] }) {
  const { t } = useTranslation();
  const [history, setHistory] = useState<MockExamSummary[]>([]);
  const [subjectId, setSubjectId] = useState("");
  const [topicIds, setTopicIds] = useState<string[]>([]);
  const [config, setConfig] = useState<Pick<MockExamConfig, "questionCount" | "durationMinutes" | "difficulty">>({ questionCount: 5, durationMinutes: 15, difficulty: "MEDIUM" });
  const [exam, setExam] = useState<MockExamActive | null>(null);
  const [result, setResult] = useState<MockExamResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [position, setPosition] = useState(0);
  const [saving, setSaving] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [submitting, setSubmitting] = useState(false);
  const selectedSubject = subjects.find((subject) => subject.id === subjectId);
  const current = exam?.questions[position];
  const response = (exam?.responses ?? []).find((item) => item.questionId === current?.id);
  const topics = selectedSubject?.topics ?? [];

  useEffect(() => { void api.listMockExams().then(setHistory).catch((e) => setError(e instanceof Error ? e.message : t("mock.error"))); }, [t]);
  useEffect(() => {
    if (!exam) return;
    const deadline = new Date(exam.startedAt).getTime() + exam.durationMinutes * 60_000;
    const timer = window.setInterval(() => { setNow(Date.now()); if (Date.now() >= deadline && !submitting) { window.clearInterval(timer); void submit(); } }, 1000);
    return () => window.clearInterval(timer);
  }, [exam, submitting]);
  const remaining = useMemo(() => exam ? Math.max(0, new Date(exam.startedAt).getTime() + exam.durationMinutes * 60_000 - now) : 0, [exam, now]);
  const start = async () => {
    setLoading(true); setError("");
    try { setExam({ ...(await api.createMockExam({ subjectId, topicIds, ...config })), responses: [] }); setResult(null); setPosition(0); }
    catch (e) { setError(e instanceof Error ? e.message : t("mock.error")); } finally { setLoading(false); }
  };
  const submit = async () => {
    if (!exam) return;
    if (submitting) return;
    setSubmitting(true);
    try { const submitted = await api.submitMockExam(exam.id); setResult(submitted); setExam(null); setHistory(await api.listMockExams()); }
    catch (e) { setError(e instanceof Error ? e.message : t("mock.error")); } finally { setSubmitting(false); }
  };
  const answer = async (value?: string, markedForReview?: boolean) => {
    if (!exam || !current) return;
    setSaving(true); setError("");
    try { const saved = await api.saveMockExamAnswer(exam.id, current.id, { selectedAnswer: value ?? response?.selectedAnswer ?? undefined, markedForReview: markedForReview ?? response?.markedForReview ?? false }); const responses = exam.responses ?? []; setExam({ ...exam, responses: responses.some((r) => r.questionId === saved.questionId) ? responses.map((r) => r.questionId === saved.questionId ? saved : r) : [...responses, saved] }); }
    catch (e) { setError(e instanceof Error ? e.message : t("mock.error")); } finally { setSaving(false); }
  };
  if (result) return <section className="space-y-5"><h2 className="text-2xl font-semibold">{t("mock.results")}</h2><div className="rounded-2xl border bg-white p-6"><p className="text-5xl font-semibold text-[#315B4C]">{result.percentage ?? result.score ?? 0}%</p><p className="mt-2">{result.correctCount} {t("mock.correct")} ? {result.incorrectCount} {t("mock.incorrect")}</p><p className="mt-1 text-sm">{t("mock.timeTaken")}: {result.timeTakenSeconds ?? 0}s</p><div className="mt-4"><p className="font-semibold">{t("mock.topicPerformance")}</p>{Object.entries(result.topicPerformance ?? {}).map(([topic, value]) => <p key={topic} className="text-sm">{topic}: {value.correct}/{value.total}</p>)}</div><div className="mt-4"><p className="font-semibold">{t("mock.revisionAreas")}</p>{(result.recommendations ?? []).map((item, i) => <p key={i} className="text-sm">{item.topic}: {item.reason}</p>)}</div></div><div className="space-y-3">{result.review?.map((item, i) => <article key={`${item.topic}-${i}`} className="rounded-2xl border bg-white p-5"><p className="text-xs font-bold uppercase text-[#747C76]">{item.topic}</p><h3 className="mt-1 font-semibold">{item.questionText}</h3><p className="mt-2 text-sm">{t("mock.yourAnswer")}: {item.response || t("mock.unanswered")}</p><p className="mt-1 text-sm">{t("mock.correctAnswer")}: {item.correctAnswer}</p><p className="mt-1 text-sm text-[#56625C]">{item.explanation}</p></article>)}</div><button className="btn-secondary" onClick={() => setResult(null)}>{t("mock.back")}</button></section>;
  if (exam && current) return <section className="space-y-5"><div className="flex flex-wrap items-center justify-between gap-3"><h2 className="text-2xl font-semibold">{t("mock.exam")}</h2><span className="inline-flex items-center gap-2 rounded-full bg-[#FFF4D8] px-3 py-1 text-sm"><Clock3 className="h-4 w-4" />{Math.floor(remaining / 60000)}:{String(Math.floor(remaining / 1000) % 60).padStart(2, "0")}</span></div><div className="flex flex-wrap gap-2">{exam.questions.map((q, i) => <button key={q.id} className={`h-9 w-9 rounded-full border text-xs ${i === position ? "border-[#315B4C] bg-[#EEF5F1]" : ""}`} onClick={() => setPosition(i)}>{i + 1}</button>)}</div><article className="rounded-2xl border bg-white p-6"><p className="text-xs font-bold uppercase text-[#747C76]">{current.topic} · {position + 1}/{exam.questions.length}</p><h3 className="mt-3 text-lg font-semibold">{current.questionText}</h3><div className="mt-5 grid gap-3">{current.options.map((option) => <button key={option} className={`rounded-xl border p-3 text-left ${response?.selectedAnswer === option ? "border-[#315B4C] bg-[#EEF5F1]" : ""}`} onClick={() => void answer(option)}>{option}</button>)}</div><button className="btn-quiet mt-4 px-0 text-sm" onClick={() => void answer(undefined, !response?.markedForReview)}><Flag className="h-4 w-4" />{response?.markedForReview ? t("mock.unmark") : t("mock.mark")}</button></article>{error && <p className="text-sm text-[#A3392F]">{error}</p>}<div className="flex flex-wrap justify-between gap-2"><button className="btn-secondary" disabled={!position} onClick={() => setPosition(position - 1)}>{t("mock.previous")}</button>{position < exam.questions.length - 1 ? <button className="btn-primary" onClick={() => setPosition(position + 1)}>{t("mock.next")}</button> : <button className="btn-primary" onClick={() => { if (window.confirm(t("mock.confirmSubmit"))) void submit(); }}>{t("mock.submit")}</button>}</div>{saving && <span className="text-xs text-[#747C76]">{t("mock.saving")}</span>}</section>;
  return <section className="space-y-6"><div><h2 className="text-2xl font-semibold">{t("mock.title")}</h2><p className="mt-1 text-sm text-[#747C76]">{t("mock.copy")}</p></div><div className="grid gap-4 rounded-2xl border bg-white p-5 sm:grid-cols-2"><label>{t("mock.subject")}<select className="input-field mt-2 w-full" value={subjectId} onChange={(e) => { setSubjectId(e.target.value); setTopicIds([]); }}><option value="">{t("mock.choose")}</option>{subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label><label>{t("mock.questions")}<select className="input-field mt-2 w-full" value={config.questionCount} onChange={(e) => setConfig({ ...config, questionCount: Number(e.target.value) as 5 | 10 | 20 })}><option value="5">5</option><option value="10">10</option><option value="20">20</option></select></label><label>{t("mock.duration")}<select className="input-field mt-2 w-full" value={config.durationMinutes} onChange={(e) => setConfig({ ...config, durationMinutes: Number(e.target.value) as 15 | 30 | 60 })}><option value="15">15</option><option value="30">30</option><option value="60">60</option></select></label><label>{t("mock.difficulty")}<select className="input-field mt-2 w-full" value={config.difficulty} onChange={(e) => setConfig({ ...config, difficulty: e.target.value as MockExamConfig["difficulty"] })}><option>EASY</option><option>MEDIUM</option><option>HARD</option></select></label><div className="sm:col-span-2"><p className="text-sm font-semibold">{t("mock.topics")}</p><label className="mt-2 flex gap-2 text-sm"><input type="checkbox" checked={!topicIds.length} onChange={() => setTopicIds([])} />{t("mock.allTopics")}</label><div className="mt-2 flex flex-wrap gap-2">{topics.map((topic) => <label key={topic.id} className="rounded-full border px-3 py-1 text-sm"><input type="checkbox" checked={topicIds.includes(topic.id)} onChange={(e) => setTopicIds(e.target.checked ? [...topicIds, topic.id] : topicIds.filter((id) => id !== topic.id))} /> {topic.title}</label>)}</div></div><button className="btn-primary sm:col-span-2" disabled={!subjectId || loading} onClick={() => void start()}>{loading ? <Loader2 className="h-4 w-4 animate-spin" /> : null}{t("mock.start")}</button></div>{error && <p className="text-sm text-[#A3392F]">{error}</p>}<div><h3 className="font-semibold">{t("mock.history")}</h3>{history.length ? history.map((item) => <button key={item.id} className="mt-2 block w-full rounded-xl border bg-white p-3 text-left" onClick={async () => { const loaded = await api.getMockExam(item.id); if (loaded.status === "SUBMITTED") setResult(loaded as MockExamResult); else { const active = loaded as MockExamActive; const responses = active.responses ?? []; setExam({ ...active, responses }); const next = active.questions.findIndex((q) => !responses.some((r) => r.questionId === q.id && r.selectedAnswer)); setPosition(next < 0 ? 0 : next); } }}>{item.subject.name} · {item.status} · {item.score ?? "—"}%</button>) : <p className="mt-2 text-sm text-[#747C76]">{t("mock.noHistory")}</p>}</div></section>;
}
