import { useState } from "react";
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

const TOPICS = [
  "Fractions",
  "C Pointers",
  "Python Loops",
  "Data Structures & Algorithms",
];

interface QuizPanelProps {
  onAttemptCompleted: () => void;
}

export function QuizPanel({ onAttemptCompleted }: QuizPanelProps) {
  const { t, i18n } = useTranslation();
  const lang = (i18n.language === "bn" ? "bn" : "en") as "en" | "bn";

  const [topic, setTopic] = useState("Fractions");
  const [question, setQuestion] = useState<NextQuestionResponse | null>(null);
  const [showHints, setShowHints] = useState(false);
  const [studentAnswer, setStudentAnswer] = useState("");
  const [studentReasoning, setStudentReasoning] = useState("");
  const [result, setResult] = useState<SubmitAttemptResponse | null>(null);
  const [loadingQuestion, setLoadingQuestion] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function loadNextQuestion(selectedTopic = topic) {
    setLoadingQuestion(true);
    setError(null);
    setResult(null);
    setStudentAnswer("");
    setStudentReasoning("");
    setShowHints(false);

    try {
      const data = await api.getNextQuestion(selectedTopic, lang);
      setQuestion(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load question");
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
      setError(err instanceof Error ? err.message : "Failed to submit answer");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Topic Selector & Load Button */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
        <div className="flex flex-col sm:flex-row sm:items-end gap-4 justify-between">
          <div className="flex-1">
            <label className="block text-xs font-semibold uppercase tracking-wide text-slate-500 mb-2">
              {t("quiz.selectTopic")}
            </label>
            <div className="flex flex-wrap gap-2">
              {TOPICS.map((item) => (
                <button
                  key={item}
                  type="button"
                  onClick={() => setTopic(item)}
                  className={`rounded-lg px-3 py-1.5 text-sm font-medium border transition ${
                    topic === item
                      ? "border-indigo-600 bg-indigo-50 text-indigo-700"
                      : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                  }`}
                >
                  {item}
                </button>
              ))}
            </div>
          </div>

          <button
            type="button"
            disabled={loadingQuestion}
            onClick={() => loadNextQuestion(topic)}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50 transition"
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
        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold ${
                question.isTargeted
                  ? "bg-amber-50 text-amber-800 border border-amber-200"
                  : "bg-slate-100 text-slate-700"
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
                className="inline-flex items-center gap-1.5 text-xs font-medium text-indigo-600 hover:text-indigo-800"
              >
                <Lightbulb className="h-3.5 w-3.5" />
                {showHints ? t("quiz.hideHints") : t("quiz.showHints")}
              </button>
            )}
          </div>

          <h2 className="text-lg sm:text-xl font-semibold text-slate-900 leading-relaxed">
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
            <details className="rounded-xl bg-slate-50 border border-slate-200 px-4 py-2.5 text-xs text-slate-600">
              <summary className="cursor-pointer font-medium text-slate-700">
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
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                {t("quiz.yourAnswer")}
              </label>
              <input
                type="text"
                required
                disabled={Boolean(result)}
                value={studentAnswer}
                onChange={(e) => setStudentAnswer(e.target.value)}
                placeholder={t("quiz.answerPlaceholder")}
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 disabled:bg-slate-50"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                {t("quiz.yourReasoning")}
              </label>
              <textarea
                required
                rows={3}
                disabled={Boolean(result)}
                value={studentReasoning}
                onChange={(e) => setStudentReasoning(e.target.value)}
                placeholder={t("quiz.reasoningPlaceholder")}
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 disabled:bg-slate-50"
              />
            </div>

            {!result && (
              <button
                type="submit"
                disabled={submitting}
                className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50 transition"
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
                <span className="font-semibold text-sm text-slate-900">
                  {result.evaluation.isCorrect ? t("quiz.correct") : t("quiz.incorrect")} •{" "}
                  {result.evaluation.reasoningValid
                    ? t("quiz.reasoningValid")
                    : t("quiz.reasoningInvalid")}
                </span>
              </div>

              <p className="text-sm text-slate-800 leading-relaxed">
                {result.evaluation.feedback}
              </p>

              {result.misconception && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-white/80 border border-slate-200 px-3.5 py-2.5 text-xs">
                  <span className="font-medium text-slate-700">
                    {t("quiz.masteryProgress")}:{" "}
                    <code className="font-mono text-indigo-700">
                      {result.misconception.misconceptionKey}
                    </code>
                  </span>
                  <span
                    className={`rounded-full px-2.5 py-0.5 font-semibold ${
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
                onClick={() => loadNextQuestion(topic)}
                className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 transition"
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
