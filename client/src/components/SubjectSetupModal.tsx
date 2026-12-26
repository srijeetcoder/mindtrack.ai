import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, Check, FileText, Loader2, Plus, Sparkles, Trash2, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import en from "../locales/en.json";
import bn from "../locales/bn.json";
import { api, type Subject } from "../lib/api";
import { useModalFocus } from "../lib/useModalFocus";
import type { RecommendedSubject } from "./RecommendedSubjects";

type CatalogKey = keyof typeof en.subjects.catalog.items;

const CATALOG_ALIASES = new Map<string, string>();
for (const key of Object.keys(en.subjects.catalog.items) as CatalogKey[]) {
  CATALOG_ALIASES.set(en.subjects.catalog.items[key].name.trim().toLowerCase(), key);
  CATALOG_ALIASES.set(bn.subjects.catalog.items[key].name.trim().toLowerCase(), key);
}

function canonicalSubjectKey(name: string): string | undefined {
  return CATALOG_ALIASES.get(name.trim().toLowerCase());
}

interface SubjectSetupModalProps {
  open: boolean;
  preset?: RecommendedSubject;
  existingSubjects?: Subject[];
  onClose: () => void;
  onCreated: (subject: Subject) => void;
}

type DraftTopic = {
  title: string;
  description?: string;
  keyConcepts: string[];
  prerequisites: string[];
  learningObjectives: string[];
  learningOrder: number;
  subtopics: Array<{ title: string }>;
};

