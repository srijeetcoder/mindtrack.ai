import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Languages,
  Lightbulb,
  Loader2,
  Target,
} from "lucide-react";
import { api, type NextQuestionResponse, type SubmitAttemptResponse } from "../lib/api";
import { asLanguage } from "../lib/format";
import { TeachBackCard } from "./TeachBackCard";
import { VideoSuggestions } from "./VideoSuggestions";

interface QuizPanelProps {
  onAttemptCompleted: () => void;
  subjectId?: string;
  subjectName?: string;
  topics?: Array<{ id: string; title: string }>;
  onAddTopics?: () => void;
}

export function QuizPanel({ subjectId, subjectName, onAttemptCompleted, topics = [], onAddTopics }: QuizPanelProps) {
  const { t, i18n } = useTranslation();
  const lang = asLanguage(i18n.language);

  const [topicId, setTopicId] = useState("");
  const [question, setQuestion] = useState<NextQuestionResponse | null>(null);
  const [showHints, setShowHints] = useState(false);
  const [showOriginalBriefing, setShowOriginalBriefing] = useState(false);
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
    setShowOriginalBriefing(false);
  }, [subjectId, topicSignature]);

  useEffect(() => {
    setQuestion(null);
    setResult(null);
    setError(null);
    setStudentAnswer("");
    setStudentReasoning("");
    setShowHints(false);
    setShowOriginalBriefing(false);
  }, [lang]);

  function selectTopic(nextTopicId: string) {
    setTopicId(nextTopicId);
    setQuestion(null);
    setResult(null);
    setError(null);
    setStudentAnswer("");
    setStudentReasoning("");
    setShowHints(false);
    setShowOriginalBriefing(false);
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
    setShowOriginalBriefing(false);

    try {
      const data = await api.getNextQuestion({
        subjectId,
        topicId: selectedTopic.id,
        language: lang,
      });
      setQuestion(data);
    } catch {
      setError(t("quiz.loadError"));
    } finally {
      setLoadingQuestion(false);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!question || submitting) return;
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
      setShowOriginalBriefing(false);
      onAttemptCompleted();
    } catch {
      setError(t("quiz.submitError"));
    } finally {
      setSubmitting(false);
    }
  }

  const briefingFailed = lang === "bn" && Boolean(question?.briefingTranslationFailed);
  const showVideos = Boolean(result?.misconception && result.misconception.status !== "MASTERED");

  return (
    <div className="space-y-5">
      {/* Topic Selector & Load Button */}
      <div className="rounded-[22px] border border-[#E6E5DE] bg-white p-5 shadow-[0_10px_28px_rgba(37,43,41,.04)]">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
          <div className="min-w-0 flex-1">
            <span className="mb-2 block text-xs font-semibold uppercase tracking-wide text-[#747C76]">
              {t("quiz.selectTopic")}
            </span>
            <div className="flex flex-wrap gap-2">
              {topics.length === 0 ? (
                <div className="flex flex-wrap items-center gap-3">
                  <p className="text-sm text-[#747C76]">{t("quiz.noTopics")}</p>
                  {onAddTopics && (
                    <button type="button" onClick={onAddTopics} className="btn-secondary min-h-10 px-3 text-xs">
                      {t("quiz.addTopics")}
                    </button>
                  )}
                </div>
              ) : (
                topics.map((item) => {
                  const selected = topicId === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => selectTopic(item.id)}
                      aria-pressed={selected}
                      className={`min-h-10 rounded-xl border px-3.5 py-2 text-sm font-medium transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#315B4C] focus-visible:ring-offset-2 ${
                        selected
                          ? "border-[#315B4C] bg-[#EEF5F1] text-[#315B4C] shadow-[0_0_0_3px_#DCE7DE]"
                          : "border-[#E6E5DE] bg-white text-[#747C76] hover:border-[#C8D9CF] hover:bg-[#FFFDF6] hover:text-[#252B29]"
                      }`}
                    >
                      {item.title}
                    </button>
                  );
                })
              )}
            </div>
          </div>

          <button
            type="button"
            disabled={loadingQuestion || !subjectId || !topicId}
            onClick={() => void loadNextQuestion()}
            aria-busy={loadingQuestion}
            className="btn-primary min-h-11 w-full px-5 py-2.5 text-sm sm:w-auto"
          >
            {loadingQuestion && <Loader2 className="h-4 w-4 animate-spin" />}
            {loadingQuestion ? t("common.loadingShort") : t("quiz.getQuestion")}
          </button>
        </div>
      </div>

      {error && (
        <div role="alert" className="alert-error px-4 py-3 text-sm">
          {error}
        </div>
      )}

      {/* Active Question Card */}
      {question && (
        <div className={showVideos ? "grid items-start gap-5 xl:grid-cols-[minmax(0,2fr)_minmax(280px,340px)]" : undefined}>
        <div className="min-w-0 space-y-5 rounded-[22px] border border-[#E6E5DE] bg-white p-5 shadow-[0_10px_28px_rgba(37,43,41,.04)] sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold ${
                question.isTargeted
                  ? "border border-[#EAD9AD] bg-[#FFF4D8] text-[#7A5A1C]"
                  : "border border-[#D9E4DD] bg-[#EEF5F1] text-[#315B4C]"
              }`}
            >
              <Target className="h-3.5 w-3.5" strokeWidth={1.9} />
              {question.isTargeted
                ? `${t("quiz.targetedBadge")}${question.targetMisconceptionKey ? ` • ${question.targetMisconceptionKey}` : ""}`
                : t("quiz.foundationalBadge")}
            </span>

            {question.hints.length > 0 && (
              <button
                type="button"
                onClick={() => setShowHints((prev) => !prev)}
                aria-expanded={showHints}
                className="btn-quiet min-h-11 px-2.5 text-xs"
              >
                <Lightbulb className="h-3.5 w-3.5" strokeWidth={1.9} />
                {showHints ? t("quiz.hideHints") : t("quiz.showHints")}
              </button>
            )}
          </div>

          <h2 className="text-lg font-semibold leading-relaxed text-[#252B29] sm:text-xl">
            {question.questionText}
          </h2>

          {showHints && question.hints.length > 0 && (
            <ul className="list-inside list-disc space-y-1 rounded-2xl border border-[#EAD9AD] bg-[#FFF8E6] px-4 py-3 text-xs leading-relaxed text-[#6B4A12]">
              {question.hints.map((hint, idx) => (
                <li key={idx}>{hint}</li>
              ))}
            </ul>
          )}

          {question.briefingUsed && (
            <div className="rounded-2xl border border-[#E6E5DE] bg-[#FFFDF6] px-4 py-3 text-xs text-[#4E5B55]">
              <details>
                <summary className="cursor-pointer font-semibold text-[#252B29] hover:text-[#315B4C]">
                  {t("quiz.briefingLabel")}
                </summary>
                <div className="mt-2">
                  {briefingFailed ? (
                    <div className="space-y-1.5">
                      <p className="inline-flex flex-wrap items-center gap-2 text-[11px] font-semibold text-[#7A5A1C]">
                        <Languages className="h-3.5 w-3.5" strokeWidth={1.9} />
                        <span className="rounded-md bg-[#FFF8E6] px-2 py-0.5">{t("common.translationUnavailable")}</span>
                        <button
                          type="button"
                          onClick={() => setShowOriginalBriefing((value) => !value)}
                          className="btn-quiet min-h-8 px-2 py-1 text-[11px]"
                        >
                          {showOriginalBriefing ? t("common.hideOriginal") : t("common.viewOriginal")}
                        </button>
                      </p>
                      {showOriginalBriefing && (
                        <div lang="en" className="rounded-xl border border-[#E6E5DE] bg-white p-3 text-[11px]">
                          <p className="mb-1 text-[10px] font-bold uppercase tracking-wide text-[#747C76]">{t("history.originalTextLabel")}</p>
                          <p className="whitespace-pre-wrap">{question.originalBriefingUsed}</p>
                        </div>
                      )}
                    </div>
                  ) : (
                    <>
                      <p className="whitespace-pre-wrap leading-relaxed">{question.briefingUsed}</p>
                      {lang === "bn" && question.originalBriefingUsed && question.originalBriefingUsed !== question.briefingUsed && (
                        <div className="mt-2">
                          <button
                            type="button"
                            onClick={() => setShowOriginalBriefing((value) => !value)}
                            className="btn-quiet min-h-8 px-2 py-1 text-[11px]"
                          >
                            {showOriginalBriefing ? t("common.hideOriginal") : t("common.viewOriginal")}
                          </button>
                          {showOriginalBriefing && (
                            <div lang="en" className="mt-1.5 rounded-xl border border-[#E6E5DE] bg-white p-3 text-[11px]">
                              <p className="mb-1 text-[10px] font-bold uppercase tracking-wide text-[#747C76]">{t("history.originalTextLabel")}</p>
                              <p className="whitespace-pre-wrap">{question.originalBriefingUsed}</p>
                            </div>
                          )}
                        </div>
                      )}
                    </>
                  )}
                </div>
              </details>
            </div>
          )}

          {/* Answer + Reasoning Form */}
          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label htmlFor="quiz-answer" className="mb-1.5 block text-xs font-semibold text-[#252B29]">
                {t("quiz.yourAnswer")}
              </label>
              <input
                id="quiz-answer"
                type="text"
                required
                disabled={Boolean(result)}
                value={studentAnswer}
                onChange={(e) => setStudentAnswer(e.target.value)}
                placeholder={t("quiz.answerPlaceholder")}
                className="input-field min-h-11 w-full px-3.5 py-2.5 text-sm disabled:bg-[#F5F4EF] disabled:text-[#747C76]"
              />
            </div>

            <div>
              <label htmlFor="quiz-reasoning" className="mb-1.5 block text-xs font-semibold text-[#252B29]">
                {t("quiz.yourReasoning")}
              </label>
              <textarea
                id="quiz-reasoning"
                required
                rows={3}
                disabled={Boolean(result)}
                value={studentReasoning}
                onChange={(e) => setStudentReasoning(e.target.value)}
                placeholder={t("quiz.reasoningPlaceholder")}
                className="input-field w-full px-3.5 py-2.5 text-sm disabled:bg-[#F5F4EF] disabled:text-[#747C76]"
              />
            </div>

            {!result && (
              <button
                type="submit"
                disabled={submitting}
                aria-busy={submitting}
                className="btn-primary min-h-11 px-5 py-2.5 text-sm"
              >
                {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
                {submitting ? t("quiz.submitting") : t("quiz.submitBtn")}
              </button>
            )}
          </form>

          {/* Evaluation Result */}
          {result && (
            <div
              className={`space-y-3 rounded-2xl border p-5 ${
                result.evaluation.isCorrect && result.evaluation.reasoningValid
                  ? "border-[#C9DED4] bg-[#EEF6F1]/80"
                  : "border-[#E7C4C4] bg-[#FBEEEE]/70"
              }`}
            >
              <div className="flex flex-wrap items-center gap-2">
                {result.evaluation.isCorrect && result.evaluation.reasoningValid ? (
                  <CheckCircle2 className="h-5 w-5 text-[#315B4C]" strokeWidth={1.9} />
                ) : (
                  <AlertTriangle className="h-5 w-5 text-[#B0453D]" strokeWidth={1.9} />
                )}
                <span className="text-sm font-semibold text-[#252B29]">
                  {result.evaluation.isCorrect ? t("quiz.correct") : t("quiz.incorrect")} •{" "}
                  {result.evaluation.reasoningValid ? t("quiz.reasoningValid") : t("quiz.reasoningInvalid")}
                </span>
              </div>

              <p className="text-sm leading-relaxed text-[#252B29]">{result.evaluation.feedback}</p>

              {result.misconception && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E6E5DE] bg-white/80 px-3.5 py-2.5 text-xs">
                  <span className="font-medium text-[#4E5B55]">
                    {t("quiz.masteryProgress")}:{" "}
                    <code className="font-mono text-[#315B4C]">{result.misconception.misconceptionKey}</code>
                  </span>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                      result.misconception.status === "MASTERED"
                        ? "bg-[#EEF5F1] text-[#264B3E]"
                        : result.misconception.status === "REINFORCING"
                          ? "bg-[#FFF4D8] text-[#7A5A1C]"
                          : "bg-[#FBEEEE] text-[#A3392F]"
                    }`}
                  >
                    {t(`status.${result.misconception.status}`)}
                  </span>
                </div>
              )}

              {result.misconception && result.misconception.status !== "MASTERED" && (
                <TeachBackCard misconceptionId={result.misconception.id} onDone={onAttemptCompleted} />
              )}

              <button
                type="button"
                disabled={loadingQuestion}
                aria-busy={loadingQuestion}
                onClick={() => void loadNextQuestion()}
                className="btn-primary min-h-11 px-4 py-2 text-xs"
              >
                {loadingQuestion ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                {loadingQuestion ? t("quiz.nextQuestionLoading") : t("quiz.nextQuestionBtn")}
                {!loadingQuestion && <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.9} />}
              </button>
            </div>
          )}
        </div>

        {showVideos && result?.misconception && (
          <aside aria-label={t("video.title")} className="min-w-0 xl:sticky xl:top-24">
            <VideoSuggestions
              variant="rail"
              queryParts={[
                subjectName,
                topics.find((item) => item.id === topicId)?.title,
                result.misconception.misconceptionKey,
              ]}
            />
          </aside>
        )}
        </div>
      )}
    </div>
  );
}
