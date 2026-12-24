import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { MathText } from "./MathText";
import {
  ArrowRight,
  BookOpen,
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  CircleDashed,
  Clock3,
  Flag,
  Gauge,
  Layers,
  ListChecks,
  Loader2,
  Play,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Target,
  Timer,
  XCircle,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import {
  api,
  type MockExamActive,
  type MockExamConfig,
  type MockExamResult,
  type MockExamSummary,
  type Subject,
} from "../lib/api";
import { SmoothExpand } from "./SmoothExpand";

type ResultFilter = "all" | "correct" | "wrong";
type ReviewItem = NonNullable<MockExamResult["review"]>[number];

function formatDuration(totalSeconds: number | null | undefined) {
  const seconds = Math.max(0, Math.round(totalSeconds ?? 0));
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  if (!minutes) return `${rest}s`;
  return rest ? `${minutes}m ${String(rest).padStart(2, "0")}s` : `${minutes}m`;
}

function isCorrect(item: ReviewItem) {
  return Boolean(item.response) && item.response === item.correctAnswer;
}

function ScoreRing({ percentage }: { percentage: number }) {
  const { t } = useTranslation();
  const radius = 52;
  const circumference = 2 * Math.PI * radius;
  const clamped = Math.min(100, Math.max(0, percentage));
  const [shown, setShown] = useState(0);
  useEffect(() => {
    const frame = requestAnimationFrame(() => setShown(clamped));
    return () => cancelAnimationFrame(frame);
  }, [clamped]);
  return (
    <div
      className="relative h-32 w-32 shrink-0"
      role="img"
      aria-label={t("mock.scoreOf", { score: Math.round(clamped) })}
    >
      <svg viewBox="0 0 128 128" className="h-full w-full -rotate-90">
        <circle cx="64" cy="64" r={radius} fill="none" stroke="rgb(255 255 255 / 18%)" strokeWidth="10" />
        <circle
          cx="64"
          cy="64"
          r={radius}
          fill="none"
          stroke="#cfe0bd"
          strokeWidth="10"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={circumference - (shown / 100) * circumference}
          className="motion-safe:transition-[stroke-dashoffset] motion-safe:duration-1000 motion-safe:ease-out"
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-[#f4f1e6]">
        <span className="text-3xl font-semibold tabular-nums">{Math.round(clamped)}%</span>
        <span className="text-[11px] font-bold uppercase tracking-[.16em] text-[#c9d4bb]">{t("mock.score")}</span>
      </div>
    </div>
  );
}

function SyncPill({
  status,
  retrying,
  onRetry,
}: {
  status?: string;
  retrying: boolean;
  onRetry: () => void;
}) {
  const { t } = useTranslation();
  const normalized = (status ?? "PENDING").toUpperCase();
  if (normalized === "SYNCED") {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-[#eef0e4] px-3 py-1.5 text-xs font-semibold text-[#3c4f3a]">
        <CheckCircle2 className="h-3.5 w-3.5" aria-hidden />
        {t("mock.memorySaved")}
      </span>
    );
  }
  if (normalized === "FAILED") {
    return (
      <span className="inline-flex flex-wrap items-center gap-2 rounded-full bg-[#f7e8e2] px-3 py-1.5 text-xs font-semibold text-[#8a3b2e]">
        <XCircle className="h-3.5 w-3.5" aria-hidden />
        {t("mock.memoryFailed")}
        <button
          type="button"
          onClick={onRetry}
          disabled={retrying}
          className="inline-flex min-h-11 items-center gap-1 rounded-full bg-white/70 px-2.5 py-1 font-bold text-[#8a3b2e] transition hover:bg-white disabled:opacity-60"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${retrying ? "motion-safe:animate-spin" : ""}`} aria-hidden />
          {t("mock.memoryRetry")}
        </button>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-[#f3ecd8] px-3 py-1.5 text-xs font-semibold text-[#7a5a1c]">
      <Loader2 className="h-3.5 w-3.5 motion-safe:animate-spin" aria-hidden />
      {t("mock.memorySyncing")}
    </span>
  );
}

function ResultView({
  result,
  onBack,
  onNewMock,
  onPracticeTopic,
  onStudyPlan,
  onSyncStatus,
}: {
  result: MockExamResult;
  onBack: () => void;
  onNewMock: () => void;
  onPracticeTopic?: (topic: string) => void;
  onStudyPlan?: () => void;
  onSyncStatus: (status: string) => void;
}) {
  const { t } = useTranslation();
  const review = useMemo(() => result.review ?? [], [result.review]);
  const total = review.length;
  const correct = result.correctCount ?? review.filter(isCorrect).length;
  const skipped = review.filter((item) => !item.response).length;
  const wrong = Math.max(0, (result.incorrectCount ?? total - correct) - skipped);
  const percentage = result.percentage ?? result.score ?? (total ? Math.round((correct / total) * 100) : 0);

  const [filter, setFilter] = useState<ResultFilter>("all");
  const [open, setOpen] = useState<Set<number>>(() => {
    const firstWrong = review.findIndex((item) => !isCorrect(item));
    return new Set(firstWrong >= 0 ? [firstWrong] : []);
  });
  const [retrying, setRetrying] = useState(false);

  // While Geniffy is still learning, quietly poll until the pill settles.
  const polls = useRef(0);
  useEffect(() => {
    const status = (result.geniffySyncStatus ?? "PENDING").toUpperCase();
    if (status === "SYNCED" || status === "FAILED" || polls.current >= 8) return;
    const timer = window.setTimeout(() => {
      polls.current += 1;
      void api
        .getMockExam(result.id)
        .then((loaded) => {
          if (loaded.status === "SUBMITTED") {
            onSyncStatus((loaded as MockExamResult).geniffySyncStatus ?? status);
          }
        })
        .catch(() => undefined);
    }, 4000);
    return () => window.clearTimeout(timer);
  }, [result.id, result.geniffySyncStatus, onSyncStatus]);

  const retrySync = async () => {
    setRetrying(true);
    try {
      const outcome = await api.retryMockExamMemory(result.id);
      onSyncStatus(outcome.geniffySyncStatus ?? outcome.status);
    } catch {
      onSyncStatus("FAILED");
    } finally {
      setRetrying(false);
    }
  };

  const weakTopics = useMemo(
    () =>
      Object.entries(result.topicPerformance ?? {})
        .filter(([, value]) => value.total > 0 && value.correct < value.total)
        .sort((a, b) => a[1].correct / a[1].total - b[1].correct / b[1].total),
    [result.topicPerformance],
  );
  const weakest = weakTopics[0]?.[0];

  const verdict =
    percentage >= 80
      ? t("mock.verdictStrong")
      : percentage >= 50
        ? t("mock.verdictGrowing")
        : t("mock.verdictStart");

  const visible = review
    .map((item, index) => ({ item, index }))
    .filter(({ item }) =>
      filter === "all" ? true : filter === "correct" ? isCorrect(item) : !isCorrect(item),
    );

  const filters: Array<{ id: ResultFilter; label: string; count: number }> = [
    { id: "all", label: t("mock.filterAll"), count: total },
    { id: "correct", label: t("mock.correct"), count: correct },
    { id: "wrong", label: t("mock.filterWrong"), count: wrong + skipped },
  ];

  const stats = [
    { icon: CheckCircle2, label: t("mock.correct"), value: correct, tone: "text-[#3c4f3a] bg-[#eef0e4]" },
    { icon: XCircle, label: t("mock.incorrect"), value: wrong, tone: "text-[#8a3b2e] bg-[#f7e8e2]" },
    { icon: CircleDashed, label: t("mock.skipped"), value: skipped, tone: "text-[#7a5a1c] bg-[#f3ecd8]" },
    {
      icon: Clock3,
      label: t("mock.timeTaken"),
      value: formatDuration(result.timeTakenSeconds),
      tone: "text-[#4e6242] bg-[#e6ead9]",
    },
  ];

  return (
    <section className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-2xl font-semibold">{t("mock.results")}</h2>
          {result.subject && <p className="mt-1 text-sm text-[#65685c]">{result.subject}</p>}
        </div>
        <SyncPill status={result.geniffySyncStatus} retrying={retrying} onRetry={() => void retrySync()} />
      </div>

      {/* Hero score */}
      <div className="continue-card p-6 text-[#f4f1e6] sm:p-8">
        <div className="flex flex-col items-center gap-6 sm:flex-row sm:gap-8">
          <ScoreRing percentage={percentage} />
          <div className="min-w-0 flex-1 text-center sm:text-left">
            <p className="font-serif text-2xl leading-snug">{verdict}</p>
            <p className="mt-2 text-sm leading-relaxed text-[#d8dfc9]">
              {t("mock.resultSummary", { correct, total })}
              {weakest ? ` ${t("mock.resultWeakest", { topic: weakest })}` : ""}
            </p>
            <div className="mt-5 flex flex-wrap justify-center gap-2.5 sm:justify-start">
              {weakest && onPracticeTopic && (
                <button
                  type="button"
                  onClick={() => onPracticeTopic(weakest)}
                  className="inline-flex min-h-11 items-center gap-2 rounded-[14px] bg-[#f4f1e6] px-4 py-2.5 text-sm font-bold text-[#2e4034] shadow-lg transition hover:-translate-y-0.5"
                >
                  <Target className="h-4 w-4" aria-hidden />
                  {t("mock.practiceWeak", { topic: weakest })}
                </button>
              )}
              <button
                type="button"
                onClick={onNewMock}
                className="inline-flex min-h-11 items-center gap-2 rounded-[14px] border border-white/35 px-4 py-2.5 text-sm font-semibold text-[#f4f1e6] transition hover:bg-white/10"
              >
                <RotateCcw className="h-4 w-4" aria-hidden />
                {t("mock.newMock")}
              </button>
              {onStudyPlan && (
                <button
                  type="button"
                  onClick={onStudyPlan}
                  className="inline-flex min-h-11 items-center gap-2 rounded-[14px] border border-white/35 px-4 py-2.5 text-sm font-semibold text-[#f4f1e6] transition hover:bg-white/10"
                >
                  <CalendarDays className="h-4 w-4" aria-hidden />
                  {t("mock.openPlan")}
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {stats.map(({ icon: Icon, label, value, tone }) => (
          <div key={label} className="glass-card flex items-center gap-3 p-4">
            <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${tone}`}>
              <Icon className="h-5 w-5" aria-hidden />
            </span>
            <span className="min-w-0">
              <span className="block text-xl font-semibold tabular-nums text-[#2a2d24]">{value}</span>
              <span className="block truncate text-xs font-semibold uppercase tracking-wide text-[#65685c]">
                {label}
              </span>
            </span>
          </div>
        ))}
      </div>

      {/* Topic performance + weak chips */}
      {Object.keys(result.topicPerformance ?? {}).length > 0 && (
        <div className="glass-card p-5 sm:p-6">
          <h3 className="font-semibold text-[#2a2d24]">{t("mock.topicPerformance")}</h3>
          <div className="mt-4 space-y-3.5">
            {Object.entries(result.topicPerformance ?? {}).map(([topic, value]) => {
              const pct = value.total ? Math.round((value.correct / value.total) * 100) : 0;
              return (
                <div key={topic}>
                  <div className="flex items-baseline justify-between gap-3 text-sm">
                    <span className="min-w-0 truncate font-medium text-[#2a2d24]">{topic}</span>
                    <span className="shrink-0 tabular-nums text-[#65685c]">
                      {value.correct}/{value.total} · {pct}%
                    </span>
                  </div>
                  <div
                    className="mt-1.5 h-2 overflow-hidden rounded-full bg-[#e3dfd2]"
                    role="progressbar"
                    aria-valuenow={pct}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-label={topic}
                  >
                    <div
                      className={`h-full rounded-full motion-safe:transition-[width] motion-safe:duration-700 ${
                        pct === 100 ? "bg-[#4e6242]" : pct >= 50 ? "bg-[#93a878]" : "bg-[#c08a5a]"
                      }`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
          {weakTopics.length > 0 && (
            <div className="mt-5 border-t border-[#e3dfd2] pt-4">
              <p className="text-xs font-bold uppercase tracking-[.14em] text-[#7a5a1c]">
                {t("mock.revisionAreas")}
              </p>
              <div className="mt-2.5 flex flex-wrap gap-2">
                {weakTopics.map(([topic, value]) => (
                  <button
                    key={topic}
                    type="button"
                    disabled={!onPracticeTopic}
                    onClick={() => onPracticeTopic?.(topic)}
                    className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-[#d8cfb4] bg-[#fbf7ea] px-3 py-1.5 text-sm font-medium text-[#5c4a17] transition enabled:hover:-translate-y-0.5 enabled:hover:shadow-md disabled:cursor-default"
                  >
                    <Sparkles className="h-3.5 w-3.5" aria-hidden />
                    {topic}
                    <span className="tabular-nums text-[#8a7a45]">
                      {value.correct}/{value.total}
                    </span>
                    {onPracticeTopic && <ArrowRight className="h-3.5 w-3.5" aria-hidden />}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Per-question review */}
      <div>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-lg font-semibold text-[#2a2d24]">{t("mock.reviewTitle")}</h3>
          <div className="flex rounded-full border border-[#e3dfd2] bg-white/70 p-1" role="tablist" aria-label={t("mock.reviewTitle")}>
            {filters.map(({ id, label, count }) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={filter === id}
                onClick={() => setFilter(id)}
                className={`min-h-11 rounded-full px-3.5 capitalize py-1.5 text-sm font-semibold transition ${
                  filter === id ? "bg-[#3c4f3a] text-white shadow" : "text-[#65685c] hover:text-[#2a2d24]"
                }`}
              >
                {label} <span className="tabular-nums opacity-75">{count}</span>
              </button>
            ))}
          </div>
        </div>

        <div className="mt-4 space-y-3">
          {visible.length === 0 && (
            <div className="glass-card p-8 text-center text-sm text-[#65685c]">
              {total === 0 ? t("mock.reviewEmpty") : t("mock.filterEmpty")}
            </div>
          )}
          {visible.map(({ item, index }) => {
            const good = isCorrect(item);
            const expanded = open.has(index);
            return (
              <article key={`${item.topic}-${index}`} className="glass-card overflow-hidden">
                <button
                  type="button"
                  aria-expanded={expanded}
                  onClick={() =>
                    setOpen((prev) => {
                      const next = new Set(prev);
                      if (next.has(index)) next.delete(index);
                      else next.add(index);
                      return next;
                    })
                  }
                  className="flex w-full items-start gap-3 p-4 text-left sm:p-5"
                >
                  <span
                    className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${
                      good ? "bg-[#eef0e4] text-[#3c4f3a]" : item.response ? "bg-[#f7e8e2] text-[#8a3b2e]" : "bg-[#f3ecd8] text-[#7a5a1c]"
                    }`}
                  >
                    {good ? (
                      <CheckCircle2 className="h-4.5 w-4.5" aria-hidden />
                    ) : item.response ? (
                      <XCircle className="h-4.5 w-4.5" aria-hidden />
                    ) : (
                      <CircleDashed className="h-4.5 w-4.5" aria-hidden />
                    )}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="text-[11px] font-bold uppercase tracking-[.14em] text-[#65685c]">
                      {t("mock.questionN", { n: index + 1 })} · {item.topic}
                    </span>
                    <span className="mt-1 block font-medium leading-relaxed text-[#2a2d24]">
                      <MathText text={item.questionText}/>
                    </span>
                    {!expanded && (
                      <span className="mt-1.5 block truncate text-sm text-[#65685c]">
                        {t("mock.yourAnswer")}: {item.response ? <MathText text={item.response}/> : t("mock.unanswered")}
                      </span>
                    )}
                  </span>
                  <ChevronDown
                    className={`mt-1 h-5 w-5 shrink-0 text-[#65685c] motion-safe:transition-transform motion-safe:duration-300 ${
                      expanded ? "rotate-180" : ""
                    }`}
                    aria-hidden
                  />
                </button>
                <SmoothExpand open={expanded}>
                  <div className="space-y-3 px-4 pb-5 pl-[3.75rem] pr-5 sm:px-5 sm:pl-[4.25rem]">
                    <div
                      className={`rounded-2xl border p-3.5 text-sm ${
                        good
                          ? "border-[#ccd2b8] bg-[#eef0e4]/70"
                          : "border-[#ecd9cf] bg-[#fbf1ec]/80"
                      }`}
                    >
                      <p className="text-xs font-bold uppercase tracking-wide text-[#65685c]">
                        {t("mock.yourAnswer")}
                      </p>
                      <p className="mt-1 font-medium text-[#2a2d24]">
                        {item.response ? <MathText text={item.response}/> : t("mock.unanswered")}
                      </p>
                    </div>
                    {!good && (
                      <div className="rounded-2xl border border-[#ccd2b8] bg-[#eef0e4]/70 p-3.5 text-sm">
                        <p className="text-xs font-bold uppercase tracking-wide text-[#65685c]">
                          {t("mock.correctAnswer")}
                        </p>
                        <p className="mt-1 font-medium text-[#2a2d24]"><MathText text={item.correctAnswer}/></p>
                      </div>
                    )}
                    {item.explanation && (
                      <p className="text-sm leading-relaxed text-[#565a4c]">
                        <span className="font-semibold text-[#3c4f3a]">{t("mock.why")}: </span>
                        <MathText text={item.explanation}/>
                      </p>
                    )}
                    {!good && onPracticeTopic && (
                      <button
                        type="button"
                        onClick={() => onPracticeTopic(item.topic)}
                        className="inline-flex min-h-11 items-center gap-1.5 rounded-[12px] bg-[#3c4f3a] px-3.5 py-2 text-sm font-semibold text-white transition hover:-translate-y-0.5"
                      >
                        <Target className="h-4 w-4" aria-hidden />
                        {t("mock.practiceWeak", { topic: item.topic })}
                      </button>
                    )}
                  </div>
                </SmoothExpand>
              </article>
            );
          })}
        </div>
      </div>

      <button type="button" className="btn-secondary" onClick={onBack}>
        {t("mock.back")}
      </button>
    </section>
  );
}

export function MockExamsView({
  subjects,
  onPracticeTopic,
  onStudyPlan,
}: {
  subjects: Subject[];
  onPracticeTopic?: (subjectName: string | undefined, topic: string) => void;
  onStudyPlan?: () => void;
}) {
  const { t } = useTranslation();
  const [history, setHistory] = useState<MockExamSummary[]>([]);
  const [historyLoading, setHistoryLoading] = useState(true);
  const [subjectId, setSubjectId] = useState("");
  const [topicIds, setTopicIds] = useState<string[]>([]);
  const [config, setConfig] = useState<
    Pick<MockExamConfig, "questionCount" | "durationMinutes" | "difficulty">
  >({ questionCount: 5, durationMinutes: 15, difficulty: "MEDIUM" });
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

  useEffect(() => {
    void api
      .listMockExams()
      .then(setHistory)
      .catch((e) => setError(e instanceof Error ? e.message : t("mock.error")))
      .finally(() => setHistoryLoading(false));
  }, [t]);

  const submit = async () => {
    if (!exam || submitting) return;
    setSubmitting(true);
    try {
      const submitted = await api.submitMockExam(exam.id);
      setResult(submitted);
      setExam(null);
      void api.listMockExams().then(setHistory).catch(() => undefined);
    } catch (e) {
      setError(e instanceof Error ? e.message : t("mock.error"));
    } finally {
      setSubmitting(false);
    }
  };

  useEffect(() => {
    if (!exam) return;
    const deadline = new Date(exam.startedAt).getTime() + exam.durationMinutes * 60_000;
    const timer = window.setInterval(() => {
      setNow(Date.now());
      if (Date.now() >= deadline && !submitting) {
        window.clearInterval(timer);
        void submit();
      }
    }, 1000);
    return () => window.clearInterval(timer);
    // submit is stable enough for the deadline check; exam/submitting gate it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [exam, submitting]);

  const remaining = useMemo(
    () =>
      exam
        ? Math.max(0, new Date(exam.startedAt).getTime() + exam.durationMinutes * 60_000 - now)
        : 0,
    [exam, now],
  );

  const start = async () => {
    setLoading(true);
    setError("");
    try {
      setExam({ ...(await api.createMockExam({ subjectId, topicIds, ...config })), responses: [] });
      setResult(null);
      setPosition(0);
    } catch (e) {
      setError(e instanceof Error ? e.message : t("mock.error"));
    } finally {
      setLoading(false);
    }
  };

  const answer = async (value?: string, markedForReview?: boolean) => {
    if (!exam || !current) return;
    setSaving(true);
    setError("");
    try {
      const saved = await api.saveMockExamAnswer(exam.id, current.id, {
        selectedAnswer: value ?? response?.selectedAnswer ?? undefined,
        markedForReview: markedForReview ?? response?.markedForReview ?? false,
      });
      setExam((prev) => {
        if (!prev || prev.id !== exam.id) return prev;
        const responses = prev.responses ?? [];
        return {
          ...prev,
          responses: responses.some((r) => r.questionId === saved.questionId)
            ? responses.map((r) => (r.questionId === saved.questionId ? saved : r))
            : [...responses, saved],
        };
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : t("mock.error"));
    } finally {
      setSaving(false);
    }
  };

  if (result) {
    return (
      <ResultView
        result={result}
        onBack={() => setResult(null)}
        onNewMock={() => setResult(null)}
        onPracticeTopic={
          onPracticeTopic ? (topic) => onPracticeTopic(result.subject, topic) : undefined
        }
        onStudyPlan={onStudyPlan}
        onSyncStatus={(status) =>
          setResult((prev) => (prev ? { ...prev, geniffySyncStatus: status } : prev))
        }
      />
    );
  }

  if (exam && current) {
    return (
      <section className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-2xl font-semibold">{t("mock.exam")}</h2>
          <span className="inline-flex items-center gap-2 rounded-full bg-[#FFF4D8] px-3 py-1 text-sm">
            <Clock3 className="h-4 w-4" aria-hidden />
            {Math.floor(remaining / 60000)}:
            {String(Math.floor(remaining / 1000) % 60).padStart(2, "0")}
          </span>
        </div>
        <div className="flex flex-wrap gap-2">
          {exam.questions.map((q, i) => (
            <button
              key={q.id}
              type="button"
              className={`h-11 w-11 rounded-full border text-xs ${
                i === position ? "border-[#3c4f3a] bg-[#eef0e4]" : ""
              }`}
              onClick={() => setPosition(i)}
            >
              {i + 1}
            </button>
          ))}
        </div>
        <article className="glass-card p-6">
          <p className="text-xs font-bold uppercase text-[#65685c]">
            {current.topic} · {position + 1}/{exam.questions.length}
          </p>
          <h3 className="mt-3 text-lg font-semibold"><MathText text={current.questionText}/></h3>
          <div className="mt-5 grid gap-3">
            {current.options.map((option) => (
              <button
                key={option}
                type="button"
                className={`rounded-xl border p-3 text-left ${
                  response?.selectedAnswer === option ? "border-[#3c4f3a] bg-[#eef0e4]" : ""
                }`}
                onClick={() => void answer(option)}
              >
                <MathText text={option}/>
              </button>
            ))}
          </div>
          <button
            type="button"
            className="btn-quiet mt-4 px-0 text-sm"
            onClick={() => void answer(undefined, !response?.markedForReview)}
          >
            <Flag className="h-4 w-4" aria-hidden />
            {response?.markedForReview ? t("mock.unmark") : t("mock.mark")}
          </button>
        </article>
        {error && <p className="text-sm text-[#A3392F]">{error}</p>}
        <div className="flex flex-wrap justify-between gap-2">
          <button
            type="button"
            className="btn-secondary"
            disabled={!position}
            onClick={() => setPosition(position - 1)}
          >
            {t("mock.previous")}
          </button>
          {position < exam.questions.length - 1 ? (
            <button type="button" className="btn-primary" onClick={() => setPosition(position + 1)}>
              {t("mock.next")}
            </button>
          ) : (
            <button
              type="button"
              className="btn-primary"
              disabled={submitting}
              onClick={() => {
                if (window.confirm(t("mock.confirmSubmit"))) void submit();
              }}
            >
              {submitting && <Loader2 className="h-4 w-4 motion-safe:animate-spin" aria-hidden />}
              {t("mock.submit")}
            </button>
          )}
        </div>
        {saving && <span className="text-xs text-[#65685c]">{t("mock.saving")}</span>}
      </section>
    );
  }

  const difficultyLabel =
    config.difficulty === "EASY" ? t("mock.easy") : config.difficulty === "HARD" ? t("mock.hard") : t("mock.medium");
  const perQuestion = Math.round((config.durationMinutes / config.questionCount) * 10) / 10;

  const chipGroup = <T extends number>(
    label: string,
    icon: ReactNode,
    options: Array<{ value: T; label: string }>,
    value: T,
    onChange: (v: T) => void,
  ) => (
    <fieldset>
      <legend className="flex items-center gap-2 text-sm font-semibold text-[#2a2d24]">
        <span className="flex h-7 w-7 items-center justify-center rounded-full bg-[#eef0e4] text-[#3c4f3a]">{icon}</span>
        {label}
      </legend>
      <div className="mt-3 grid grid-cols-4 gap-1 rounded-full border border-[#e3dfd2] bg-white/70 p-1" role="radiogroup" aria-label={label}>
        {options.map((option) => (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={value === option.value}
            onClick={() => onChange(option.value)}
            className={`min-h-11 rounded-full px-2 py-2 text-sm font-semibold tabular-nums transition motion-safe:active:scale-[.97] ${
              value === option.value
                ? "bg-[#3c4f3a] text-white shadow-md"
                : "text-[#65685c] hover:bg-[#eef0e4] hover:text-[#2a2d24]"
            }`}
          >
            {option.label}
          </button>
        ))}
      </div>
    </fieldset>
  );

  return (
    <section className="space-y-6">
      <div>
        <h2 className="text-2xl font-semibold">{t("mock.title")}</h2>
        <p className="mt-1 max-w-xl text-sm leading-relaxed text-[#65685c]">{t("mock.setupCopy")}</p>
      </div>

      <div className="glass-card space-y-7 p-5 sm:p-7">
        {/* Subject */}
        <fieldset>
          <legend className="flex items-center gap-2 text-sm font-semibold text-[#2a2d24]">
            <span className="flex h-7 w-7 items-center justify-center rounded-full bg-[#eef0e4] text-[#3c4f3a]">
              <BookOpen className="h-4 w-4" aria-hidden />
            </span>
            {t("mock.subject")}
          </legend>
          {subjects.length === 0 ? (
            <p className="mt-3 rounded-2xl border border-dashed border-[#ccd2b8] bg-[#eef0e4]/50 p-4 text-sm text-[#65685c]">
              {t("mock.noSubjects")}
            </p>
          ) : (
            <div
              className="mt-3 grid max-h-72 gap-2.5 overflow-y-auto pr-1 sm:grid-cols-2"
              role="radiogroup"
              aria-label={t("mock.subject")}
            >
              {subjects.map((subject) => {
                const selected = subject.id === subjectId;
                const count = subject.topics?.length ?? subject._count?.topics ?? 0;
                return (
                  <button
                    key={subject.id}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    onClick={() => {
                      setSubjectId(subject.id);
                      setTopicIds([]);
                    }}
                    className={`flex min-h-14 items-center gap-3 rounded-2xl border p-3.5 text-left transition motion-safe:active:scale-[.99] ${
                      selected
                        ? "border-[#3c4f3a] bg-[#eef0e4] shadow-md ring-1 ring-[#3c4f3a]"
                        : "border-[#e3dfd2] bg-white/70 hover:-translate-y-0.5 hover:border-[#ccd2b8] hover:shadow-md"
                    }`}
                  >
                    <span
                      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${
                        selected ? "bg-[#3c4f3a] text-white" : "bg-[#eef0e4] text-[#4e6242]"
                      }`}
                    >
                      <BookOpen className="h-4.5 w-4.5" aria-hidden />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-semibold text-[#2a2d24]">{subject.name}</span>
                      <span className="text-xs text-[#65685c]">{t("mock.topicsCount", { count })}</span>
                    </span>
                    {selected && (
                      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#3c4f3a] text-white">
                        <Check className="h-3.5 w-3.5" aria-hidden />
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </fieldset>

        {/* Questions + duration */}
        <div className="grid gap-6 sm:grid-cols-2">
          {chipGroup(
            t("mock.questions"),
            <ListChecks className="h-4 w-4" aria-hidden />,
            [5, 10, 15, 20].map((v) => ({ value: v as 5 | 10 | 15 | 20, label: String(v) })),
            config.questionCount,
            (v) => setConfig({ ...config, questionCount: v }),
          )}
          {chipGroup(
            t("mock.duration"),
            <Timer className="h-4 w-4" aria-hidden />,
            [15, 30, 45, 60].map((v) => ({
              value: v as 15 | 30 | 45 | 60,
              label: t("mock.minutes", { count: v }),
            })),
            config.durationMinutes,
            (v) => setConfig({ ...config, durationMinutes: v }),
          )}
        </div>

        {/* Difficulty */}
        <fieldset>
          <legend className="flex items-center gap-2 text-sm font-semibold text-[#2a2d24]">
            <span className="flex h-7 w-7 items-center justify-center rounded-full bg-[#eef0e4] text-[#3c4f3a]">
              <Gauge className="h-4 w-4" aria-hidden />
            </span>
            {t("mock.difficulty")}
          </legend>
          <div className="mt-3 grid grid-cols-3 gap-2.5" role="radiogroup" aria-label={t("mock.difficulty")}>
            {(
              [
                { id: "EASY", label: t("mock.easy"), desc: t("mock.easyDesc"), bars: 1 },
                { id: "MEDIUM", label: t("mock.medium"), desc: t("mock.mediumDesc"), bars: 2 },
                { id: "HARD", label: t("mock.hard"), desc: t("mock.hardDesc"), bars: 3 },
              ] as const
            ).map((option) => {
              const selected = config.difficulty === option.id;
              return (
                <button
                  key={option.id}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => setConfig({ ...config, difficulty: option.id })}
                  className={`min-h-14 rounded-2xl border p-3 text-left transition motion-safe:active:scale-[.99] sm:p-4 ${
                    selected
                      ? "border-[#3c4f3a] bg-[#eef0e4] shadow-md ring-1 ring-[#3c4f3a]"
                      : "border-[#e3dfd2] bg-white/70 hover:-translate-y-0.5 hover:border-[#ccd2b8] hover:shadow-md"
                  }`}
                >
                  <span className="flex items-end gap-1" aria-hidden>
                    {[1, 2, 3].map((bar) => (
                      <span
                        key={bar}
                        className={`w-1.5 rounded-full ${bar <= option.bars ? "bg-[#4e6242]" : "bg-[#dde0cd]"}`}
                        style={{ height: `${6 + bar * 4}px` }}
                      />
                    ))}
                  </span>
                  <span className="mt-2 block font-semibold text-[#2a2d24]">{option.label}</span>
                  <span className="mt-0.5 block text-xs leading-snug text-[#65685c]">{option.desc}</span>
                </button>
              );
            })}
          </div>
        </fieldset>

        {/* Topics */}
        {selectedSubject && topics.length > 0 && (
          <fieldset>
            <legend className="flex items-center gap-2 text-sm font-semibold text-[#2a2d24]">
              <span className="flex h-7 w-7 items-center justify-center rounded-full bg-[#eef0e4] text-[#3c4f3a]">
                <Layers className="h-4 w-4" aria-hidden />
              </span>
              {t("mock.topics")}
              {topicIds.length > 0 && (
                <span className="rounded-full bg-[#eef0e4] px-2 py-0.5 text-xs font-semibold text-[#3c4f3a]">
                  {t("mock.selectedTopics", { count: topicIds.length })}
                </span>
              )}
            </legend>
            <p className="mt-1.5 text-xs text-[#65685c]">{t("mock.topicsHint")}</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                aria-pressed={!topicIds.length}
                onClick={() => setTopicIds([])}
                className={`inline-flex min-h-11 items-center gap-1.5 rounded-full border px-3.5 py-2 text-sm font-semibold transition motion-safe:active:scale-[.97] ${
                  !topicIds.length
                    ? "border-[#3c4f3a] bg-[#3c4f3a] text-white shadow-md"
                    : "border-[#e3dfd2] bg-white/70 text-[#65685c] hover:border-[#ccd2b8] hover:text-[#2a2d24]"
                }`}
              >
                {!topicIds.length && <Check className="h-3.5 w-3.5" aria-hidden />}
                {t("mock.allTopics")}
              </button>
              {topics.map((topic) => {
                const selected = topicIds.includes(topic.id);
                return (
                  <button
                    key={topic.id}
                    type="button"
                    aria-pressed={selected}
                    onClick={() =>
                      setTopicIds(
                        selected ? topicIds.filter((id) => id !== topic.id) : [...topicIds, topic.id],
                      )
                    }
                    className={`inline-flex min-h-11 items-center gap-1.5 rounded-full border px-3.5 py-2 text-sm font-medium transition motion-safe:active:scale-[.97] ${
                      selected
                        ? "border-[#3c4f3a] bg-[#eef0e4] text-[#2e4034] shadow-sm ring-1 ring-[#3c4f3a]"
                        : "border-[#e3dfd2] bg-white/70 text-[#65685c] hover:border-[#ccd2b8] hover:text-[#2a2d24]"
                    }`}
                  >
                    {selected && <Check className="h-3.5 w-3.5" aria-hidden />}
                    {topic.title}
                  </button>
                );
              })}
            </div>
          </fieldset>
        )}

        {/* Live summary + start */}
        <div className="continue-card flex flex-wrap items-center justify-between gap-3 p-5 text-[#f4f1e6]">
          <div className="min-w-0">
            <p className="font-serif text-lg leading-snug">
              {selectedSubject
                ? `${selectedSubject.name} · ${t("mock.summary", {
                    questions: config.questionCount,
                    minutes: config.durationMinutes,
                    difficulty: difficultyLabel,
                  })}`
                : t("mock.summary", {
                    questions: config.questionCount,
                    minutes: config.durationMinutes,
                    difficulty: difficultyLabel,
                  })}
            </p>
            <p className="mt-1 text-sm text-[#d8dfc9]">
              {t("mock.perQuestion", { count: perQuestion })}
              {topicIds.length > 0 ? ` · ${t("mock.selectedTopics", { count: topicIds.length })}` : ` · ${t("mock.allTopics")}`}
            </p>
          </div>
          <Sparkles className="h-6 w-6 shrink-0 text-[#c9d4bb]" aria-hidden />
        </div>

        <div>
          <button
            type="button"
            className="btn-primary min-h-14 w-full text-base disabled:cursor-not-allowed"
            disabled={!subjectId || loading}
            onClick={() => void start()}
          >
            {loading ? (
              <Loader2 className="h-5 w-5 motion-safe:animate-spin" aria-hidden />
            ) : (
              <Play className="h-5 w-5" aria-hidden />
            )}
            {loading ? t("mock.starting") : t("mock.start")}
          </button>
          {!subjectId && (
            <p className="mt-2 text-center text-sm text-[#65685c]" role="status">
              {t("mock.startHint")}
            </p>
          )}
        </div>
      </div>

      {error && <p className="text-sm text-[#A3392F]">{error}</p>}

      {/* Previous exams */}
      <div>
        <h3 className="font-semibold text-[#2a2d24]">{t("mock.history")}</h3>
        {historyLoading ? (
          <div className="mt-3 space-y-2" aria-busy="true">
            {[0, 1].map((i) => (
              <div key={i} className="h-16 animate-pulse rounded-3xl bg-[#eef0e4]/70" />
            ))}
          </div>
        ) : history.length ? (
          <div className="mt-3 space-y-2.5">
            {history.map((item) => {
              const done = item.status === "SUBMITTED";
              return (
                <button
                  key={item.id}
                  type="button"
                  className="glass-card flex w-full items-center gap-3 p-4 text-left transition hover:-translate-y-0.5 hover:shadow-lg"
                  onClick={async () => {
                    const loaded = await api.getMockExam(item.id);
                    if (loaded.status === "SUBMITTED") setResult(loaded as MockExamResult);
                    else {
                      const active = loaded as MockExamActive;
                      const responses = active.responses ?? [];
                      setExam({ ...active, responses });
                      const next = active.questions.findIndex(
                        (q) => !responses.some((r) => r.questionId === q.id && r.selectedAnswer),
                      );
                      setPosition(next < 0 ? 0 : next);
                    }
                  }}
                >
                  <span
                    className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-sm font-bold tabular-nums ${
                      done ? "bg-[#eef0e4] text-[#3c4f3a]" : "bg-[#f3ecd8] text-[#7a5a1c]"
                    }`}
                  >
                    {done ? `${item.score ?? "—"}%` : <Clock3 className="h-5 w-5" aria-hidden />}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium text-[#2a2d24]">{item.subject.name}</span>
                    <span className="text-xs text-[#65685c]">
                      {new Date(item.createdAt).toLocaleDateString()} ·{" "}
                      {done ? t("mock.viewResult") : t("mock.inProgress")}
                    </span>
                  </span>
                  <span
                    className={`hidden shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold sm:inline-flex ${
                      done ? "bg-[#eef0e4] text-[#3c4f3a]" : "bg-[#f3ecd8] text-[#7a5a1c]"
                    }`}
                  >
                    {done ? t("mock.results") : t("mock.resume")}
                  </span>
                  <ChevronRight className="h-5 w-5 shrink-0 text-[#65685c]" aria-hidden />
                </button>
              );
            })}
          </div>
        ) : (
          <div className="glass-card mt-3 p-6 text-center text-sm text-[#65685c]">{t("mock.noHistory")}</div>
        )}
      </div>
    </section>
  );
}
