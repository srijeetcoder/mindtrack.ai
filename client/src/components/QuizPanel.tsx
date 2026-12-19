import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Lightbulb,
  Loader2,
  Target,
} from "lucide-react";
import {
  api,
  type NextQuestionResponse,
  type SubmitAttemptResponse,
} from "../lib/api";

interface QuizPanelProps {
  onAttemptCompleted: () => void;
  subjectId?: string;
  topics?: Array<{ id: string; title: string }>;
  onAddTopics?: () => void;
}

export function QuizPanel({ subjectId, onAttemptCompleted, topics = [], onAddTopics }: QuizPanelProps) {
  const { t, i18n } = useTranslation();
  const lang = (i18n.language === "bn" ? "bn" : "en") as "en" | "bn";

  const [topicId, setTopicId] = useState("");
  const [question, setQuestion] = useState<NextQuestionResponse | null>(null);
  const [showHints, setShowHints] = useState(false);
  const [studentAnswer, setStudentAnswer] = useState("");
  const [studentReasoning, setStudentReasoning] = useState("");
  const [result, setResult] = useState<SubmitAttemptResponse | null>(null);
  const [loadingQuestion, setLoadingQuestion] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const topicSignature = topics.map((item) => `${item.id}:${item.title}`).join("|");

  useEffect(() => {
    const current = topics.find((item) => item.id === topicId);
    const nextTopicId = current?.id ?? topics[0]?.id ?? "";
    setTopicId(nextTopicId);
    setQuestion(null);
    setResult(null);
    setError(null);
    setStudentAnswer("");
    setStudentReasoning("");
    setShowHints(false);
  }, [subjectId, topicSignature]);

  useEffect(() => {
    setQuestion(null);
    setResult(null);
    setError(null);
    setStudentAnswer("");
    setStudentReasoning("");
    setShowHints(false);
  }, [lang]);

  function selectTopic(nextTopicId: string) {
    setTopicId(nextTopicId);
    setQuestion(null);
    setResult(null);
    setError(null);
    setStudentAnswer("");
    setStudentReasoning("");
    setShowHints(false);
  }

  async function loadNextQuestion(selectedTopicId = topicId) {
    const selectedTopic = topics.find((item) => item.id === selectedTopicId);
    if (!subjectId || !selectedTopic) {
      setError(t("quiz.selectTopic"));
      return;
    }
    setLoadingQuestion(true);
    setError(null);
    setResult(null);
    setStudentAnswer("");
    setStudentReasoning("");
    setShowHints(false);

    try {
      const data = await api.getNextQuestion({
        subjectId,
        topicId: selectedTopic.id,
        language: lang,
      });
      setQuestion(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("quiz.loadError"));
    } finally {
      setLoadingQuestion(false);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!question) return;
    setSubmitting(true);
    setError(null);

    try {
      const res = await api.submitAttempt({
        questionId: question.questionId,
        studentAnswer,
        studentReasoning,
        language: lang,
      });
      setResult(res);
      onAttemptCompleted();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("quiz.submitError"));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Topic Selector & Load Button */}
      <div className="rounded-2xl border border-border bg-white p-5 shadow-sm">
        <div className="flex flex-col sm:flex-row sm:items-end gap-4 justify-between">
          <div className="flex-1">
            <label className="block text-xs font-semibold uppercase tracking-wide text-[#747C76] mb-2">
              {t("quiz.selectTopic")}
            </label>
            <div className="flex flex-wrap gap-2">
              {topics.length === 0 ? (
                <div className="flex flex-wrap items-center gap-3"><p className="text-sm text-[#747C76]">{t("quiz.noTopics")}</p>{onAddTopics && <button type="button" onClick={onAddTopics} className="min-h-11 rounded-xl border border-[#315B4C] px-3 text-xs font-semibold text-[#315B4C] hover:bg-[#EEF4EF] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#315B4C] focus-visible:ring-offset-2">{t("quiz.addTopics")}</button>}</div>
              ) : topics.map((item) => (
                <button
                  key={item.id}
                  type="button"
            onClick={() => selectTopic(item.id)}
                  className={`rounded-lg px-3 py-1.5 text-sm font-medium border transition ${
                    topicId === item.id
                      ? "border-[#315B4C] bg-[#EEF4EF] text-[#315B4C]"
                   : "border-[#E6E5DE] bg-white text-[#747C76] hover:bg-[#F5F4EF]"
                  }`}
                >
                  {item.title}
                </button>
              ))}
            </div>
          </div>

            <button
              type="button"
              disabled={loadingQuestion || !subjectId || !topicId}
            onClick={() => void loadNextQuestion()}
            aria-busy={loadingQuestion}
            className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#315B4C] px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-[#26493D] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#315B4C] focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto"
          >
            {loadingQuestion && <Loader2 className="h-4 w-4 animate-spin" />}
            {t("quiz.getQuestion")}
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          {error}
        </div>
      )}

      {/* Active Question Card */}
      {question && (
        <div className="rounded-2xl border border-border bg-white p-6 shadow-sm space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold ${
                question.isTargeted
                  ? "bg-amber-50 text-amber-800 border border-amber-200"
                  : "bg-secondary/10 text-secondary-text border border-border"
              }`}
            >
              <Target className="h-3.5 w-3.5" />
              {question.isTargeted
                ? `${t("quiz.targetedBadge")}${
                    question.targetMisconceptionKey
                      ? ` • ${question.targetMisconceptionKey}`
                      : ""
                  }`
                : t("quiz.foundationalBadge")}
            </span>

            {question.hints.length > 0 && (
              <button
                type="button"
                onClick={() => setShowHints((prev) => !prev)}
               className="inline-flex min-h-11 items-center gap-1.5 text-xs font-medium text-[#315B4C] transition hover:text-[#26493D] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#315B4C] focus-visible:ring-offset-2"
              >
                <Lightbulb className="h-3.5 w-3.5" />
                {showHints ? t("quiz.hideHints") : t("quiz.showHints")}
              </button>
            )}
          </div>

          <h2 className="text-lg sm:text-xl font-semibold text-primary-text leading-relaxed">
            {question.questionText}
          </h2>

          {showHints && question.hints.length > 0 && (
            <ul className="rounded-xl bg-amber-50/70 border border-amber-200 px-4 py-3 text-xs text-amber-900 space-y-1 list-disc list-inside">
              {question.hints.map((hint, idx) => (
                <li key={idx}>{hint}</li>
              ))}
            </ul>
          )}

          {question.briefingUsed && (
            <details className="rounded-xl bg-secondary/5 border border-border px-4 py-2.5 text-xs text-secondary-text">
              <summary className="cursor-pointer font-medium text-secondary-text hover:text-primary-text">
                {t("quiz.briefingLabel")}
              </summary>
              <p className="mt-2 whitespace-pre-wrap leading-relaxed">
                {question.briefingUsed}
              </p>
            </details>
          )}

          {/* Answer + Reasoning Form */}
          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-primary-text mb-1.5">
                {t("quiz.yourAnswer")}
              </label>
              <input
                type="text"
                required
                disabled={Boolean(result)}
                value={studentAnswer}
                onChange={(e) => setStudentAnswer(e.target.value)}
                placeholder={t("quiz.answerPlaceholder")}
                className="w-full rounded-xl border border-border px-3.5 py-2.5 text-sm focus:border-primary-accent focus:outline-none focus:ring-2 focus:ring-primary-accent/20 disabled:bg-secondary"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-primary-text mb-1.5">
                {t("quiz.yourReasoning")}
              </label>
              <textarea
                required
                rows={3}
                disabled={Boolean(result)}
                value={studentReasoning}
                onChange={(e) => setStudentReasoning(e.target.value)}
                placeholder={t("quiz.reasoningPlaceholder")}
                className="w-full rounded-xl border border-border px-3.5 py-2.5 text-sm focus:border-primary-accent focus:outline-none focus:ring-2 focus:ring-primary-accent/20 disabled:bg-secondary"
              />
            </div>

            {!result && (
              <button
                type="submit"
                disabled={submitting}
                className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#315B4C] px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-[#26493D] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#315B4C] focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
                {submitting ? t("quiz.submitting") : t("quiz.submitBtn")}
              </button>
            )}
          </form>

          {/* Evaluation Result */}
          {result && (
            <div
              className={`rounded-xl border p-5 space-y-3 ${
                result.evaluation.isCorrect && result.evaluation.reasoningValid
                  ? "border-emerald-200 bg-emerald-50/70"
                  : "border-rose-200 bg-rose-50/70"
              }`}
            >
              <div className="flex flex-wrap items-center gap-2">
                {result.evaluation.isCorrect && result.evaluation.reasoningValid ? (
                  <CheckCircle2 className="h-5 w-5 text-emerald-600" />
                ) : (
                  <AlertTriangle className="h-5 w-5 text-rose-600" />
                )}
                <span className="font-semibold text-sm text-primary-text">
                  {result.evaluation.isCorrect ? t("quiz.correct") : t("quiz.incorrect")} •{" "}
                  {result.evaluation.reasoningValid
                    ? t("quiz.reasoningValid")
                    : t("quiz.reasoningInvalid")}
                </span>
              </div>

              <p className="text-sm text-primary-text leading-relaxed">
                {result.evaluation.feedback}
              </p>

              {result.misconception && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-surface/80 border border-border px-3.5 py-2.5 text-xs">
                  <span className="font-medium text-secondary-text">
                    {t("quiz.masteryProgress")}:{" "}
                    <code className="font-mono text-primary-accent">
                      {result.misconception.misconceptionKey}
                    </code>
                  </span>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                      result.misconception.status === "MASTERED"
                        ? "bg-emerald-100 text-emerald-800"
                        : result.misconception.status === "REINFORCING"
                          ? "bg-amber-100 text-amber-800"
                          : "bg-rose-100 text-rose-800"
                    }`}
                  >
                    {t(`status.${result.misconception.status}`)}
                  </span>
                </div>
              )}

              <button
                type="button"
                onClick={() => void loadNextQuestion()}
                className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#315B4C] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#26493D] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#315B4C] focus-visible:ring-offset-2"
              >
                {t("quiz.nextQuestionBtn")}
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
