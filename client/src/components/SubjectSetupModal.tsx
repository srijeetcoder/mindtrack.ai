import { useEffect, useState } from "react";
import { Check, FileText, Loader2, Plus, Sparkles, Trash2, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { api, type Subject } from "../lib/api";
import type { RecommendedSubject } from "./RecommendedSubjects";

interface SubjectSetupModalProps {
  open: boolean;
  preset?: RecommendedSubject;
  onClose: () => void;
  onCreated: (subject: Subject) => void;
}

type DraftTopic = { title: string; description?: string; keyConcepts: string[]; prerequisites: string[]; learningObjectives: string[]; learningOrder: number; subtopics: Array<{ title: string }> };

export function SubjectSetupModal({ open, preset, onClose, onCreated }: SubjectSetupModalProps) {
  const { t, i18n } = useTranslation();
  const [mode, setMode] = useState<"manual" | "ai">("manual");
  const [name, setName] = useState("");
  const [academicLevel, setAcademicLevel] = useState("");
  const [goal, setGoal] = useState("");
  const [syllabus, setSyllabus] = useState("");
  const [topics, setTopics] = useState<DraftTopic[]>([]);
  const [proposalReady, setProposalReady] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open) return;
    setMode("manual"); setName(preset?.name ?? ""); setGoal(""); setAcademicLevel(""); setSyllabus(""); setTopics([]); setProposalReady(false); setError("");
  }, [open, preset]);

  if (!open) return null;
  const lang = i18n.language === "bn" ? "bn" : "en";

  async function createManual(e: React.FormEvent) {
    e.preventDefault(); setLoading(true); setError("");
    try {
      const subject = await api.createSubject({ name, academicLevel, learningGoal: goal, preferredLang: lang });
      for (const [index, topic] of topics.filter((item) => item.title.trim()).entries()) await api.createTopic(subject.id, { title: topic.title.trim(), learningOrder: index });
      onCreated(await api.getSubject(subject.id));
    } catch (err) { setError(err instanceof Error ? err.message : t("subjects.setup.error")); } finally { setLoading(false); }
  }

  async function analyze() {
    setLoading(true); setError("");
    try {
      const response = await api.analyzeSyllabus(syllabus, lang);
      setName(response.proposal.subject.name); setGoal(response.proposal.subject.learningGoal ?? ""); setTopics(response.proposal.topics); setProposalReady(true); setMode("manual");
    } catch (err) { setError(err instanceof Error ? err.message : t("subjects.setup.error")); } finally { setLoading(false); }
  }

  async function confirmAi() {
    setLoading(true); setError("");
    try {
      const subject = await api.confirmCurriculum({ subject: { name, academicLevel, learningGoal: goal, preferredLang: lang }, topics });
      onCreated(await api.getSubject(subject.id));
    } catch (err) { setError(err instanceof Error ? err.message : t("subjects.setup.error")); } finally { setLoading(false); }
  }

  function addTopic() { setTopics((current) => [...current, { title: "", keyConcepts: [], prerequisites: [], learningObjectives: [], learningOrder: current.length, subtopics: [] }]); }

  return <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-[#252B29]/35 p-4" role="dialog" aria-modal="true" aria-labelledby="subject-setup-title">
    <div className="my-4 w-full max-w-2xl rounded-[24px] border border-[#E6E5DE] bg-white p-5 shadow-2xl sm:p-7">
      <div className="flex items-start justify-between gap-4"><div><p className="text-[11px] font-bold uppercase tracking-[.18em] text-[#315B4C]">{t("subjects.setup.eyebrow")}</p><h2 id="subject-setup-title" className="mt-2 text-2xl font-semibold">{t("subjects.setup.title")}</h2></div><button type="button" onClick={onClose} className="grid h-11 w-11 place-items-center rounded-full border border-[#E6E5DE]" aria-label={t("common.close")}><X className="h-4 w-4" strokeWidth={1.8} /></button></div>
      <div className="mt-6 grid grid-cols-2 rounded-xl bg-[#F5F4EF] p-1"><button type="button" onClick={() => setMode("manual")} className={`min-h-11 rounded-lg text-sm font-semibold ${mode === "manual" ? "bg-white text-[#315B4C] shadow-sm" : "text-[#747C76]"}`}>{t("subjects.setup.manual")}</button><button type="button" onClick={() => setMode("ai")} className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-lg text-sm font-semibold ${mode === "ai" ? "bg-white text-[#315B4C] shadow-sm" : "text-[#747C76]"}`}><Sparkles className="h-4 w-4" strokeWidth={1.8} /> {t("subjects.setup.ai")}</button></div>
      {mode === "ai" ? <div className="mt-6 space-y-4"><label className="block text-sm font-medium">{t("subjects.setup.syllabus")}<textarea value={syllabus} onChange={(e) => setSyllabus(e.target.value)} rows={7} className="mt-2 w-full rounded-xl border border-[#D8D8D0] px-3 py-3 text-sm outline-none focus:border-[#315B4C] focus:ring-2 focus:ring-[#DCE7DE]" placeholder={t("subjects.setup.syllabusPlaceholder")} /></label><button type="button" disabled={loading || syllabus.trim().length < 20} onClick={() => void analyze()} className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#315B4C] px-4 text-sm font-semibold text-white disabled:opacity-50">{loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileText className="h-4 w-4" />} {t("subjects.setup.analyze")}</button></div> : <form onSubmit={proposalReady ? (e) => { e.preventDefault(); void confirmAi(); } : createManual} className="mt-6 space-y-4">
        <div className="grid gap-4 sm:grid-cols-2"><label className="block text-sm font-medium">{t("subjects.setup.name")}<input required value={name} onChange={(e) => setName(e.target.value)} className="mt-2 min-h-11 w-full rounded-xl border border-[#D8D8D0] px-3 py-2.5 outline-none focus:border-[#315B4C]" /></label><label className="block text-sm font-medium">{t("subjects.setup.level")}<input value={academicLevel} onChange={(e) => setAcademicLevel(e.target.value)} placeholder={t("subjects.setup.levelPlaceholder")} className="mt-2 min-h-11 w-full rounded-xl border border-[#D8D8D0] px-3 py-2.5 outline-none focus:border-[#315B4C]" /></label></div>
        <label className="block text-sm font-medium">{t("subjects.setup.goal")}<textarea value={goal} onChange={(e) => setGoal(e.target.value)} rows={2} className="mt-2 w-full rounded-xl border border-[#D8D8D0] px-3 py-3 outline-none focus:border-[#315B4C]" /></label>
        <div><div className="flex items-center justify-between"><p className="text-sm font-medium">{proposalReady ? t("subjects.setup.reviewTopics") : t("subjects.setup.optionalTopics")}</p><button type="button" onClick={addTopic} className="inline-flex min-h-11 items-center gap-1 text-xs font-semibold text-[#315B4C]"><Plus className="h-4 w-4" /> {t("subjects.setup.addTopic")}</button></div><div className="mt-2 space-y-2">{topics.map((topic, index) => <div key={`${index}-${topic.learningOrder}`} className="flex gap-2"><input aria-label={`${t("subjects.setup.topic")} ${index + 1}`} value={topic.title} onChange={(e) => setTopics((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, title: e.target.value } : item))} className="min-h-11 flex-1 rounded-xl border border-[#D8D8D0] px-3 py-2.5 text-sm" /><button type="button" aria-label={t("subjects.setup.removeTopic")} onClick={() => setTopics((current) => current.filter((_, itemIndex) => itemIndex !== index))} className="grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-[#E6E5DE] text-[#747C76] hover:text-red-700"><Trash2 className="h-4 w-4" /></button></div>)}</div></div>
        {error && <p className="rounded-xl bg-[#FDECEC] px-3 py-2 text-sm text-red-700">{error}</p>}<button disabled={loading} className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#315B4C] px-4 text-sm font-semibold text-white disabled:opacity-50">{loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />} {proposalReady ? t("subjects.setup.confirm") : t("subjects.setup.create")}</button>
      </form>}
      {error && mode === "ai" && <p className="mt-4 rounded-xl bg-[#FDECEC] px-3 py-2 text-sm text-red-700">{error}</p>}
    </div>
  </div>;
}
