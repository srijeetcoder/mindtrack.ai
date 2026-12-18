import { useState } from "react";
import { Check, Loader2, Plus } from "lucide-react";
import { useTranslation } from "react-i18next";
import { api } from "../lib/api";

export function TopicQuickAdd({ subjectId, onCreated }: { subjectId: string; onCreated: () => void }) {
  const { t } = useTranslation();
  const [title, setTitle] = useState("");
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!title.trim()) return;
    setLoading(true); setError("");
    try {
      await api.createTopic(subjectId, { title: title.trim() });
      setTitle(""); setOpen(false); onCreated();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("subjects.setup.error"));
    } finally { setLoading(false); }
  }

  if (!open) return <button type="button" onClick={() => setOpen(true)} className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-dashed border-[#B8CDBB] px-4 text-sm font-semibold text-[#315B4C] hover:bg-[#F1F5F1]"><Plus className="h-4 w-4" strokeWidth={1.8} /> {t("subjects.detail.addTopic")}</button>;
  return <form onSubmit={(event) => void submit(event)} className="rounded-2xl border border-[#DCE7DE] bg-[#F5F8F4] p-4"><label className="block text-sm font-medium">{t("subjects.detail.topicName")}<input autoFocus required value={title} onChange={(event) => setTitle(event.target.value)} className="mt-2 min-h-11 w-full rounded-xl border border-[#D8D8D0] bg-white px-3 py-2.5 outline-none focus:border-[#315B4C]" /></label>{error && <p className="mt-2 text-xs text-red-700">{error}</p>}<div className="mt-3 flex gap-2"><button type="submit" disabled={loading} className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#315B4C] px-4 text-sm font-semibold text-white disabled:opacity-50">{loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />} {t("subjects.detail.saveTopic")}</button><button type="button" onClick={() => setOpen(false)} className="min-h-11 rounded-xl px-4 text-sm font-semibold text-[#747C76]">{t("memory.cancel")}</button></div></form>;
}
