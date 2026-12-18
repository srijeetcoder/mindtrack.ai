import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Brain, Loader2, RefreshCw, ShieldAlert, Trash2 } from "lucide-react";
import { api, type MemoryInspectResponse } from "../lib/api";

interface MemoryPanelProps {
  onForgotten: () => void;
}

export function MemoryPanel({ onForgotten }: MemoryPanelProps) {
  const { t } = useTranslation();
  const [query, setQuery] = useState("What do you remember about my mistakes?");
  const [data, setData] = useState<MemoryInspectResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [confirmForgetMe, setConfirmForgetMe] = useState(false);
  const [erasingAll, setErasingAll] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function loadMemories(searchQuery = query) {
    setLoading(true);
    setError(null);
    try {
      const res = await api.inspectMemory(searchQuery);
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load Geniffy memories");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadMemories("What do you remember about my mistakes?");
  }, []);

  async function handleDeleteOne(id: number) {
    setDeletingId(id);
    setError(null);
    try {
      await api.deleteMemory(id);
      await loadMemories(query);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete memory");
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
      setError(err instanceof Error ? err.message : "Forget me erasure failed");
      setErasingAll(false);
      setConfirmForgetMe(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-border bg-surface p-6 shadow-sm space-y-4">
        <div className="flex items-start gap-3">
          <div className="rounded-xl bg-primary-accent/10 p-2.5 text-primary-accent">
            <Brain className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-base font-semibold text-primary-text">{t("memory.title")}</h2>
            <p className="text-xs text-secondary-text">{t("memory.subtitle")}</p>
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
            className="flex-1 rounded-xl border border-border px-3.5 py-2 text-sm focus:border-primary-accent focus:outline-none focus:ring-2 focus:ring-primary-accent/20"
          />
          <button
            type="submit"
            disabled={loading}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-secondary px-4 py-2 text-sm font-medium text-white hover:bg-secondary/90 disabled:opacity-50 transition"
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
            <div className="rounded-xl border border-primary-accent/20 bg-primary-accent/5 p-4">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-primary-accent mb-2">
                {t("memory.contextHeading")}
              </h3>
              <p className="text-sm text-primary-text whitespace-pre-wrap leading-relaxed">
                {data.context}
              </p>
            </div>

            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wide text-secondary-text mb-3">
                {t("memory.recordsHeading")} ({data.memories.length})
              </h3>

              {data.memories.length === 0 ? (
                <p className="text-sm text-secondary-text">{t("memory.noRecords")}</p>
              ) : (
                <div className="space-y-2.5">
                  {data.memories.map((m) => (
                    <div
                      key={m.id}
                      className="flex items-start justify-between gap-3 rounded-xl border border-border bg-surface p-3.5"
                    >
                      <div className="space-y-1">
                        <p className="text-sm text-primary-text">{m.text}</p>
                        <div className="flex flex-wrap gap-2 text-[11px] text-secondary-text">
                          <span>ID: #{m.id}</span>
                          <span>• {m.kind}</span>
                          <span>• {m.status}</span>
                          {m.said_at && (
                            <span>• {new Date(m.said_at).toLocaleDateString()}</span>
                          )}
                        </div>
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
          <div className="w-full max-w-md rounded-2xl bg-surface p-6 shadow-xl space-y-4">
            <h3 className="text-lg font-bold text-primary-text">{t("memory.confirmTitle")}</h3>
            <p className="text-sm text-secondary-text">{t("memory.confirmDesc")}</p>
            <div className="flex justify-end gap-3 pt-2">
              <button
                type="button"
                disabled={erasingAll}
                onClick={() => setConfirmForgetMe(false)}
                className="rounded-xl border border-border px-4 py-2 text-sm font-medium text-secondary-text hover:bg-secondary transition"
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