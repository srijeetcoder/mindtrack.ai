import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Brain, Loader2, RefreshCw, ShieldAlert, Trash2 } from "lucide-react";
import { api, type MemoryInspectResponse } from "../lib/api";

interface MemoryPanelProps {
  onForgotten: () => void;
}

export function MemoryPanel({ onForgotten }: MemoryPanelProps) {
  const { t, i18n } = useTranslation();
  const [query, setQuery] = useState("");
  const [data, setData] = useState<MemoryInspectResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [confirmForgetMe, setConfirmForgetMe] = useState(false);
  const [erasingAll, setErasingAll] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showOriginal, setShowOriginal] = useState<Record<string, boolean>>({});
  const [showOriginalContext, setShowOriginalContext] = useState(false);
  const dateLocale = i18n.language === "bn" ? "bn-BD" : "en-US";

  async function loadMemories(searchQuery = query) {
    setLoading(true);
    setError(null);
    try {
      const res = await api.inspectMemory(searchQuery, i18n.language === "bn" ? "bn" : "en");
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("memory.loadError"));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    const defaultQuery = t("memory.defaultQuery");
    setQuery(defaultQuery);
    void loadMemories(defaultQuery);
  }, [i18n.language]);

  async function handleDeleteOne(id: number) {
    setDeletingId(id);
    setError(null);
    try {
      await api.deleteMemory(id);
      await loadMemories(query);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("memory.deleteError"));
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
    } catch (err) {
      setError(err instanceof Error ? err.message : t("memory.eraseError"));
      setErasingAll(false);
      setConfirmForgetMe(false);
    }
  }

  return (
    <div className="space-y-6 max-w-[1100px] mx-auto">
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm space-y-4">
        <div className="flex items-start gap-3">
          <div className="rounded-xl bg-emerald-100 p-2.5 text-emerald-700">
            <Brain className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-base font-semibold text-slate-900">{t("memory.title")}</h2>
            <p className="text-xs text-slate-500">{t("memory.subtitle")}</p>
          </div>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void loadMemories(query);
          }}
          className="flex flex-col sm:flex-row gap-2"
        >
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t("memory.queryPlaceholder")}
            className="flex-1 rounded-xl border border-slate-300 px-3.5 py-2 text-sm focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
          />
          <button
            type="submit"
            disabled={loading}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50 transition"
          >
            {loading ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <RefreshCw className="h-4 w-4" />
            )}
            {t("memory.refreshBtn")}
          </button>
        </form>

        {error && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
            {error}
          </div>
        )}

        {data && (
          <div className="space-y-5 pt-2">
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-4">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-emerald-700 mb-2">
                {t("memory.contextHeading")}
              </h3>
              <p className="mb-2 text-xs text-slate-600">{t("memory.historicalContextNote")}</p>
              <p className="text-sm text-slate-900 whitespace-pre-wrap leading-relaxed">
                {showOriginalContext ? data.originalContext : data.context}
              </p>
              {data.originalContext !== data.context && <button type="button" onClick={() => setShowOriginalContext((value) => !value)} className="mt-3 text-xs font-semibold text-emerald-700">{showOriginalContext ? t("memory.hideOriginalText") : t("memory.originalText")}</button>}
            </div>

            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500 mb-3">
                {t("memory.currentStatusHeading")}
              </h3>
              {data.currentLearningStatus.length === 0 ? <p className="text-sm text-slate-500">{t("history.noMisconceptions")}</p> : (
                <div className="grid gap-3 sm:grid-cols-2">
                  {data.currentLearningStatus.map((status) => <div key={status.id} className="rounded-xl border border-slate-200 bg-white p-3.5">
                    <div className="flex items-start justify-between gap-2"><div><p className="font-mono text-xs font-semibold text-slate-900">{status.misconceptionKey}</p><p className="mt-1 text-xs text-slate-600">{status.description}</p></div><span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-800">{t(`status.${status.status}`)}</span></div>
                    <p className="mt-2 text-[11px] text-slate-500">{t("history.streakLabel")}: {status.correctTargetedStreak}/2 · {new Date(status.lastSeenAt).toLocaleString(dateLocale)}</p>
                  </div>)}
                </div>
              )}
            </div>

            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500 mb-3">{t("memory.timelineHeading")}</h3>
              <div className="space-y-2">
                {data.learningTimeline.map((event) => <div key={event.id} className="flex items-center justify-between gap-2 rounded-lg bg-slate-50 p-2.5 text-[11px]"><span>{event.type === "RELAPSE" ? t("history.timelineRelapse") : event.type === "MASTERY_TRANSITION" ? t("history.timelineMastery") : event.type === "CORRECT_TARGETED" ? t("history.timelineCorrect") : t("history.timelineIncorrect")}</span><time className="text-slate-400">{new Date(event.occurredAt).toLocaleString(dateLocale)}</time></div>)}
              </div>
            </div>

            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500 mb-3">
                {t("memory.recordsHeading")} ({data.memories.length})
              </h3>

              {data.memories.length === 0 ? (
                <p className="text-sm text-slate-500">{t("memory.noRecords")}</p>
              ) : (
                <div className="space-y-2.5">
                  {data.memories.map((m) => (
                    <div
                      key={m.id}
                      className="flex items-start justify-between gap-3 rounded-xl border border-slate-200 bg-white p-3.5"
                    >
                      <div className="space-y-1">
                         <p className="text-sm text-slate-900">{showOriginal[String(m.id)] ? m.originalText : m.text}</p>
                         {m.originalText !== m.text && <button type="button" onClick={() => setShowOriginal((current) => ({ ...current, [m.id]: !current[String(m.id)] }))} className="text-left text-[11px] font-semibold text-emerald-700">{showOriginal[String(m.id)] ? t("memory.hideOriginalText") : t("memory.originalText")}</button>}
                         <div className="flex flex-wrap gap-2 text-[11px] text-slate-500">
                           <span>ID: #{m.id}</span>
                           <span>• {m.kind === "detail" ? t("memory.kindDetail") : m.kind === "plan" ? t("memory.kindPlan") : m.kind === "note" ? t("memory.kindNote") : m.kind}</span>
                           <span>• {m.status === "current" ? t("memory.statusCurrent") : m.status === "clash" ? t("memory.statusClash") : m.status}</span>
                           {m.said_at && (
                             <span>• {new Date(m.said_at).toLocaleDateString(dateLocale)}</span>
                           )}
                         </div>
                         <p className="text-[10px] text-slate-500">{m.provenance.linked ? `${t("memory.linkedAttempt")}: ${m.provenance.attemptId ?? m.provenance.masteryEventId}` : t("memory.unlinkedMemory")}</p>
                         {m.provenance.correctionId && <p className="font-mono text-[10px] text-slate-500">{t("memory.correction")}: {m.provenance.correctionId}</p>}
                      </div>

                      <button
                        type="button"
                        disabled={deletingId === m.id}
                        onClick={() => handleDeleteOne(m.id)}
                        className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-xs font-medium text-rose-700 hover:bg-rose-100 disabled:opacity-50 transition shrink-0"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        {t("memory.deleteItem")}
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Forget Me Danger Zone */}
      <div className="rounded-2xl border border-rose-200 bg-rose-50/50 p-6 space-y-3">
        <div className="flex items-center gap-2 text-rose-800">
          <ShieldAlert className="h-5 w-5" />
          <h3 className="text-base font-semibold">{t("memory.dangerTitle")}</h3>
        </div>
        <p className="text-xs text-rose-700 leading-relaxed">{t("memory.dangerDesc")}</p>
        <button
          type="button"
          onClick={() => setConfirmForgetMe(true)}
          className="rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-700 transition"
        >
          {t("memory.forgetMeBtn")}
        </button>
      </div>

      {/* Confirmation Modal */}
      {confirmForgetMe && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl space-y-4">
            <h3 className="text-lg font-bold text-slate-900">{t("memory.confirmTitle")}</h3>
            <p className="text-sm text-slate-600">{t("memory.confirmDesc")}</p>
            <div className="flex justify-end gap-3 pt-2">
              <button
                type="button"
                disabled={erasingAll}
                onClick={() => setConfirmForgetMe(false)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 transition"
              >
                {t("memory.cancel")}
              </button>
              <button
                type="button"
                disabled={erasingAll}
                onClick={handleForgetMe}
                className="inline-flex items-center gap-2 rounded-xl bg-rose-600 px-4 py-2 text-sm font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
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
