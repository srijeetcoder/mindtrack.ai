import { useEffect, useState } from "react";
import { MathText } from "./MathText";
import { useTranslation } from "react-i18next";
import { Award, CheckCircle2, Clock, Flame, Languages, Loader2, RefreshCw, XCircle } from "lucide-react";
import { api, type DashboardResponse, type ProgressReportResponse } from "../lib/api";
import { asLanguage, formatDateTime } from "../lib/format";
import { SectionNav } from "./SectionNav";
import { MemoryJourney } from "./MemoryJourney";
import { useToast } from "./Toast";

interface HistoryPanelProps {
  dashboard: DashboardResponse | null;
  loading: boolean;
  onRefresh: () => void;
}

export function HistoryPanel({ dashboard, loading, onRefresh }: HistoryPanelProps) {
  const { t, i18n } = useTranslation();
  const toast = useToast();
  const [showOriginal, setShowOriginal] = useState<Record<string, boolean>>({});
  const [syncingId, setSyncingId] = useState<string | null>(null);
  const [report, setReport] = useState<ProgressReportResponse | null>(null);
  const [reportError, setReportError] = useState(false);
  useEffect(()=>{let c=false;setReportError(false);api.getProgressReport().then(d=>{if(!c)setReport(d)}).catch(()=>{if(!c)setReportError(true)});return()=>{c=true}},[dashboard?.stats.totalAttempts]);
  function downloadReport(){
    if(!report)return;
    const esc=(v:unknown)=>String(v??"").replace(/[&<>"']/g,ch=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[ch]!));
    const rows=(items:Array<{topic:string;description:string}>)=>items.map(m=>`<li><b>${esc(m.topic)}</b>: ${esc(m.description)}</li>`).join("")||"<li>—</li>";
    const html=`<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><title>${esc(t("report.title"))}</title><style>body{font-family:Georgia,serif;max-width:800px;margin:40px auto;color:#2a2d24;line-height:1.6}h1{color:#3c4f3a}</style></head><body><h1>${esc(t("report.title"))} — ${esc(report.student?.name)}</h1><p>${esc(t("report.generated"))}: ${esc(new Date(report.generatedAt).toLocaleString())}</p><p>${esc(t("report.accuracy"))}: ${report.attempts.accuracy??"—"}% (${report.attempts.correct}/${report.attempts.total})</p><h2>${esc(t("report.subjects"))}</h2><ul>${report.subjects.map(x=>`<li>${esc(x.name)}<ul>${x.topics.map(tp=>`<li>${esc(tp.title)} — ${esc(tp.status)}</li>`).join("")}</ul></li>`).join("")}</ul><h2>ACTIVE</h2><ul>${rows(report.misconceptions.active)}</ul><h2>REINFORCING</h2><ul>${rows(report.misconceptions.reinforcing)}</ul><h2>MASTERED</h2><ul>${rows(report.misconceptions.mastered)}</ul><h2>${esc(t("report.mocks"))}</h2><ul>${report.mockExams.map(m=>`<li>${esc(m.subject)}: ${m.percentage??"—"}% (${m.correctCount??"—"}/${m.questionCount}) ${m.submittedAt?esc(new Date(m.submittedAt).toLocaleDateString(lang==="bn"?"bn-IN":"en-IN")):""}</li>`).join("")||"<li>—</li>"}</ul></body></html>`;
    const url=URL.createObjectURL(new Blob([html],{type:"text/html"}));const a=document.createElement("a");a.href=url;a.download="mindtrack-progress-report.html";a.click();URL.revokeObjectURL(url);
  }
  const lang = asLanguage(i18n.language);
  const isBn = lang === "bn";

  if (loading && !dashboard) {
    return (
      <div className="rounded-[24px] border border-[#e3dfd2] bg-white p-8 text-center shadow-sm">
        <Loader2 className="mx-auto h-6 w-6 animate-spin text-[#3c4f3a]" strokeWidth={1.8} />
        <p className="mt-3 text-sm font-semibold text-[#2a2d24]">
          {isBn ? t("history.translationLoading") : t("history.loading")}
        </p>
        <p className="mt-1 text-xs text-[#65685c]">
          {isBn ? t("history.translationLoadingHint") : t("history.loadingHint")}
        </p>
      </div>
    );
  }

  if (!dashboard) return null;

  const failedKeys = new Set(isBn ? dashboard.translation?.failedKeys ?? [] : []);
  const translationIncomplete = isBn && failedKeys.size > 0;
  const status = dashboard.translation?.status;
  const translationUnavailable = isBn && (status === "unavailable" || status === "partial");

  const navigate = [
    { id: "history-overview", label: t("history.checkpoints.overview") },
    { id: "history-misconceptions", label: t("history.checkpoints.misconceptions") },
    { id: "history-attempts", label: t("history.checkpoints.attempts") },
  ];

  const statCards = [
    {
      label: t("history.totalAttempts"),
      value: dashboard.stats.totalAttempts,
      icon: Clock,
      tone: "bg-[#F5F4EF] text-[#3c4f3a]",
    },
    {
      label: t("history.active"),
      value: dashboard.stats.activeMisconceptions,
      icon: Flame,
      tone: "bg-[#FBEEEE] text-[#A3392F]",
    },
    {
      label: t("history.reinforcing"),
      value: dashboard.stats.reinforcingMisconceptions,
      icon: CheckCircle2,
      tone: "bg-[#FFF4D8] text-[#7A5A1C]",
    },
    {
      label: t("history.mastered"),
      value: dashboard.stats.masteredMisconceptions,
      icon: Award,
      tone: "bg-[#eef0e4] text-[#3c4f3a]",
    },
  ];

  function toggleOriginal(key: string) {
    setShowOriginal((current) => ({ ...current, [key]: !current[key] }));
  }

  function renderTranslatable(
    key: string,
    translated: string,
    original: string,
    options?: { inline?: boolean }
  ) {
    const failed = failedKeys.has(key);
    const showOrig = Boolean(showOriginal[key]);
    if (failed) {
      return (
        <span className="inline-flex flex-wrap items-center gap-2 align-middle">
          <span className="rounded-md bg-[#FFF8E6] px-2 py-0.5 text-[11px] font-semibold text-[#7A5A1C]">
            {t("common.translationUnavailable")}
          </span>
          <button
            type="button"
            onClick={() => toggleOriginal(key)}
            className="btn-quiet min-h-8 px-2 py-1 text-[11px]"
          >
            {showOrig ? t("common.hideOriginal") : t("common.viewOriginal")}
          </button>
          {showOrig && (
            <span lang="en" className="mt-1 block w-full rounded-lg border border-[#e3dfd2] bg-white p-2 text-xs text-[#4c5044]">
              <span className="mb-1 block text-[10px] font-bold uppercase tracking-wide text-[#65685c]">
                {t("history.originalTextLabel")}
              </span>
              <span className="whitespace-pre-wrap"><MathText text={original}/></span>
            </span>
          )}
        </span>
      );
    }
    return <span className={options?.inline ? "" : "whitespace-pre-wrap"}><MathText text={translated}/></span>;
  }

  return (
    <div className="mx-auto max-w-[1100px] space-y-6">
      <SectionNav items={navigate} ariaLabel={t("history.checkpoints.label")} />
      {reportError && !report && <p role="alert" className="alert-error px-4 py-3 text-sm">{t("report.title")} — {t("history.loadingHint")}</p>}
      {report && <section id="progress-report" className="rounded-[20px] border border-[#e3dfd2] bg-white p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-lg font-semibold text-[#2a2d24]">{t("report.title")} — {report.student?.name}</h2><p className="text-xs text-[#65685c]">{t("report.generated")}: {new Date(report.generatedAt).toLocaleString(lang==="bn"?"bn-IN":"en-IN")} · {t("report.accuracy")}: {report.attempts.accuracy ?? "—"}% ({report.attempts.correct}/{report.attempts.total})</p></div>
        <div className="report-actions flex gap-2"><button type="button" onClick={downloadReport} className="btn-secondary min-h-10 px-4 text-sm">{t("report.download")}</button><button type="button" onClick={()=>window.print()} className="btn-primary min-h-10 px-4 text-sm">{t("report.print")}</button></div></div>
        <div className="mt-4 grid gap-4 sm:grid-cols-3 text-sm">
          <div><h3 className="font-semibold">{t("report.subjects")}</h3><ul className="mt-2 space-y-1 text-[#65685c]">{report.subjects.map(x=><li key={x.id}>{x.name} ({x.topics.length})</li>)}</ul></div>
          <div><h3 className="font-semibold">ACTIVE {report.misconceptions.active.length} · REINFORCING {report.misconceptions.reinforcing.length} · MASTERED {report.misconceptions.mastered.length}</h3><ul className="mt-2 space-y-1 text-[#65685c]">{[...report.misconceptions.active,...report.misconceptions.reinforcing,...report.misconceptions.mastered].slice(0,8).map((m,i)=><li key={i}>{m.topic}: {m.description}</li>)}</ul></div>
          <div><h3 className="font-semibold">{t("report.mocks")}</h3><ul className="mt-2 space-y-1 text-[#65685c]">{report.mockExams.map((m,i)=><li key={i}>{m.subject}: {m.percentage ?? "—"}%</li>)}</ul></div>
        </div>
      </section>}
      <MemoryJourney dashboard={dashboard} />

      {loading && isBn && (
        <div className="flex items-center gap-2 rounded-2xl border border-[#dde0cd] bg-[#eef0e4] px-4 py-3 text-xs font-medium text-[#2e4034]">
          <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.9} />
          {t("history.translationLoading")}
        </div>
      )}

      {translationUnavailable && !loading && (
        <div className="flex items-start gap-2.5 rounded-2xl border border-[#EAD9AD] bg-[#FFF8E6] px-4 py-3 text-xs text-[#6B4A12]" role="status">
          <Languages className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.9} />
          <div>
            <p className="font-semibold">{t("common.translationUnavailable")}</p>
            <p className="mt-0.5 text-[#7A5A1C]">{t("common.translationUnavailableHint")}</p>
          </div>
        </div>
      )}

      {/* Overview */}
      <section id="history-overview" className="scroll-section space-y-5">
        <div className="flex items-center gap-2">
          <span className="grid h-7 w-7 place-items-center rounded-xl bg-[#eef0e4] text-[#3c4f3a]">
            <Award className="h-4 w-4" strokeWidth={1.8} />
          </span>
          <h2 className="text-lg font-semibold tracking-tight text-[#2a2d24]">{t("history.overviewHeading")}</h2>
        </div>
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          {statCards.map((card) => {
            const Icon = card.icon;
            return (
              <div key={card.label} className="rounded-[20px] border border-[#e3dfd2] bg-white p-4 shadow-[0_8px_24px_rgba(42,45,36,.03)]">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-[#65685c]">{card.label}</span>
                  <span className={`grid h-8 w-8 place-items-center rounded-xl ${card.tone}`}>
                    <Icon className="h-4 w-4" strokeWidth={1.8} />
                  </span>
                </div>
                <p className="mt-2 text-2xl font-semibold tracking-tight text-[#2a2d24]">{card.value}</p>
              </div>
            );
          })}
        </div>

        <div className="rounded-[20px] border border-[#e3dfd2] bg-white p-5 shadow-[0_8px_24px_rgba(42,45,36,.03)] sm:p-6">
          <h3 className="text-base font-semibold text-[#2a2d24]">{t("history.timelineHeading")}</h3>
          <div className="mt-4">
            {dashboard.timeline.length === 0 ? (
              <p className="text-sm text-[#65685c]">{t("history.noAttempts")}</p>
            ) : (
              <div className="space-y-2.5">
                {dashboard.timeline.map((event) => {
                  const label = event.type === "RELAPSE"
                    ? t("history.timelineRelapse")
                    : event.type === "MASTERY_TRANSITION"
                      ? t("history.timelineMastery")
                      : event.type === "CORRECT_TARGETED"
                        ? t("history.timelineCorrect")
                        : t("history.timelineIncorrect");
                  const tone = event.type === "RELAPSE"
                    ? "bg-[#FBEEEE] text-[#A3392F]"
                    : event.type === "MASTERY_TRANSITION"
                      ? "bg-[#eef0e4] text-[#3c4f3a]"
                      : event.type === "CORRECT_TARGETED"
                        ? "bg-[#eef0e4] text-[#2e4034]"
                        : "bg-[#FFF4D8] text-[#7A5A1C]";
                  return (
                    <div key={event.id} className="flex items-start justify-between gap-3 rounded-xl border border-[#EFEEE8] bg-[#FFFDF6] p-3 text-xs">
                      <div className="min-w-0">
                        <span className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-semibold ${tone}`}>{label}</span>
                        {event.attemptId && (
                          <p className="mt-1 break-all font-mono text-[10px] text-[#65685c]">
                            {t("history.attemptId")}: {event.attemptId}
                          </p>
                        )}
                        {event.masteryEventId && (
                          <p className="break-all font-mono text-[10px] text-[#65685c]">
                            {t("history.masteryEventId")}: {event.masteryEventId}
                          </p>
                        )}
                      </div>
                      <time className="shrink-0 text-[11px] text-[#65685c]">{formatDateTime(event.occurredAt, lang)}</time>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Misconceptions */}
      <section id="history-misconceptions" className="scroll-section rounded-[20px] border border-[#e3dfd2] bg-white p-5 shadow-[0_8px_24px_rgba(42,45,36,.03)] sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-semibold text-[#2a2d24]">{t("history.currentStatusHeading")}</h2>
          <span className="rounded-full bg-[#F5F4EF] px-2.5 py-1 text-[11px] font-semibold text-[#65685c]">
            {dashboard.misconceptions.length}
          </span>
        </div>

        {dashboard.misconceptions.length === 0 ? (
          <p className="mt-4 text-sm text-[#65685c]">{t("history.noMisconceptions")}</p>
        ) : (
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            {dashboard.misconceptions.map((m) => {
              const progressPct = Math.min(100, (m.correctTargetedStreak / 2) * 100);
              const failed = failedKeys.has(`misconception:${m.id}`);
              return (
                <div key={m.id} className="space-y-2.5 rounded-2xl border border-[#e3dfd2] bg-[#FFFDF6] p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <span className="text-[11px] font-semibold uppercase tracking-wide text-[#3c4f3a]">{m.topic}</span>
                      <p className="break-all font-mono text-xs font-semibold text-[#2a2d24]">{m.misconceptionKey}</p>
                    </div>
                    <span
                      className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                        m.status === "MASTERED"
                          ? "bg-[#eef0e4] text-[#2e4034]"
                          : m.status === "REINFORCING"
                            ? "bg-[#FFF4D8] text-[#7A5A1C]"
                            : "bg-[#FBEEEE] text-[#A3392F]"
                      }`}
                    >
                      {t(`status.${m.status}`)}
                    </span>
                  </div>

                  <div className="text-xs leading-relaxed text-[#4c5044]">
                    {failed ? (
                      renderTranslatable(`misconception:${m.id}`, m.description, m.originalDescription)
                    ) : (
                      <>
                        <p><MathText text={m.description}/></p>
                        {isBn && m.originalDescription !== m.description && (
                          <>
                            <button
                              type="button"
                              onClick={() => toggleOriginal(`mc-orig-${m.id}`)}
                              className="btn-quiet mt-1.5 min-h-8 px-2 py-1 text-[11px]"
                            >
                              {showOriginal[`mc-orig-${m.id}`] ? t("common.hideOriginal") : t("common.viewOriginal")}
                            </button>
                            {showOriginal[`mc-orig-${m.id}`] && (
                              <p lang="en" className="mt-1 whitespace-pre-wrap rounded-lg border border-[#e3dfd2] bg-white p-2 text-[11px]">
                                <MathText text={m.originalDescription}/>
                              </p>
                            )}
                          </>
                        )}
                      </>
                    )}
                  </div>

                  <p className="text-[11px] text-[#65685c]">
                    {t("history.streakLabel")}: {m.correctTargetedStreak}/2 · {t("history.latestAttempt")}: {formatDateTime(m.lastSeenAt, lang)}
                  </p>

                  <div className="h-1.5 w-full overflow-hidden rounded-full border border-[#e3dfd2] bg-[#F5F4EF]">
                    <div
                      className={`h-full rounded-full transition-all ${
                        m.status === "MASTERED"
                          ? "bg-[#3c4f3a]"
                          : m.status === "REINFORCING"
                            ? "bg-[#C99A3E]"
                            : "bg-[#C45B52]"
                      }`}
                      style={{ width: `${progressPct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Attempt History */}
      <section id="history-attempts" className="scroll-section rounded-[20px] border border-[#e3dfd2] bg-white p-5 shadow-[0_8px_24px_rgba(42,45,36,.03)] sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-semibold text-[#2a2d24]">{t("history.attemptsTitle")}</h2>
          <span className="rounded-full bg-[#F5F4EF] px-2.5 py-1 text-[11px] font-semibold text-[#65685c]">
            {dashboard.attempts.length}
          </span>
        </div>

        {dashboard.attempts.length === 0 ? (
          <p className="mt-4 text-sm text-[#65685c]">{t("history.noAttempts")}</p>
        ) : (
          <div className="mt-2 divide-y divide-[#EFEEE8]">
            {dashboard.attempts.map((a) => {
              const success = a.isCorrect && a.reasoningValid;
              const questionFailed = failedKeys.has(`attempt:${a.id}:question`);
              const answerFailed = failedKeys.has(`attempt:${a.id}:answer`);
              const reasoningFailed = failedKeys.has(`attempt:${a.id}:reasoning`);
              const feedbackFailed = failedKeys.has(`attempt:${a.id}:feedback`);
              const anyFailed = questionFailed || answerFailed || reasoningFailed || feedbackFailed;
              const origKey = `attempt-orig-${a.id}`;
              const showOrig = Boolean(showOriginal[origKey]);
              const hasDifferentOriginal = isBn && (
                a.originalQuestionText !== a.questionText ||
                a.originalStudentAnswer !== a.studentAnswer ||
                a.originalStudentReasoning !== a.studentReasoning ||
                a.originalAiFeedback !== a.aiFeedback
              );
              return (
                <div key={a.id} className="space-y-2.5 py-4 first:pt-0 last:pb-0">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex min-w-0 flex-wrap items-center gap-2">
                      {success ? (
                        <CheckCircle2 className="h-4 w-4 shrink-0 text-[#3c4f3a]" strokeWidth={1.9} />
                      ) : (
                        <XCircle className="h-4 w-4 shrink-0 text-[#B0453D]" strokeWidth={1.9} />
                      )}
                      <span className="text-xs font-semibold text-[#3c4f3a]">{a.topic}</span>
                      {a.isTargeted && (
                        <span className="rounded-full border border-[#EAD9AD] bg-[#FFF4D8] px-2 py-0.5 text-[10px] font-semibold text-[#7A5A1C]">
                          {t("quiz.targetedBadge")}
                        </span>
                      )}
                      {a.confidence && (
                        <span className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                          a.confidence === "SURE" && !success
                            ? "border-[#EAD9AD] bg-[#FFF4D8] text-[#7A5A1C]"
                            : "border-[#dde0cd] bg-[#eef0e4] text-[#3c4f3a]"
                        }`}>
                          {t(`confidence.badge.${a.confidence}`)}
                        </span>
                      )}
                    </div>
                    <time className="text-xs text-[#65685c]">{formatDateTime(a.createdAt, lang)}</time>
                  </div>

                  <div className="text-sm font-medium leading-relaxed text-[#2a2d24]">
                    {renderTranslatable(`attempt:${a.id}:question`, a.questionText, a.originalQuestionText)}
                  </div>

                  <div className="grid gap-2 rounded-xl border border-[#EFEEE8] bg-[#F5F4EF]/70 p-3 text-xs text-[#4c5044] sm:grid-cols-2">
                    <div>
                      <span className="font-semibold text-[#2a2d24]">{t("history.answerLabel")}:</span>{" "}
                      {renderTranslatable(`attempt:${a.id}:answer`, a.studentAnswer, a.originalStudentAnswer, { inline: true })}
                    </div>
                    <div>
                      <span className="font-semibold text-[#2a2d24]">{t("history.reasoningLabel")}:</span>{" "}
                      {renderTranslatable(`attempt:${a.id}:reasoning`, a.studentReasoning, a.originalStudentReasoning, { inline: true })}
                    </div>
                  </div>

                  <p className="text-xs leading-relaxed text-[#4c5044]">
                    <span className="font-semibold text-[#2a2d24]">{t("history.feedbackLabel")}:</span>{" "}
                    {renderTranslatable(`attempt:${a.id}:feedback`, a.aiFeedback, a.originalAiFeedback, { inline: true })}
                  </p>

                  {(hasDifferentOriginal || anyFailed) && isBn && (
                    <div>
                      <button
                        type="button"
                        onClick={() => toggleOriginal(origKey)}
                        className="btn-quiet min-h-8 px-2 py-1 text-[11px]"
                      >
                        {showOrig ? t("history.hideSourceText") : t("history.sourceText")}
                      </button>
                      {showOrig && (
                        <div lang="en" className="mt-1.5 space-y-1.5 rounded-xl border border-[#e3dfd2] bg-white p-3 text-xs text-[#4c5044]">
                          <p className="text-[10px] font-bold uppercase tracking-wide text-[#65685c]">{t("history.originalTextLabel")}</p>
                          <p className="whitespace-pre-wrap">{a.originalQuestionText}</p>
                          <p><strong>{t("history.answerLabel")}:</strong> {a.originalStudentAnswer}</p>
                          <p><strong>{t("history.reasoningLabel")}:</strong> <MathText text={a.originalStudentReasoning}/></p>
                          <p><strong>{t("history.feedbackLabel")}:</strong> <MathText text={a.originalAiFeedback}/></p>
                        </div>
                      )}
                    </div>
                  )}

                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[10px] text-[#65685c]">
                    <span>{t("history.provenance")}: {t("history.attemptId")} {a.id}</span>
                    {a.generatedQuestionId && <span>· {t("history.generatedQuestionId")}: {a.generatedQuestionId}</span>}
                    {a.geniffySourceId && <span>· {t("history.geniffySourceId")}: {a.geniffySourceId}</span>}
                    {a.geniffyMemoryId !== null && <span>· {t("history.geniffyMemoryId")}: {a.geniffyMemoryId}</span>}
                    <span className={a.geniffySyncStatus === "FAILED" ? "font-semibold text-[#A3392F]" : a.geniffySyncStatus === "COMPLETED" ? "font-semibold text-[#2e4034]" : "font-semibold text-[#7A5A1C]"}>
                      · {a.geniffySyncStatus === "FAILED" ? t("history.syncFailed") : a.geniffySyncStatus === "COMPLETED" ? t("history.syncComplete") : t("history.syncPending")}
                    </span>
                  </div>
                  {a.geniffySyncStatus === "FAILED" && (
                    <button
                      type="button"
                      disabled={syncingId === a.id}
                      onClick={async () => {
                        setSyncingId(a.id);
                        try {
                          await api.syncAttemptMemory(a.id);
                          toast.notify(t("history.retrySyncSuccess"), "success");
                          onRefresh();
                        } catch {
                          toast.notify(t("history.retrySyncFailed"), "error");
                        } finally {
                          setSyncingId(null);
                        }
                      }}
                      className="btn-secondary min-h-9 px-3 py-1.5 text-[11px]"
                    >
                      {syncingId === a.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
                      {syncingId === a.id ? t("history.retrySyncing") : t("history.retrySync")}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
