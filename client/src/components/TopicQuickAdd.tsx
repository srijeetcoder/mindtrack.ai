import { useState } from "react";
import { Check, Loader2, Plus } from "lucide-react";
import { useTranslation } from "react-i18next";
import { api } from "../lib/api";
import { useToast } from "./Toast";

export function TopicQuickAdd({ subjectId, onCreated }: { subjectId: string; onCreated: () => void }) {
  const { t } = useTranslation();
  const toast = useToast();
  const [title, setTitle] = useState("");
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!title.trim() || loading) return;
    setLoading(true);
    setError("");
    try {
      await api.createTopic(subjectId, { title: title.trim() });
      setTitle("");
      setOpen(false);
      toast.notify(t("subjects.library.topicAdded"), "success");
      onCreated();
    } catch {
      setError(t("subjects.setup.error"));
    } finally {
      setLoading(false);
    }
  }

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className="btn-secondary min-h-11 px-4 text-sm">
        <Plus className="h-4 w-4" strokeWidth={1.8} /> {t("subjects.detail.addTopic")}
      </button>
    );
  }

  return (
    <form onSubmit={(event) => void submit(event)} className="rounded-2xl border border-[#dde0cd] bg-[#F5F8F4] p-4">
      <label className="block text-sm font-medium text-[#2a2d24]">
        {t("subjects.detail.topicName")}
        <input
          autoFocus
          required
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          placeholder={t("subjects.setup.topicPlaceholder")}
          className="input-field mt-2 min-h-11 w-full px-3 py-2.5 text-sm"
        />
      </label>
      {error && <p role="alert" className="mt-2 text-xs font-medium text-[#A3392F]">{error}</p>}
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="submit" disabled={loading} aria-busy={loading} className="btn-primary min-h-11 px-4 text-sm">
          {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
          {t("subjects.detail.saveTopic")}
        </button>
        <button type="button" onClick={() => { setOpen(false); setError(""); }} className="btn-secondary min-h-11 px-4 text-sm">
          {t("common.cancel")}
        </button>
      </div>
    </form>
  );
}
