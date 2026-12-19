import { useState } from "react";
import { Check, Loader2, Plus, Sparkles, Trash2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { api } from "../lib/api";
import { asLanguage } from "../lib/format";
import { useToast } from "./Toast";

export function TopicSuggestionPanel({ subjectId, onCreated }: { subjectId: string; onCreated: () => void }) {
  const { t, i18n } = useTranslation();
  const toast = useToast();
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
      const result = await api.analyzeSyllabus(source.trim(), asLanguage(i18n.language));
      const suggested = result.proposal.topics.flatMap((topic) => [topic.title, ...topic.subtopics.map((item) => item.title)]);
      setTopics(suggested);
    } catch {
      setError(t("subjects.setup.error"));
    } finally {
      setLoading(false);
    }
  }

  async function save() {
    const validTopics = topics.map((topic) => topic.trim()).filter(Boolean);
    if (!validTopics.length || saving) return;
    setSaving(true);
    setError("");
    try {
      for (const [learningOrder, title] of validTopics.entries()) {
        await api.createTopic(subjectId, { title, learningOrder });
      }
      setOpen(false);
      setSource("");
      setTopics([]);
      toast.notify(t("subjects.library.topicAdded"), "success");
      onCreated();
    } catch {
      setError(t("subjects.setup.error"));
    } finally {
      setSaving(false);
    }
  }

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className="btn-warning min-h-11 px-4 text-sm">
        <Sparkles className="h-4 w-4" strokeWidth={1.8} /> {t("subjects.topics.suggest")}
      </button>
    );
  }

  return (
    <div className="rounded-2xl border border-[#EAD9AD] bg-[#FFFDF6] p-4">
      <p className="text-sm font-semibold text-[#252B29]">{t("subjects.topics.suggestTitle")}</p>
      <p className="mt-1 text-xs leading-relaxed text-[#747C76]">{t("subjects.topics.suggestCopy")}</p>
      <textarea
        value={source}
        onChange={(event) => setSource(event.target.value)}
        rows={3}
        placeholder={t("subjects.topics.syllabusPlaceholder")}
        className="input-field mt-3 w-full px-3 py-2.5 text-sm"
      />
      <button type="button" disabled={loading} aria-busy={loading} onClick={() => void suggest()} className="btn-primary mt-3 min-h-11 px-4 text-sm">
        {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
        {t("subjects.topics.generate")}
      </button>
      {topics.length > 0 && (
        <div className="mt-4 space-y-2">
          <p className="text-xs font-bold uppercase tracking-wider text-[#315B4C]">{t("subjects.topics.review")}</p>
          {topics.map((topic, index) => (
            <div key={`${index}-${topic}`} className="flex gap-2">
              <input
                aria-label={t("subjects.topics.topicLabel", { number: index + 1 })}
                value={topic}
                onChange={(event) => setTopics((current) => current.map((item, itemIndex) => itemIndex === index ? event.target.value : item))}
                className="input-field min-h-11 min-w-0 flex-1 px-3 text-sm"
              />
              <button
                type="button"
                aria-label={t("subjects.setup.removeTopic")}
                onClick={() => setTopics((current) => current.filter((_, itemIndex) => itemIndex !== index))}
                className="btn-destructive grid h-11 w-11 shrink-0 place-items-center rounded-xl"
              >
                <Trash2 className="h-4 w-4" strokeWidth={1.8} />
              </button>
            </div>
          ))}
          <button type="button" onClick={() => setTopics((current) => [...current, ""])} className="btn-quiet min-h-11 px-2.5 text-xs">
            <Plus className="h-4 w-4" /> {t("subjects.setup.addTopic")}
          </button>
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={saving} aria-busy={saving} onClick={() => void save()} className="btn-primary min-h-11 px-4 text-sm">
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
              {t("subjects.topics.save")}
            </button>
            <button type="button" onClick={() => { setOpen(false); setError(""); }} className="btn-secondary min-h-11 px-4 text-sm">
              {t("common.cancel")}
            </button>
          </div>
        </div>
      )}
      {error && <p role="alert" className="mt-3 text-xs font-medium text-[#A3392F]">{error}</p>}
    </div>
  );
}
