import { useEffect, useState } from "react";
import { MathText } from "./MathText";
import { useTranslation } from "react-i18next";
import { Brain, Languages, Loader2, RefreshCw, ShieldAlert, Trash2 } from "lucide-react";
import { api, type MemoryInspectResponse } from "../lib/api";
import { asLanguage, formatDate, formatDateTime } from "../lib/format";
import { SectionNav } from "./SectionNav";
import { useToast } from "./Toast";
import { useModalFocus } from "../lib/useModalFocus";

interface MemoryPanelProps {
  onForgotten: () => void;
}

export function MemoryPanel({ onForgotten }: MemoryPanelProps) {
  const { t, i18n } = useTranslation();
  const toast = useToast();
  const lang = asLanguage(i18n.language);
  const isBn = lang === "bn";
  const [query, setQuery] = useState("");
  const [data, setData] = useState<MemoryInspectResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const [confirmForgetMe, setConfirmForgetMe] = useState(false);
  const [erasingAll, setErasingAll] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showOriginal, setShowOriginal] = useState<Record<string, boolean>>({});

  async function loadMemories(searchQuery = query) {
    setLoading(true);
    setError(null);
    try {
      const res = await api.inspectMemory(searchQuery, isBn ? "bn" : "en");
      setData(res);
    } catch {
      setError(t("memory.loadError"));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    const defaultQuery = t("memory.defaultQuery");
    setQuery(defaultQuery);
    setShowOriginal({});
    setData(null);
    setError(null);
    void loadMemories(defaultQuery);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [i18n.language]);

  // CP30: initial focus (Cancel first), Tab trap, Escape, focus return.
  const deleteDialogRef = useModalFocus<HTMLDivElement>(
    confirmDeleteId !== null, () => setConfirmDeleteId(null),
    { escapeEnabled: deletingId === null },
  );
  const forgetDialogRef = useModalFocus<HTMLDivElement>(
    confirmForgetMe, () => setConfirmForgetMe(false),
    { escapeEnabled: !erasingAll },
  );
  useEffect(() => {
    const anyDialog = confirmDeleteId !== null || confirmForgetMe;
    if (!anyDialog) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = previousOverflow; };
  }, [confirmDeleteId, confirmForgetMe]);

  async function handleDeleteOne(id: number) {
    setDeletingId(id);
    setError(null);
    try {
      await api.deleteMemory(id);
      setConfirmDeleteId(null);
      toast.notify(t("memory.deleteSuccess"), "success");
      await loadMemories(query);
    } catch {
      setError(t("memory.deleteError"));
      toast.notify(t("memory.deleteError"), "error");
    } finally {
      setDeletingId(null);
    }
  }

  async function handleForgetMe() {
    setErasingAll(true);
    setError(null);
    try {
      await api.forgetMe();
      onForgotten();
    } catch {
      setError(t("memory.eraseError"));
      toast.notify(t("memory.eraseError"), "error");
      setErasingAll(false);
      setConfirmForgetMe(false);
    }
  }

  const failedKeys = new Set(isBn ? data?.translation?.failedKeys ?? [] : []);
  const status = data?.translation?.status;
  const translationUnavailable = isBn && Boolean(data) && (status === "unavailable" || status === "partial");

  function toggleOriginal(key: string) {
    setShowOriginal((current) => ({ ...current, [key]: !current[key] }));
  }

  function renderDynamic(key: string, translated: string, original: string) {
    const failed = failedKeys.has(key);
    const showOrig = Boolean(showOriginal[key]);
    if (failed) {
      return (
        <div className="space-y-1.5">
          <p className="inline-flex flex-wrap items-center gap-2 text-xs font-semibold text-[#7A5A1C]">
            <span className="rounded-md bg-[#FFF8E6] px-2 py-0.5">{t("common.translationUnavailable")}</span>
            <button type="button" onClick={() => toggleOriginal(key)} className="btn-quiet min-h-8 px-2 py-1 text-[11px]">
              {showOrig ? t("common.hideOriginal") : t("common.viewOriginal")}
            </button>
          </p>
          {showOrig && (
            <div lang="en" className="rounded-xl border border-[#e3dfd2] bg-white p-3 text-xs text-[#4c5044]">
              <p className="mb-1 text-[10px] font-bold uppercase tracking-wide text-[#65685c]">{t("memory.originalTextLabel")}</p>
              <p className="whitespace-pre-wrap"><MathText text={original}/></p>
            </div>
          )}
        </div>
      );
    }
    return (
      <>
        <p className="whitespace-pre-wrap text-sm leading-relaxed text-[#2a2d24]"><MathText text={translated}/></p>
        {isBn && original !== translated && (
          <div className="mt-2">
            <button type="button" onClick={() => toggleOriginal(key)} className="btn-quiet min-h-8 px-2 py-1 text-[11px]">
              {showOrig ? t("memory.hideOriginalText") : t("memory.originalText")}
            </button>
            {showOrig && (
              <div lang="en" className="mt-1.5 rounded-xl border border-[#e3dfd2] bg-white p-3 text-xs text-[#4c5044]">
                <p className="mb-1 text-[10px] font-bold uppercase tracking-wide text-[#65685c]">{t("memory.originalTextLabel")}</p>
                <p className="whitespace-pre-wrap"><MathText text={original}/></p>
              </div>
            )}
          </div>
        )}
      </>
    );
  }

  const checkpoints = data
    ? [
        { id: "memory-status", label: t("memory.checkpoints.status") },
        { id: "memory-timeline", label: t("memory.checkpoints.timeline") },
        { id: "memory-records", label: t("memory.checkpoints.records") },
        { id: "memory-context", label: t("memory.checkpoints.context") },
        { id: "memory-privacy", label: t("memory.checkpoints.privacy") },
      ]
    : [];

  const pendingDeleteMemory = confirmDeleteId !== null
    ? data?.memories.find((memory) => memory.id === confirmDeleteId)
    : undefined;

  return (
    <div className="mx-auto max-w-[1100px] space-y-6">
      {/* Header and query */}
      <section className="rounded-[24px] border border-[#e3dfd2] bg-white p-5 shadow-[0_10px_28px_rgba(42,45,36,.04)] sm:p-6">
        <div className="flex items-start gap-3">
          <div className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-[#eef0e4] text-[#3c4f3a]">
            <Brain className="h-5 w-5" strokeWidth={1.8} />
          </div>
          <div>
            <h2 className="text-lg font-semibold tracking-tight text-[#2a2d24]">{t("memory.title")}</h2>
            <p className="mt-0.5 text-xs leading-relaxed text-[#65685c]">{t("memory.subtitle")}</p>
          </div>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void loadMemories(query);
          }}
          className="mt-5 flex flex-col gap-2 sm:flex-row"
        >
          <label htmlFor="memory-query" className="sr-only">{t("memory.queryLabel")}</label>
          <input
            id="memory-query"
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t("memory.queryPlaceholder")}
            className="input-field min-h-11 flex-1 px-3.5 py-2.5 text-sm"
          />
          <button type="submit" disabled={loading} aria-busy={loading} className="btn-primary min-h-11 px-4 text-sm">
            {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
            {t("memory.refreshBtn")}
          </button>
        </form>

        {error && (
          <div role="alert" className="alert-error mt-4 flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm">
            <span>{error}</span>
            <button type="button" onClick={() => void loadMemories(query)} disabled={loading} className="btn-secondary btn-pill min-h-11 px-4 text-sm font-semibold">
              <RefreshCw className="h-4 w-4" />{t("memory.retryBtn")}
            </button>
          </div>
        )}
        {data?.memoryStatus === "unavailable" && !loading && (
          <div role="status" className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#EAD9AD] bg-[#FFF8E6] px-4 py-3 text-sm text-[#6B4A12]">
            <span>{t("memory.unavailableHint")}</span>
            <button type="button" onClick={() => void loadMemories(query)} className="btn-secondary btn-pill min-h-11 px-4 text-sm font-semibold">
              <RefreshCw className="h-4 w-4" />{t("memory.retryBtn")}
            </button>
          </div>
        )}
      </section>

      {checkpoints.length > 0 && <SectionNav items={checkpoints} ariaLabel={t("memory.checkpoints.label")} />}

      {loading && isBn && (
        <div className="flex items-center gap-2 rounded-2xl border border-[#dde0cd] bg-[#eef0e4] px-4 py-3 text-xs font-medium text-[#2e4034]">
          <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.9} />
          {t("memory.translationLoading")}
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

      {!data && loading && (
        <div className="rounded-[24px] border border-[#e3dfd2] bg-white p-8 text-center shadow-sm">
          <Loader2 className="mx-auto h-6 w-6 animate-spin text-[#3c4f3a]" strokeWidth={1.8} />
          <p className="mt-3 text-sm font-semibold text-[#2a2d24]">
            {isBn ? t("memory.translationLoading") : t("memory.loading")}
          </p>
          <p className="mt-1 text-xs text-[#65685c]">
            {isBn ? t("memory.translationLoadingHint") : t("memory.loadingHint")}
          </p>
        </div>
      )}

      {data && (
        <>
          {/* Current Learning Status */}
          <section id="memory-status" className="scroll-section rounded-[24px] border border-[#e3dfd2] bg-white p-5 shadow-[0_10px_28px_rgba(42,45,36,.04)] sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-base font-semibold text-[#2a2d24]">{t("memory.currentStatusHeading")}</h3>
              <span className="rounded-full bg-[#F5F4EF] px-2.5 py-1 text-[11px] font-semibold text-[#65685c]">
                {data.currentLearningStatus.length}
              </span>
            </div>
            {data.currentLearningStatus.length === 0 ? (
              <p className="mt-3 text-sm text-[#65685c]">{t("history.noMisconceptions")}</p>
            ) : (
              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                {data.currentLearningStatus.map((item) => (
                  <div key={item.id} className="rounded-2xl border border-[#e3dfd2] bg-[#FFFDF6] p-4">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <span className="text-[11px] font-semibold uppercase tracking-wide text-[#3c4f3a]">{item.topic}</span>
                        <p className="break-all font-mono text-xs font-semibold text-[#2a2d24]">{item.misconceptionKey}</p>
                      </div>
                      <span
                        className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                          item.status === "MASTERED"
                            ? "bg-[#eef0e4] text-[#2e4034]"
                            : item.status === "REINFORCING"
                              ? "bg-[#FFF4D8] text-[#7A5A1C]"
                              : "bg-[#FBEEEE] text-[#A3392F]"
                        }`}
                      >
                        {t(`status.${item.status}`)}
                      </span>
                    </div>
                    <div className="mt-2 text-xs leading-relaxed text-[#4c5044]">
                      {renderDynamic(`misconception:${item.id}`, item.description, item.originalDescription)}
                    </div>
                    <p className="mt-2 text-[11px] text-[#65685c]">
                      {t("history.streakLabel")}: {item.correctTargetedStreak}/2 · {formatDateTime(item.lastSeenAt, lang)}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Learning Timeline */}
          <section id="memory-timeline" className="scroll-section rounded-[24px] border border-[#e3dfd2] bg-white p-5 shadow-[0_10px_28px_rgba(42,45,36,.04)] sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-base font-semibold text-[#2a2d24]">{t("memory.timelineHeading")}</h3>
              <span className="rounded-full bg-[#F5F4EF] px-2.5 py-1 text-[11px] font-semibold text-[#65685c]">
                {data.learningTimeline.length}
              </span>
            </div>
            {data.learningTimeline.length === 0 ? (
              <p className="mt-3 text-sm text-[#65685c]">{t("history.noAttempts")}</p>
            ) : (
              <div className="mt-4 space-y-2">
                {data.learningTimeline.map((event) => (
                  <div key={event.id} className="flex items-center justify-between gap-3 rounded-xl border border-[#EFEEE8] bg-[#FFFDF6] p-3 text-[11px]">
                    <div className="min-w-0">
                      <p className="font-semibold text-[#2a2d24]">
                        {event.type === "RELAPSE"
                          ? t("history.timelineRelapse")
                          : event.type === "MASTERY_TRANSITION"
                            ? t("history.timelineMastery")
                            : event.type === "CORRECT_TARGETED"
                              ? t("history.timelineCorrect")
                              : t("history.timelineIncorrect")}
                      </p>
                      {event.attemptId && (
                        <p className="mt-0.5 break-all font-mono text-[10px] text-[#65685c]">
                          {t("history.attemptId")}: {event.attemptId}
                        </p>
                      )}
                      {event.masteryEventId && (
                        <p className="break-all font-mono text-[10px] text-[#65685c]">
                          {t("history.masteryEventId")}: {event.masteryEventId}
                        </p>
                      )}
                    </div>
                    <time className="shrink-0 text-[#65685c]">{formatDateTime(event.occurredAt, lang)}</time>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Geniffy Historical Memories */}
          <section id="memory-records" className="scroll-section rounded-[24px] border border-[#e3dfd2] bg-white p-5 shadow-[0_10px_28px_rgba(42,45,36,.04)] sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-base font-semibold text-[#2a2d24]">
                {t("memory.recordsHeading")}
              </h3>
              <span className="rounded-full bg-[#F5F4EF] px-2.5 py-1 text-[11px] font-semibold text-[#65685c]">
                {data.memories.length}
              </span>
            </div>
            <p className="mt-1 text-[11px] leading-relaxed text-[#65685c]">{t("memory.providerRelationNote")}</p>

            {data.memories.length === 0 ? (
              <p className="mt-4 text-sm text-[#65685c]">{t("memory.noRecords")}</p>
            ) : (
              <div className="mt-4 space-y-2.5">
                {data.memories.map((memory) => {
                  const memoryKey = `memory:${memory.id}`;
                  const toggleKey = `memory-orig-${memory.id}`;
                  const showOrig = Boolean(showOriginal[toggleKey]);
                  const failed = failedKeys.has(memoryKey);
                  const isDeleting = deletingId === memory.id;
                  return (
                    <div key={memory.id} className="flex flex-col gap-3 rounded-2xl border border-[#e3dfd2] bg-[#FFFDF6] p-4 sm:flex-row sm:items-start sm:justify-between">
                      <div className="min-w-0 flex-1 space-y-1.5">
                        {failed ? (
                          renderDynamic(memoryKey, memory.text, memory.originalText)
                        ) : (
                          <>
                            <p className="whitespace-pre-wrap text-sm leading-relaxed text-[#2a2d24]"><MathText text={memory.text}/></p>
                            {isBn && memory.originalText !== memory.text && (
                              <>
                                <button type="button" onClick={() => toggleOriginal(toggleKey)} className="btn-quiet min-h-8 px-2 py-1 text-[11px]">
                                  {showOrig ? t("memory.hideOriginalText") : t("memory.originalText")}
                                </button>
                                {showOrig && (
                                  <div lang="en" className="rounded-xl border border-[#e3dfd2] bg-white p-3 text-xs text-[#4c5044]">
                                    <p className="mb-1 text-[10px] font-bold uppercase tracking-wide text-[#65685c]">{t("memory.originalTextLabel")}</p>
                                    <p className="whitespace-pre-wrap"><MathText text={memory.originalText}/></p>
                                  </div>
                                )}
                              </>
                            )}
                          </>
                        )}
                        <div className="flex flex-wrap gap-x-2 gap-y-1 text-[11px] text-[#65685c]">
                          <span>{t("memory.recordIdLabel")}: #{memory.id}</span>
                          <span>• {memory.kind === "detail" ? t("memory.kindDetail") : memory.kind === "plan" ? t("memory.kindPlan") : memory.kind === "note" ? t("memory.kindNote") : memory.kind}</span>
                          <span>• {memory.status === "current" ? t("memory.statusCurrent") : memory.status === "clash" ? t("memory.statusClash") : memory.status}</span>
                          {memory.said_at && <span>• {formatDate(memory.said_at, lang)}</span>}
                        </div>
                        <p className="break-all text-[10px] text-[#65685c]">
                          {memory.provenance.linked
                            ? `${t("memory.linkedAttempt")}: ${memory.provenance.attemptId ?? memory.provenance.masteryEventId}`
                            : t("memory.unlinkedMemory")}
                        </p>
                        {memory.provenance.generatedQuestionId && (
                          <p className="break-all font-mono text-[10px] text-[#65685c]">{t("history.generatedQuestionId")}: {memory.provenance.generatedQuestionId}</p>
                        )}
                        {memory.provenance.masteryEventId && (
                          <p className="break-all font-mono text-[10px] text-[#65685c]">{t("memory.masteryEvent")}: {memory.provenance.masteryEventId}</p>
                        )}
                        {memory.provenance.correctionId && (
                          <p className="break-all font-mono text-[10px] text-[#65685c]">{t("memory.correction")}: {memory.provenance.correctionId}</p>
                        )}
                      </div>

                      <button
                        type="button"
                        disabled={deletingId !== null}
                        onClick={() => setConfirmDeleteId(memory.id)}
                        className="btn-destructive inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold"
                      >
                        {isDeleting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" strokeWidth={1.8} />}
                        {t("memory.deleteItem")}
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Geniffy Synthesized Context */}
          <section id="memory-context" className="scroll-section rounded-[24px] border border-[#dde0cd] bg-[#eef0e4]/70 p-5 shadow-[0_10px_28px_rgba(42,45,36,.04)] sm:p-6">
            <h3 className="text-base font-semibold text-[#2a2d24]">{t("memory.contextHeading")}</h3>
            <p className="mt-1 text-xs leading-relaxed text-[#65685c]">{t("memory.historicalContextNote")}</p>
            <div className="mt-4 rounded-2xl border border-white/80 bg-white/85 p-4">
              {renderDynamic("context", data.context, data.originalContext)}
            </div>
          </section>
        </>
      )}

      {/* Privacy and Forget Me */}
      <section id="memory-privacy" className="scroll-section rounded-[24px] border border-[#E7C4C4] bg-[#FBEEEE]/60 p-5 sm:p-6">
        <div className="flex items-center gap-2 text-[#8F1C13]">
          <ShieldAlert className="h-5 w-5" strokeWidth={1.8} />
          <h3 className="text-base font-semibold">{t("memory.dangerTitle")}</h3>
        </div>
        <p className="mt-1 text-xs font-semibold uppercase tracking-wide text-[#A3392F]">{t("memory.dangerSubheading")}</p>
        <p className="mt-2 text-xs leading-relaxed text-[#6B3A36]">{t("memory.dangerDesc")}</p>
        <button
          type="button"
          onClick={() => setConfirmForgetMe(true)}
          className="btn-destructive mt-4 min-h-11 rounded-xl px-4 py-2.5 text-xs font-semibold"
        >
          {t("memory.forgetMeBtn")}
        </button>
      </section>

      {/* Delete memory confirmation */}
      {pendingDeleteMemory && (
        <div ref={deleteDialogRef} tabIndex={-1} className="fixed inset-0 z-50 flex items-center justify-center bg-[#2a2d24]/45 p-4 backdrop-blur-[2px]" role="dialog" aria-modal="true" aria-labelledby="memory-delete-title">
          <div className="w-full max-w-md rounded-[24px] border border-[#e3dfd2] bg-[#FFFDF6] p-6 shadow-2xl">
            <h3 id="memory-delete-title" className="text-lg font-semibold text-[#2a2d24]">{t("memory.deleteTitle")}</h3>
            <p className="mt-2 text-sm leading-relaxed text-[#65685c]">{t("memory.deleteCopy")}</p>
            <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <button
                type="button"
                disabled={deletingId !== null}
                onClick={() => setConfirmDeleteId(null)}
                className="btn-secondary min-h-11 px-4 text-sm"
              >
                {t("common.cancel")}
              </button>
              <button
                type="button"
                disabled={deletingId !== null}
                onClick={() => void handleDeleteOne(pendingDeleteMemory.id)}
                className="btn-destructive inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-4 text-sm font-semibold"
              >
                {deletingId === pendingDeleteMemory.id && <Loader2 className="h-4 w-4 animate-spin" />}
                {t("memory.deleteConfirm")}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Forget Me confirmation */}
      {confirmForgetMe && (
        <div ref={forgetDialogRef} tabIndex={-1} className="fixed inset-0 z-50 flex items-center justify-center bg-[#2a2d24]/45 p-4 backdrop-blur-[2px]" role="dialog" aria-modal="true" aria-labelledby="forget-me-title">
          <div className="w-full max-w-md rounded-[24px] border border-[#e3dfd2] bg-[#FFFDF6] p-6 shadow-2xl">
            <div className="flex items-center gap-2 text-[#8F1C13]">
              <ShieldAlert className="h-5 w-5" strokeWidth={1.8} />
              <h3 id="forget-me-title" className="text-lg font-semibold">{t("memory.confirmTitle")}</h3>
            </div>
            <p className="mt-2 text-sm leading-relaxed text-[#65685c]">{t("memory.confirmDesc")}</p>
            <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <button
                type="button"
                disabled={erasingAll}
                onClick={() => setConfirmForgetMe(false)}
                className="btn-secondary min-h-11 px-4 text-sm"
              >
                {t("memory.cancel")}
              </button>
              <button
                type="button"
                disabled={erasingAll}
                onClick={() => void handleForgetMe()}
                className="btn-destructive inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-4 text-sm font-semibold"
              >
                {erasingAll && <Loader2 className="h-4 w-4 animate-spin" />}
                {t("memory.confirmYes")}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
