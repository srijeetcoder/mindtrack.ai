import { useEffect, useRef, useState } from "react";
import { MathText } from "./MathText";
import { useTranslation } from "react-i18next";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Languages,
  Lightbulb,
  Loader2,
  Target,
  Camera,
} from "lucide-react";
import { api, type AttemptConfidence, type NextQuestionResponse, type SubmitAttemptResponse } from "../lib/api";
import { asLanguage } from "../lib/format";
import { TeachBackCard } from "./TeachBackCard";
import { VideoSuggestions } from "./VideoSuggestions";
import { SmoothExpand } from "./SmoothExpand";

interface QuizPanelProps {
  onAttemptCompleted: () => void;
  preferredTopic?: { topicId: string; nonce: number } | null;
  subjectId?: string;
  subjectName?: string;
  topics?: Array<{ id: string; title: string }>;
  onAddTopics?: () => void;
}

export function QuizPanel({ subjectId, subjectName, onAttemptCompleted, topics = [], onAddTopics, preferredTopic }: QuizPanelProps) {
  const { t, i18n } = useTranslation();
  const lang = asLanguage(i18n.language);

  const [topicId, setTopicId] = useState("");
  const [question, setQuestion] = useState<NextQuestionResponse | null>(null);
  const [showHints, setShowHints] = useState(false);
  const [showOriginalBriefing, setShowOriginalBriefing] = useState(false);
  const [studentAnswer, setStudentAnswer] = useState("");
  const [studentReasoning, setStudentReasoning] = useState("");
  const [confidence, setConfidence] = useState<AttemptConfidence | null>(null);
  const [result, setResult] = useState<SubmitAttemptResponse | null>(null);
  const [loadingQuestion, setLoadingQuestion] = useState(false);
  const [readingPhoto, setReadingPhoto] = useState(false);
  const photoRequestRef = useRef(0);
  const requestSeqRef = useRef(0);
  // CP25: next question prefetched while the student reads feedback, so
  // "Next" is instant. Keyed by subject/topic/language; invalidated on any
  // change of those and when Teach It Back completes (it can master the
  // targeted misconception, which would make a prefetched targeted
  // question stale).
  const prefetchRef = useRef<{ key: string; promise: Promise<NextQuestionResponse> } | null>(null);
  async function handlePhoto(file: File | undefined) {
    if (!file || !subjectId || !topicId) return;
    if (!["image/jpeg","image/png","image/webp"].includes(file.type) || file.size > 3*1024*1024) { setError(t("quiz.photoError")); return; }
    const requestId = ++photoRequestRef.current;
    const snapshot = `${subjectId}:${topicId}:${lang}`;
    setReadingPhoto(true); setError(null);
    try {
      const dataUrl = await new Promise<string>((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(String(r.result));r.onerror=reject;r.readAsDataURL(file)});
      const imageBase64 = dataUrl.split(",")[1] ?? "";
      const data = await api.extractPhotoQuestion({subjectId,topicId,mimeType:file.type,imageBase64,language:lang});
      if (requestId !== photoRequestRef.current || snapshot !== `${subjectId}:${topicId}:${lang}`) return;
      setQuestion(data); setResult(null); setStudentAnswer(""); setStudentReasoning(""); setConfidence(null);
    } catch { if (requestId === photoRequestRef.current) setError(t("quiz.photoError")); } finally { if (requestId === photoRequestRef.current) setReadingPhoto(false); }
  }
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const topicSignature = topics.map((item) => `${item.id}:${item.title}`).join("|");

  useEffect(() => {
    photoRequestRef.current++;
    prefetchRef.current = null;
    const current = topics.find((item) => item.id === topicId);
    const nextTopicId = current?.id ?? topics[0]?.id ?? "";
    setTopicId(nextTopicId);
    setQuestion(null);
    setResult(null);
    setError(null);
    setStudentAnswer("");
    setStudentReasoning("");
    setConfidence(null);
    setShowHints(false);
    setShowOriginalBriefing(false);
  }, [subjectId, topicSignature]);

  useEffect(() => {
    photoRequestRef.current += 1; setReadingPhoto(false);
    prefetchRef.current = null;
    setQuestion(null);
    setResult(null);
    setError(null);
    setStudentAnswer("");
    setStudentReasoning("");
    setConfidence(null);
    setShowHints(false);
    setShowOriginalBriefing(false);
  }, [lang]);

  // Mistake Replay jump: preselect that exact topic once it is available.
  const appliedReplayNonce = useRef(0);
  useEffect(() => {
    if (!preferredTopic || preferredTopic.nonce === appliedReplayNonce.current) return;
    if (!topics.some((item) => item.id === preferredTopic.topicId)) return;
    appliedReplayNonce.current = preferredTopic.nonce;
    setTopicId(preferredTopic.topicId);
    setQuestion(null);
    setResult(null);
    setError(null);
    setStudentAnswer("");
    setStudentReasoning("");
    setConfidence(null);
  }, [preferredTopic, topicSignature]);

  useEffect(() => {
    if (!result || !subjectId || !topicId) return;
    const key = `${subjectId}:${topicId}:${lang}`;
    if (prefetchRef.current?.key === key) return;
    const promise = api.getNextQuestion({ subjectId, topicId, language: lang });
    promise.catch(() => {}); // surfaced (with fresh retry) only if consumed
    prefetchRef.current = { key, promise };
  }, [result, subjectId, topicId, lang]);

  function selectTopic(nextTopicId: string) {
    requestSeqRef.current += 1;
    prefetchRef.current = null;
    photoRequestRef.current += 1; setReadingPhoto(false);
    setTopicId(nextTopicId);
    setQuestion(null);
    setResult(null);
    setError(null);
    setStudentAnswer("");
    setStudentReasoning("");
    setConfidence(null);
    setShowHints(false);
    setShowOriginalBriefing(false);
  }

  async function loadNextQuestion(selectedTopicId = topicId) {
    const selectedTopic = topics.find((item) => item.id === selectedTopicId);
    if (!subjectId || !selectedTopic) {
      setError(t("quiz.selectTopic"));
      return;
    }
    const seq = ++requestSeqRef.current;
    setLoadingQuestion(true);
    setError(null);
    setResult(null);
    setStudentAnswer("");
    setStudentReasoning("");
    setConfidence(null);
    setShowHints(false);
    setShowOriginalBriefing(false);

    try {
      const key = `${subjectId}:${selectedTopic.id}:${lang}`;
      const prefetched = prefetchRef.current?.key === key ? prefetchRef.current.promise : null;
      prefetchRef.current = null;
      let data: NextQuestionResponse;
      try {
        data = await (prefetched ?? api.getNextQuestion({ subjectId, topicId: selectedTopic.id, language: lang }));
      } catch (prefetchError) {
        if (!prefetched) throw prefetchError;
        data = await api.getNextQuestion({ subjectId, topicId: selectedTopic.id, language: lang });
      }
      if (seq === requestSeqRef.current) setQuestion(data);
    } catch {
      if (seq === requestSeqRef.current) { setQuestion(null); setError(t("quiz.loadError")); }
    } finally {
      if (seq === requestSeqRef.current) setLoadingQuestion(false);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!question || submitting) return;
    const seq = requestSeqRef.current;
    const submittedQuestionId = question.questionId;
    setSubmitting(true);
    setError(null);

    try {
      const res = await api.submitAttempt({
        questionId: question.questionId,
        studentAnswer,
        studentReasoning,
        ...(confidence ? { confidence } : {}),
        language: lang,
      });
      if (seq === requestSeqRef.current) {
        setResult(res);
        setShowOriginalBriefing(false);
      }
      onAttemptCompleted();
    } catch {
      if (seq === requestSeqRef.current) setError(t("quiz.submitError"));
    } finally {
      setSubmitting(false);
    }
  }

  const briefingFailed = lang === "bn" && Boolean(question?.briefingTranslationFailed);
  const showVideos = Boolean(result?.misconception && result.misconception.status !== "MASTERED");

  return (
    <div className="space-y-5">
      {/* Topic Selector & Load Button */}
      <div className="glass-card p-5">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
          <div className="min-w-0 flex-1">
            <span className="mb-2 block text-xs font-semibold uppercase tracking-wide text-[#65685c]">
              {t("quiz.selectTopic")}
            </span>
            <div className="flex flex-wrap gap-2">
              {topics.length === 0 ? (
                <div className="flex flex-wrap items-center gap-3">
                  <p className="text-sm text-[#65685c]">{t("quiz.noTopics")}</p>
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
                      className={`min-h-10 rounded-xl border px-3.5 py-2 text-sm font-medium transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3c4f3a] focus-visible:ring-offset-2 ${
                        selected
                          ? "border-[#3c4f3a] bg-[#eef0e4] text-[#3c4f3a] shadow-[0_0_0_3px_#e0e3d2]"
                          : "border-[#e3dfd2] bg-white text-[#65685c] hover:border-[#ccd2b8] hover:bg-[#FFFDF6] hover:text-[#2a2d24]"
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
          <label className={`btn-secondary inline-flex min-h-11 cursor-pointer items-center gap-2 px-5 py-2.5 text-sm ${!subjectId||!topicId||readingPhoto?"pointer-events-none opacity-50":""}`}>
            {readingPhoto ? <Loader2 className="h-4 w-4 animate-spin" /> : <Camera className="h-4 w-4" />}
            {readingPhoto ? t("quiz.photoReading") : t("quiz.photo")}
            <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" disabled={!subjectId||!topicId||readingPhoto} onChange={e=>{void handlePhoto(e.target.files?.[0]);e.target.value=""}} />
          </label>
        </div>
        <p className="mt-3 text-xs text-[#65685c]">{t("quiz.photoHint")}</p>
      </div>

      {error && (
        <div role="alert" className="alert-error px-4 py-3 text-sm">
          {error}
        </div>
      )}

      {/* CP25: instant skeleton while a question loads (honest placeholder,
          no fake content); also covers the Next-question wait. */}
      {loadingQuestion && (
        <div className="glass-card space-y-4 p-5 sm:p-6" aria-busy="true" role="status" aria-label={t("quiz.nextQuestionLoading")}>
          <div className="h-6 w-40 animate-pulse rounded-full bg-[#eef0e4]" />
          <div className="space-y-2">
            <div className="h-5 w-11/12 animate-pulse rounded bg-[#e8e6da]" />
            <div className="h-5 w-3/5 animate-pulse rounded bg-[#e8e6da]" />
          </div>
          <div className="h-11 w-full animate-pulse rounded-xl bg-[#f0eee3]" />
          <div className="h-24 w-full animate-pulse rounded-xl bg-[#f0eee3]" />
          <p className="flex items-center gap-2 text-xs font-medium text-[#65685c]">
            <Loader2 className="h-3.5 w-3.5 animate-spin" /> {t("quiz.nextQuestionLoading")}
          </p>
        </div>
      )}

      {/* Active Question Card */}
      {question && !loadingQuestion && (
        <div className={showVideos ? "grid items-start gap-5 xl:grid-cols-[minmax(0,2fr)_minmax(280px,340px)]" : undefined}>
        <div className="glass-card min-w-0 space-y-5 p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold ${
                question.isTargeted
                  ? "border border-[#EAD9AD] bg-[#FFF4D8] text-[#7A5A1C]"
                  : "border border-[#dde0cd] bg-[#eef0e4] text-[#3c4f3a]"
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

          <h2 className="text-lg font-semibold leading-relaxed text-[#2a2d24] sm:text-xl">
            <MathText text={question.questionText}/>
          </h2>

          {question.hints.length > 0 && (
            <SmoothExpand open={showHints}>
              <ul className="list-inside list-disc space-y-1 rounded-2xl border border-[#EAD9AD] bg-[#FFF8E6] px-4 py-3 text-xs leading-relaxed text-[#6B4A12]">
                {question.hints.map((hint, idx) => (
                  <li key={idx}><MathText text={hint}/></li>
                ))}
              </ul>
            </SmoothExpand>
          )}

          {question.briefingUsed && (
            <div className="rounded-2xl border border-[#e3dfd2] bg-[#FFFDF6] px-4 py-3 text-xs text-[#4c5044]">
              <details>
                <summary className="flex cursor-pointer flex-wrap items-center gap-2 font-semibold text-[#2a2d24] hover:text-[#3c4f3a]">
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-[#3c4f3a] px-3 py-1.5 text-[11px] font-bold text-white shadow-sm transition hover:bg-[#2e4034]">✦ {t("quiz.whyQuestion")}</span>
                  <span className="text-[11px] font-medium text-[#65685c]">{t("quiz.whyHint")} · {t("quiz.briefingLabel")}</span>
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
                        <div lang="en" className="rounded-xl border border-[#e3dfd2] bg-white p-3 text-[11px]">
                          <p className="mb-1 text-[10px] font-bold uppercase tracking-wide text-[#65685c]">{t("history.originalTextLabel")}</p>
                          <p className="whitespace-pre-wrap"><MathText text={question.originalBriefingUsed}/></p>
                        </div>
                      )}
                    </div>
                  ) : (
                    <>
                      <p className="whitespace-pre-wrap leading-relaxed"><MathText text={question.briefingUsed}/></p>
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
                            <div lang="en" className="mt-1.5 rounded-xl border border-[#e3dfd2] bg-white p-3 text-[11px]">
                              <p className="mb-1 text-[10px] font-bold uppercase tracking-wide text-[#65685c]">{t("history.originalTextLabel")}</p>
                              <p className="whitespace-pre-wrap"><MathText text={question.originalBriefingUsed}/></p>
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
              <label htmlFor="quiz-answer" className="mb-1.5 block text-xs font-semibold text-[#2a2d24]">
                {t("quiz.yourAnswer")}
              </label>
              <input
                id="quiz-answer"
                type="text"
                required
                disabled={Boolean(result) || submitting}
                value={studentAnswer}
                onChange={(e) => setStudentAnswer(e.target.value)}
                placeholder={t("quiz.answerPlaceholder")}
                className="input-field min-h-11 w-full px-3.5 py-2.5 text-sm disabled:bg-[#F5F4EF] disabled:text-[#65685c]"
              />
            </div>

            <div>
              <label htmlFor="quiz-reasoning" className="mb-1.5 block text-xs font-semibold text-[#2a2d24]">
                {t("quiz.yourReasoning")}
              </label>
              <textarea
                id="quiz-reasoning"
                required
                rows={3}
                disabled={Boolean(result) || submitting}
                value={studentReasoning}
                onChange={(e) => setStudentReasoning(e.target.value)}
                placeholder={t("quiz.reasoningPlaceholder")}
                className="input-field w-full px-3.5 py-2.5 text-sm disabled:bg-[#F5F4EF] disabled:text-[#65685c]"
              />
            </div>

            {!result && (
              <fieldset>
                <legend className="mb-1.5 text-xs font-semibold text-[#2a2d24]">{t("confidence.prompt")}</legend>
                <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={t("confidence.prompt")}>
                  {(["SURE", "UNSURE", "GUESSING"] as AttemptConfidence[]).map((value) => {
                    const selected = confidence === value;
                    return (
                      <button
                        key={value}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        disabled={submitting}
                        onClick={() => setConfidence(selected ? null : value)}
                        className={`min-h-11 rounded-full border px-4 py-2 text-sm font-medium transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3c4f3a] focus-visible:ring-offset-2 ${
                          selected
                            ? "border-[#3c4f3a] bg-[#3c4f3a] text-white shadow-[0_8px_18px_rgba(60,79,58,.22)]"
                            : "border-[#e3dfd2] bg-white/80 text-[#565a4c] hover:border-[#ccd2b8] hover:text-[#2a2d24]"
                        }`}
                      >
                        {t(`confidence.${value}`)}
                      </button>
                    );
                  })}
                </div>
              </fieldset>
            )}

            {submitting && (
              <div className="space-y-2 rounded-2xl border border-[#e3dfd2] bg-[#FFFDF6] px-4 py-3" role="status" aria-live="polite" aria-busy="true">
                <p className="flex items-center gap-2 text-xs font-semibold text-[#4c5044]">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" /> {t("quiz.submitting")}
                </p>
                <div className="h-3.5 w-10/12 animate-pulse rounded bg-[#e8e6da]" />
                <div className="h-3.5 w-7/12 animate-pulse rounded bg-[#e8e6da]" />
              </div>
            )}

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
              className={`space-y-3 rounded-[24px] border p-5 ${
                result.evaluation.isCorrect && result.evaluation.reasoningValid
                  ? "border-[#ccd2b8] bg-[#eef0e4]/80"
                  : "border-[#E7C4C4] bg-[#FBEEEE]/70"
              }`}
            >
              <div className="flex flex-wrap items-center gap-2">
                {result.evaluation.isCorrect && result.evaluation.reasoningValid ? (
                  <CheckCircle2 className="h-5 w-5 text-[#3c4f3a]" strokeWidth={1.9} />
                ) : (
                  <AlertTriangle className="h-5 w-5 text-[#B0453D]" strokeWidth={1.9} />
                )}
                <span className="text-sm font-semibold text-[#2a2d24]">
                  {result.evaluation.isCorrect ? t("quiz.correct") : t("quiz.incorrect")} •{" "}
                  {result.evaluation.reasoningValid ? t("quiz.reasoningValid") : t("quiz.reasoningInvalid")}
                </span>
              </div>

              <p className="text-sm leading-relaxed text-[#2a2d24]"><MathText text={result.evaluation.feedback}/></p>

              {result.quadrant && (
                <p className={`rounded-xl border px-3.5 py-2.5 text-xs leading-relaxed ${
                  result.quadrant === "confidentMisconception"
                    ? "border-[#EAD9AD] bg-[#FFF8E6] font-medium text-[#6B4A12]"
                    : "border-[#dde0cd] bg-white/70 text-[#4c5044]"
                }`}>
                  {t(`confidence.quadrant.${result.quadrant}`)}
                </p>
              )}

              {result.misconception && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#e3dfd2] bg-white/80 px-3.5 py-2.5 text-xs">
                  <span className="font-medium text-[#4c5044]">
                    {t("quiz.masteryProgress")}:{" "}
                    <code className="font-mono text-[#3c4f3a]">{result.misconception.misconceptionKey}</code>
                  </span>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                      result.misconception.status === "MASTERED"
                        ? "bg-[#eef0e4] text-[#2e4034]"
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
                <TeachBackCard key={result.misconception.id} misconceptionId={result.misconception.id} onDone={() => { prefetchRef.current = null; onAttemptCompleted(); }} />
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
