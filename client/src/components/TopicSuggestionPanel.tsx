import { useState } from "react";
import { Check, Loader2, Plus, Sparkles, Trash2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { api } from "../lib/api";

export function TopicSuggestionPanel({ subjectId, onCreated }: { subjectId: string; onCreated: () => void }) {
  const { t, i18n } = useTranslation();
  const [open, setOpen] = useState(false);
  const [source, setSource] = useState("");
  const [topics, setTopics] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function suggest() {
    if (source.trim().length < 20) {
      setError(t("subjects.topics.syllabusRequired"));
      return;
    }
    setLoading(true);
    setError("");
    try {
      const result = await api.analyzeSyllabus(source.trim(), i18n.language === "bn" ? "bn" : "en");
      const suggested = result.proposal.topics.flatMap((topic) => [topic.title, ...topic.subtopics.map((item) => item.title)]);
      setTopics(suggested);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("subjects.setup.error"));
    } finally {
      setLoading(false);
    }
  }

  async function save() {
    const validTopics = topics.map((topic) => topic.trim()).filter(Boolean);
    if (!validTopics.length) return;
    setSaving(true);
    setError("");
    try {
      for (const [learningOrder, title] of validTopics.entries()) {
        await api.createTopic(subjectId, { title, learningOrder });
      }
      setOpen(false);
      setSource("");
      setTopics([]);
      onCreated();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("subjects.setup.error"));
    } finally {
      setSaving(false);
    }
  }

  if (!open) {
    return <button type="button" onClick={() => setOpen(true)} className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-[#D4A45F] bg-[#FFF9E8] px-4 text-sm font-semibold text-[#8B6428]"><Sparkles className="h-4 w-4" strokeWidth={1.8} /> {t("subjects.topics.suggest")}</button>;
  }

  return <div className="rounded-2xl border border-[#EAD9AD] bg-[#FFFDF6] p-4">
    <p className="text-sm font-semibold">{t("subjects.topics.suggestTitle")}</p>
    <p className="mt-1 text-xs text-[#747C76]">{t("subjects.topics.suggestCopy")}</p>
    <textarea value={source} onChange={(event) => setSource(event.target.value)} rows={3} placeholder={t("subjects.topics.syllabusPlaceholder")} className="mt-3 w-full rounded-xl border border-[#E6E5DE] bg-white px-3 py-2.5 text-sm outline-none focus:border-[#315B4C]" />
    <button type="button" disabled={loading} onClick={() => void suggest()} className="mt-3 inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#315B4C] px-4 text-sm font-semibold text-white disabled:opacity-50">{loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />} {t("subjects.topics.generate")}</button>
    {topics.length > 0 && <div className="mt-4 space-y-2">
      <p className="text-xs font-bold uppercase tracking-wider text-[#315B4C]">{t("subjects.topics.review")}</p>
      {topics.map((topic, index) => <div key={`${index}-${topic}`} className="flex gap-2"><input value={topic} onChange={(event) => setTopics((current) => current.map((item, itemIndex) => itemIndex === index ? event.target.value : item))} className="min-h-11 min-w-0 flex-1 rounded-xl border border-[#E6E5DE] bg-white px-3 text-sm" /><button type="button" aria-label={t("subjects.setup.removeTopic")} onClick={() => setTopics((current) => current.filter((_, itemIndex) => itemIndex !== index))} className="grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-[#E6E5DE] text-[#747C76]"><Trash2 className="h-4 w-4" /></button></div>)}
      <button type="button" onClick={() => setTopics((current) => [...current, ""])} className="inline-flex min-h-11 items-center gap-2 text-xs font-semibold text-[#315B4C]"><Plus className="h-4 w-4" /> {t("subjects.setup.addTopic")}</button>
      <button type="button" disabled={saving} onClick={() => void save()} className="flex min-h-11 items-center gap-2 rounded-xl bg-[#315B4C] px-4 text-sm font-semibold text-white disabled:opacity-50">{saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />} {t("subjects.topics.save")}</button>
    </div>}
    {error && <p className="mt-3 text-xs text-red-700">{error}</p>}
  </div>;
}