export function SubjectSetupModal({ open, preset, existingSubjects = [], onClose, onCreated }: SubjectSetupModalProps) {
  const { t, i18n } = useTranslation();
  const [mode, setMode] = useState<"manual" | "ai">("manual");
  const [name, setName] = useState("");
  const [academicLevel, setAcademicLevel] = useState("");
  const [goal, setGoal] = useState("");
  const [syllabus, setSyllabus] = useState("");
  const [topics, setTopics] = useState<DraftTopic[]>([]);
  const [proposalReady, setProposalReady] = useState(false);
  const [duplicateAcknowledged, setDuplicateAcknowledged] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [materialUrl,setMaterialUrl]=useState("");
  const [materialFile,setMaterialFile]=useState<File|null>(null);

  useEffect(() => {
    if (!open) return;
    setMode("manual");
    setName(preset?.name ?? "");
    setGoal(preset?.description ?? "");
    setAcademicLevel("");
    setSyllabus("");
    setTopics([]);
    setProposalReady(false);
    setDuplicateAcknowledged(false);
    setError(""); setMaterialUrl(""); setMaterialFile(null);
  }, [open, preset]);

  // CP30: initial focus (subject name), Tab trap, Escape, focus return.
  const dialogRef = useModalFocus<HTMLDivElement>(open, onClose, { escapeEnabled: !loading });
  useEffect(() => {
    if (!open) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = previousOverflow; };
  }, [open]);

  const duplicateSubject = useMemo(() => {
    const normalized = name.trim().toLowerCase();
    if (!normalized) return undefined;
    const canonical = canonicalSubjectKey(normalized);
    return existingSubjects.find((subject) => {
      const savedName = subject.name.trim().toLowerCase();
      if (savedName === normalized) return true;
      const savedCanonical = canonicalSubjectKey(savedName);
      return Boolean(canonical && savedCanonical && canonical === savedCanonical);
    });
  }, [existingSubjects, name]);

  if (!open) return null;
  const lang = i18n.language === "bn" ? "bn" : "en";
  const duplicateBlocked = Boolean(duplicateSubject) && !duplicateAcknowledged;

  async function createManual(e: React.FormEvent) {
    e.preventDefault();
    if (duplicateBlocked) return;
    setLoading(true);
    setError("");
    try {
      const trimmedGoal = goal.trim();
      const trimmedLevel = academicLevel.trim();
      const trimmedName = name.trim();
      const subject = await api.createSubject({
        name: trimmedName,
        academicLevel: trimmedLevel || undefined,
        learningGoal: trimmedGoal || undefined,
        description: trimmedGoal || undefined,
        preferredLang: lang,
        topics: topics
          .filter((item) => item.title.trim())
          .map((topic, index) => ({ title: topic.title.trim(), learningOrder: index })),
      });
      onCreated(await api.getSubject(subject.id));
    } catch (err) {
      setError(err instanceof Error && err.message && err.message !== "Internal server error" ? err.message : t("subjects.setup.error"));
    } finally {
      setLoading(false);
    }
  }

  async function analyze() {
    if (syllabus.trim().length < 20) {
      setError(t("subjects.topics.syllabusRequired"));
      return;
    }
    setLoading(true);
    setError("");
    try {
      const response = await api.analyzeSyllabus(syllabus, lang);
      setName(response.proposal.subject.name);
      setGoal(response.proposal.subject.learningGoal ?? "");
      setTopics(response.proposal.topics);
      setProposalReady(true);
      setDuplicateAcknowledged(false);
      setMode("manual");
    } catch {
      setError(t("subjects.setup.error"));
    } finally {
      setLoading(false);
    }
  }

  async function autoAddFromMaterial(){setLoading(true);setError("");try{let pdfBase64:string|undefined;if(materialFile){const buf=await materialFile.arrayBuffer();let bin="";const bytes=new Uint8Array(buf);for(let i=0;i<bytes.length;i+=32768)bin+=String.fromCharCode(...bytes.subarray(i,i+32768));pdfBase64=btoa(bin);}const result=await api.addSubjectFromMaterial({title:materialFile?.name||materialUrl||"Book / syllabus material",url:materialUrl.trim()||undefined,text:syllabus.trim()||undefined,pdfBase64});onCreated(await api.getSubject(result.subject.id));}catch(err){setError(err instanceof Error?err.message:t("subjects.setup.error"));}finally{setLoading(false);}}

  async function confirmAi() {
    if (duplicateBlocked) return;
    setLoading(true);
    setError("");
    try {
      const trimmedGoal = goal.trim();
      const trimmedLevel = academicLevel.trim();
      const subject = await api.confirmCurriculum({
        subject: {
          name: name.trim(),
          academicLevel: trimmedLevel || undefined,
          learningGoal: trimmedGoal || undefined,
          description: trimmedGoal || undefined,
          preferredLang: lang,
        },
        topics,
      });
      onCreated(await api.getSubject(subject.id));
    } catch {
      setError(t("subjects.setup.error"));
    } finally {
      setLoading(false);
    }
  }

  function addTopic() {
    setTopics((current) => [
      ...current,
      { title: "", keyConcepts: [], prerequisites: [], learningObjectives: [], learningOrder: current.length, subtopics: [] },
    ]);
  }

  return (
    <div
      ref={dialogRef}
      tabIndex={-1}
      className="fixed inset-0 z-50 flex items-center justify-center smooth-scroll overflow-y-auto bg-[#2a2d24]/45 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="subject-setup-title"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !loading) onClose();
      }}
    >
      <div className="my-4 w-full max-w-2xl rounded-[24px] border border-[#e3dfd2] bg-[#FFFDF6] p-5 shadow-2xl sm:p-7">
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-[.18em] text-[#3c4f3a]">{t("subjects.setup.eyebrow")}</p>
            <h2 id="subject-setup-title" className="mt-2 text-2xl font-semibold tracking-tight text-[#2a2d24]">{t("subjects.setup.title")}</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={loading}
            className="btn-icon"
            aria-label={t("subjects.setup.closeLabel")}
          >
            <X className="h-4 w-4" strokeWidth={1.8} />
          </button>
        </div>

        <div className="mt-6 grid grid-cols-2 rounded-xl bg-[#F5F4EF] p-1" role="tablist" aria-label={t("subjects.setup.title")}>
          <button
            type="button"
            role="tab"
            aria-selected={mode === "manual"}
            onClick={() => { setMode("manual"); setError(""); }}
            className={`min-h-11 rounded-lg text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3c4f3a] ${mode === "manual" ? "bg-white text-[#3c4f3a] shadow-sm" : "text-[#65685c] hover:text-[#2a2d24]"}`}
          >
            {t("subjects.setup.manual")}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === "ai"}
            onClick={() => { setMode("ai"); setError(""); }}
            className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-lg text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3c4f3a] ${mode === "ai" ? "bg-white text-[#3c4f3a] shadow-sm" : "text-[#65685c] hover:text-[#2a2d24]"}`}
          >
            <Sparkles className="h-4 w-4" strokeWidth={1.8} /> {t("subjects.setup.ai")}
          </button>
        </div>

        {mode === "ai" ? (
          <div className="mt-6 space-y-4">
            <label className="block text-sm font-medium text-[#2a2d24]">
              {t("subjects.setup.syllabus")}
              <textarea
                value={syllabus}
                onChange={(e) => setSyllabus(e.target.value)}
                rows={7}
                className="input-field mt-2 w-full px-3 py-3 text-sm"
                placeholder={t("subjects.setup.syllabusPlaceholder")}
              />
            </label>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block text-sm font-medium text-[#2a2d24]">Book / PYQ / syllabus link<input value={materialUrl} onChange={(e)=>setMaterialUrl(e.target.value)} placeholder="https://...pdf or book link" className="input-field mt-2 min-h-11 w-full px-3 py-2.5 text-sm"/></label>
              <label className="block text-sm font-medium text-[#2a2d24]">Upload book / PYQ PDF<input type="file" accept="application/pdf" onChange={(e)=>setMaterialFile(e.target.files?.[0]??null)} className="input-field mt-2 min-h-11 w-full px-3 py-2.5 text-sm"/></label>
            </div>
            <p className="text-xs text-[#65685c]">Core AI detects board, class, subject and chapter, creates the subject, and indexes the material for personalised board-pattern practice.</p>
            <div className="flex flex-wrap gap-3">
            <button type="button" disabled={loading || (!materialUrl.trim() && !materialFile && syllabus.trim().length<80)} onClick={()=>void autoAddFromMaterial()} className="btn-primary min-h-11 px-4 text-sm">{loading?<Loader2 className="h-4 w-4 animate-spin"/>:<Sparkles className="h-4 w-4"/>} Auto-add subject with core AI</button>
            <button type="button" disabled={loading || syllabus.trim().length < 20} onClick={() => void analyze()} className="btn-secondary min-h-11 px-4 text-sm">{loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileText className="h-4 w-4" />} {t("subjects.setup.analyze")}</button>
            </div>
            {error && <p role="alert" className="alert-error px-3 py-2 text-sm">{error}</p>}
          </div>
        ) : (
          <form onSubmit={proposalReady ? (e) => { e.preventDefault(); void confirmAi(); } : createManual} className="mt-6 space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="block text-sm font-medium text-[#2a2d24]">
                {t("subjects.setup.name")}
                <input
                  required
                  data-autofocus
                  value={name}
                  onChange={(e) => { setName(e.target.value); setDuplicateAcknowledged(false); }}
                  placeholder={t("subjects.setup.namePlaceholder")}
                  className="input-field mt-2 min-h-11 w-full px-3 py-2.5 text-sm"
                />
              </label>
              <label className="block text-sm font-medium text-[#2a2d24]">
                {t("subjects.setup.level")}
                <input
                  value={academicLevel}
                  onChange={(e) => setAcademicLevel(e.target.value)}
                  placeholder={t("subjects.setup.levelPlaceholder")}
                  className="input-field mt-2 min-h-11 w-full px-3 py-2.5 text-sm"
                />
              </label>
            </div>
            <label className="block text-sm font-medium text-[#2a2d24]">
              {t("subjects.setup.goal")}
              <textarea
                value={goal}
                onChange={(e) => setGoal(e.target.value)}
                rows={2}
                placeholder={t("subjects.setup.goalPlaceholder")}
                className="input-field mt-2 w-full px-3 py-3 text-sm"
              />
            </label>

            {duplicateSubject && (
              <div className="rounded-2xl border border-[#EAD9AD] bg-[#FFF8E6] p-4" role="alert">
                <div className="flex items-start gap-2.5">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#A46B10]" strokeWidth={1.9} />
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-[#6B4A12]">{t("subjects.setup.duplicateTitle")}</p>
                    <p className="mt-1 text-xs leading-relaxed text-[#7A5A1C]">{t("subjects.setup.duplicateCopy", { name: duplicateSubject.name })}</p>
                    <label className="mt-3 flex cursor-pointer items-start gap-2 text-xs font-medium text-[#6B4A12]">
                      <input
                        type="checkbox"
                        checked={duplicateAcknowledged}
                        onChange={(e) => setDuplicateAcknowledged(e.target.checked)}
                        className="mt-0.5 h-4 w-4 accent-[#3c4f3a]"
                      />
                      <span>{t("subjects.setup.duplicateConfirm")}</span>
                    </label>
                  </div>
                </div>
              </div>
            )}

            <div>
              <div className="flex items-center justify-between gap-2">
                <p className="text-sm font-medium text-[#2a2d24]">
                  {proposalReady ? t("subjects.setup.reviewTopics") : t("subjects.setup.optionalTopics")}
                </p>
                <button
                  type="button"
                  onClick={addTopic}
                  className="btn-quiet min-h-10 px-2.5 text-xs"
                >
                  <Plus className="h-4 w-4" strokeWidth={1.8} /> {t("subjects.setup.addTopic")}
                </button>
              </div>
              <div className="mt-2 space-y-2">
                {topics.map((topic, index) => (
                  <div key={`${index}-${topic.learningOrder}`} className="flex gap-2">
                    <input
                      aria-label={`${t("subjects.setup.topic")} ${index + 1}`}
                      value={topic.title}
                      placeholder={t("subjects.setup.topicPlaceholder")}
                      onChange={(e) => setTopics((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, title: e.target.value } : item))}
                      className="input-field min-h-11 min-w-0 flex-1 px-3 py-2.5 text-sm"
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
              </div>
            </div>

            {error && <p role="alert" className="alert-error px-3 py-2 text-sm">{error}</p>}
            <button
              type="submit"
              disabled={loading || duplicateBlocked}
              aria-busy={loading}
              className="btn-primary min-h-11 w-full px-4 text-sm"
            >
              {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
              {loading ? t("common.saving") : proposalReady ? t("subjects.setup.confirm") : t("subjects.setup.create")}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
