import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Camera, CheckCircle2, ChevronDown, Copy, Download, FileText, Layers, Loader2, Pencil, RotateCcw, Save, Trash2 } from "lucide-react";
import { api, type Flashcard, type StudyNote } from "../lib/api";
import { downloadText, noteLatex, noteMarkdown, noteSlug, printNotePdf } from "../lib/noteExport";

// CP30: same card recipe as BatchNetwork / PeerChat.
const card =
  "rounded-[22px] border border-[#e3dfd2] bg-white/80 p-5 shadow-[0_8px_28px_rgba(42,45,36,.045)] backdrop-blur-[14px] sm:p-6";
const labelCls = "block text-[13px] font-semibold text-[#2a2d24]";

const readBase64 = (file: File) => new Promise<string>((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");
  reader.onerror = reject;
  reader.readAsDataURL(file);
});

export function NotesFlashcards() {
  const { t, i18n } = useTranslation();
  const lang = i18n.language.startsWith("bn") ? "bn" : "en";
  const [notes, setNotes] = useState<StudyNote[]>([]);
  const [cards, setCards] = useState<Flashcard[]>([]);
  const [draft] = useState(() => {
    try { return JSON.parse(localStorage.getItem("mindtrack-notes-draft") ?? "{}") as { title?: string; text?: string; topic?: string }; }
    catch { return {}; }
  });
  const [title, setTitle] = useState(draft.title ?? "");
  const [text, setText] = useState(draft.text ?? "");
  const [topic, setTopic] = useState(draft.topic ?? "");
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  // Per-action busy key so only the clicked button spins.
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [index, setIndex] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [reviewDone, setReviewDone] = useState(false);
  const busy = busyAction !== null;

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const [n, c, me] = await Promise.all([api.listNotes(), api.listFlashcards(), api.me().catch(() => null)]);
      setNotes(n.notes); setCards(c.flashcards); setCurrentUserId(me?.user.id ?? null);
    } catch {
      setLoadError(t("notes.loadError"));
    } finally {
      setLoading(false);
    }
  }, [t]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    localStorage.setItem("mindtrack-notes-draft", JSON.stringify({ title, text, topic }));
  }, [title, text, topic]);

  async function run(action: string, fn: () => Promise<void>) {
    setBusyAction(action); setError(null);
    try { await fn(); } catch (e) { setError(e instanceof Error ? e.message : t("notes.error")); }
    finally { setBusyAction(null); }
  }
  const analyzeText = () => run("analyze", async () => {
    const { note } = await api.createNote({ title: title.trim() || t("notes.untitled"), text, language: lang });
    setNotes((prev) => [note, ...prev.filter((n) => n.id !== note.id)]); setText(""); setExpanded(new Set([note.id]));
  });
  const analyzeFile = (file: File | undefined) => {
    if (!file) return;
    if (file.type === "application/pdf") { setError(t("notes.pdfUnsupported")); return; }
    void run("upload", async () => {
      const name = title.trim() || file.name.replace(/\.[^.]+$/, "");
      if (["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
        if (file.size > 3 * 1024 * 1024) throw new Error(t("notes.fileError"));
        const { note } = await api.createNote({ title: name, mimeType: file.type, imageBase64: await readBase64(file), language: lang });
        setNotes((prev) => [note, ...prev.filter((n) => n.id !== note.id)]);
      } else if (file.type.startsWith("text/") || /\.(txt|md)$/i.test(file.name)) {
        const content = await file.text();
        const { note } = await api.createNote({ title: name, text: content, language: lang });
        setNotes((prev) => [note, ...prev.filter((n) => n.id !== note.id)]);
      } else throw new Error(t("notes.fileError"));
    });
  };
  const makeCards = (note: StudyNote) => run(`makeCards:${note.id}`, async () => {
    const { flashcards } = await api.noteFlashcards(note.id, lang);
    setCards((prev) => [...flashcards, ...prev.filter((c) => !flashcards.some((f) => f.id === c.id))]);
    setIndex(0); setFlipped(false); setReviewDone(false);
  });
  const generate = (source: "topic" | "misconceptions") => run(source, async () => {
    const { flashcards } = await api.generateFlashcards({ source, topic: topic.trim() || undefined, language: lang });
    setCards((prev) => [...flashcards, ...prev]); setIndex(0); setFlipped(false); setReviewDone(false);
  });
  const review = (result: "know" | "learning") => {
    const current = cards[index]; if (!current) return;
    void run("review", async () => {
      const { flashcard } = await api.reviewFlashcard(current.id, result);
      setCards((prev) => prev.map((c) => c.id === current.id ? flashcard : c));
      setFlipped(false);
      if (index + 1 >= cards.length) setReviewDone(true);
      else setIndex(index + 1);
    });
  };
  const toggleNote = (id: string) => setExpanded((prev) => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });
  const copyNote = async (note: StudyNote) => {
    await navigator.clipboard.writeText(noteMarkdown(note));
    setCopiedId(note.id); setTimeout(() => setCopiedId(null), 1600);
  };
  const saveTitle = (note: StudyNote) => run(`rename:${note.id}`, async () => {
    const { note: saved } = await api.renameNote(note.id, editTitle.trim());
    setNotes((prev) => prev.map((n) => n.id === note.id ? saved : n));
    setEditingId(null);
  });
  const removeNote = (note: StudyNote) => {
    if (!window.confirm(t("notes.deleteConfirm"))) return;
    void run(`delete:${note.id}`, async () => {
      await api.deleteNote(note.id);
      setNotes((prev) => prev.filter((n) => n.id !== note.id));
    });
  };
  const exportAll = () => downloadText(
    "mindtrack-saved-notes.md",
    notes.map(noteMarkdown).join("\n\n---\n\n"),
    "text/markdown;charset=utf-8",
  );
  const restartReview = () => { setIndex(0); setFlipped(false); setReviewDone(false); };
  const currentCard = cards[index];
  const dueCount = cards.filter((c) => new Date(c.dueAt) <= new Date()).length;
  const spinner = (action: string) =>
    busyAction === action ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : null;

  return (
    <div className="space-y-5">
      {error && <p role="alert" className="alert-error px-4 py-3 text-sm">{error}</p>}
      {loadError && (
        <div role="alert" className="alert-error flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm">
          <span>{loadError}</span>
          <button type="button" onClick={() => void load()} className="btn-secondary min-h-11 px-4 text-sm">
            <RotateCcw className="h-4 w-4" aria-hidden="true" />{t("common.retry")}
          </button>
        </div>
      )}
      <section className={card} aria-labelledby="notes-heading">
        <h2 id="notes-heading" className="flex items-center gap-2 text-lg font-semibold">
          <FileText className="h-5 w-5 text-[#3c4f3a]" aria-hidden="true" />{t("notes.title")}
        </h2>
        <p className="mt-1 text-sm leading-relaxed text-[#65685c]">{t("notes.subtitle")}</p>
        <div className="mt-4">
          <label htmlFor="notes-title" className={labelCls}>{t("notes.titleLabel")}</label>
          <input id="notes-title" data-allow-paste value={title} onChange={(e) => setTitle(e.target.value)}
            placeholder={t("notes.titlePlaceholder")} maxLength={200}
            className="input-field mt-1.5 min-h-11 w-full px-3.5 py-2.5 text-sm" />
        </div>
        <div className="mt-3">
          <label htmlFor="notes-text" className={labelCls}>{t("notes.textLabel")}</label>
          <textarea id="notes-text" data-allow-paste value={text} onChange={(e) => setText(e.target.value)}
            placeholder={t("notes.textPlaceholder")} rows={5}
            className="input-field mt-1.5 w-full resize-y px-3.5 py-2.5 text-sm" />
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" disabled={busy || text.trim().length < 20} onClick={analyzeText}
            aria-busy={busyAction === "analyze"} className="btn-primary min-h-11 px-4 text-sm">
            {spinner("analyze")}{t("notes.analyze")}
          </button>
          <label aria-busy={busyAction === "upload"}
            className={`btn-secondary inline-flex min-h-11 items-center gap-2 px-4 text-sm ${busy ? "cursor-not-allowed opacity-50" : "cursor-pointer"}`}>
            {spinner("upload") ?? <Camera className="h-4 w-4" aria-hidden="true" />}{t("notes.upload")}
            <input type="file" disabled={busy} accept=".txt,.md,text/plain,text/markdown,image/jpeg,image/png,image/webp" className="sr-only"
              onChange={(e) => { analyzeFile(e.target.files?.[0]); e.target.value = ""; }} />
          </label>
        </div>
        <p className="mt-2 text-xs leading-relaxed text-[#65685c]">{t("notes.fileHint")} · {t("notes.draftSaved")}</p>
      </section>

      {loading ? (
        <p role="status" className="flex items-center gap-2 text-sm text-[#65685c]">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />{t("notes.loading")}
        </p>
      ) : !loadError && notes.length === 0 ? (
        <p className="empty-state">{t("notes.noNotes")}</p>
      ) : null}

      {notes.length > 0 && (
        <section aria-labelledby="saved-notes-heading">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 id="saved-notes-heading" className="text-base font-semibold">
              {t("notes.savedNotes")} <span className="text-sm font-normal text-[#65685c]">· {t("notes.savedCount", { count: notes.length })}</span>
            </h2>
            <button type="button" onClick={exportAll} className="btn-secondary min-h-11 px-4 text-sm">
              <Download className="h-4 w-4" aria-hidden="true" />{t("notes.exportAll")}
            </button>
          </div>
          <div className="grid items-start gap-3 sm:grid-cols-2">
            {notes.map((note) => {
              const open = expanded.has(note.id);
              const mine = currentUserId === note.ownerId;
              return (
                <article key={note.id} className={`${card} !p-4 ${open ? "sm:col-span-2" : ""}`}>
                  <button type="button" onClick={() => toggleNote(note.id)} aria-expanded={open}
                    className="flex w-full items-start justify-between gap-3 text-left">
                    <span className="min-w-0">
                      <span className="block truncate font-semibold">{note.title}</span>
                      <span className="mt-0.5 block text-xs text-[#65685c]">
                        {new Date(note.createdAt).toLocaleDateString()} · {note.sourceType}
                      </span>
                      {!open && <span className="mt-2 line-clamp-2 block text-sm leading-relaxed text-[#4c5044]">{note.summary}</span>}
                    </span>
                    <span className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-[#3c4f3a]">
                      {open ? t("notes.collapse") : t("notes.expand")}
                      <ChevronDown className={`h-4 w-4 transition-transform ${open ? "rotate-180" : ""}`} aria-hidden="true" />
                    </span>
                  </button>
                  {open && (
                    <div className="mt-3 border-t border-[#e3dfd2] pt-3">
                      <p className="text-sm leading-relaxed">{note.summary}</p>
                      {note.extractedQuestion && <p className="mt-3 rounded-xl bg-[#f4f1e6] p-3 text-sm"><strong>{t("notes.question")}:</strong> {note.extractedQuestion}</p>}
                      {note.hint && <p className="mt-2 text-sm"><strong>{t("notes.hint")}:</strong> {note.hint}</p>}
                      {note.solutionSteps.length > 0 && <ol className="mt-2 list-decimal space-y-1 pl-5 text-sm">{note.solutionSteps.map((step, i) => <li key={i}>{step}</li>)}</ol>}
                      {([["concepts", note.keyConcepts], ["traps", note.commonTraps], ["practice", note.practiceQuestions]] as const).map(([key, items]) =>
                        items.length > 0 && (
                          <div key={key} className="mt-3">
                            <h4 className="text-xs font-bold uppercase tracking-wide text-[#3c4f3a]">{t(`notes.${key}`)}</h4>
                            <ul className="mt-1 list-disc space-y-1 pl-5 text-sm">{items.map((item, i) => <li key={i}>{item}</li>)}</ul>
                          </div>
                        ))}
                      {note.contentText && (
                        <details className="mt-3">
                          <summary className="cursor-pointer text-sm font-semibold text-[#3c4f3a]">{t("notes.originalNotes")}</summary>
                          <p className="mt-2 whitespace-pre-wrap rounded-xl bg-[#faf8f1] p-3 text-sm leading-relaxed">{note.contentText}</p>
                        </details>
                      )}
                      {editingId === note.id ? (
                        <div className="mt-4 flex flex-wrap gap-2">
                          <input value={editTitle} onChange={(e) => setEditTitle(e.target.value)} maxLength={160}
                            aria-label={t("notes.titleLabel")} className="input-field min-h-11 min-w-0 flex-1 px-3.5 py-2.5 text-sm" />
                          <button type="button" disabled={busy || !editTitle.trim()} onClick={() => saveTitle(note)} className="btn-primary min-h-11 px-4 text-sm">
                            <Save className="h-4 w-4" aria-hidden="true" />{t("notes.saveTitle")}
                          </button>
                        </div>
                      ) : null}
                      <div className="mt-4 flex flex-wrap gap-2">
                        <button type="button" onClick={() => { if (!printNotePdf(note)) setError(t("notes.popupBlocked")); }} className="btn-primary min-h-11 px-4 text-sm">
                          <Download className="h-4 w-4" aria-hidden="true" />{t("notes.downloadPdf")}
                        </button>
                        <button type="button" onClick={() => downloadText(`${noteSlug(note.title)}.tex`, noteLatex(note), "application/x-tex;charset=utf-8")} className="btn-secondary min-h-11 px-4 text-sm">
                          {t("notes.downloadTex")}
                        </button>
                        <button type="button" onClick={() => downloadText(`${noteSlug(note.title)}.md`, noteMarkdown(note), "text/markdown;charset=utf-8")} className="btn-secondary min-h-11 px-4 text-sm">
                          {t("notes.downloadMd")}
                        </button>
                        <button type="button" onClick={() => downloadText(`${noteSlug(note.title)}.txt`, noteMarkdown(note))} className="btn-secondary min-h-11 px-4 text-sm">
                          {t("notes.downloadTxt")}
                        </button>
                        <button type="button" onClick={() => void copyNote(note)} className="btn-secondary min-h-11 px-4 text-sm">
                          <Copy className="h-4 w-4" aria-hidden="true" />{copiedId === note.id ? t("notes.copied") : t("notes.copyNote")}
                        </button>
                        <button type="button" disabled={busy} onClick={() => makeCards(note)}
                          aria-busy={busyAction === `makeCards:${note.id}`} className="btn-secondary min-h-11 px-4 text-sm">
                          {spinner(`makeCards:${note.id}`) ?? <Layers className="h-4 w-4" aria-hidden="true" />}{t("notes.makeCards")}
                        </button>
                        {mine && editingId !== note.id && (
                          <button type="button" onClick={() => { setEditingId(note.id); setEditTitle(note.title); }} className="btn-secondary min-h-11 px-4 text-sm">
                            <Pencil className="h-4 w-4" aria-hidden="true" />{t("notes.rename")}
                          </button>
                        )}
                        {mine && (
                          <button type="button" disabled={busy} onClick={() => removeNote(note)} className="btn-secondary min-h-11 px-4 text-sm text-red-800">
                            <Trash2 className="h-4 w-4" aria-hidden="true" />{t("notes.deleteNote")}
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        </section>
      )}

      <section className={card} aria-labelledby="flashcards-heading">
        <h2 id="flashcards-heading" className="flex items-center gap-2 text-lg font-semibold">
          <Layers className="h-5 w-5 text-[#3c4f3a]" aria-hidden="true" />{t("notes.flashcards")}
        </h2>
        <p className="mt-1 text-sm leading-relaxed text-[#65685c]">{t("notes.due", { count: dueCount })}</p>
        <div className="mt-3">
          <label htmlFor="flashcard-topic" className={labelCls}>{t("notes.topicLabel")}</label>
          <div className="mt-1.5 flex flex-wrap gap-2">
            <input id="flashcard-topic" data-allow-paste value={topic} onChange={(e) => setTopic(e.target.value)}
              placeholder={t("notes.topicPlaceholder")} maxLength={120}
              className="input-field min-h-11 min-w-0 flex-1 px-3.5 py-2.5 text-sm" />
            <button type="button" disabled={busy || !topic.trim()} onClick={() => generate("topic")}
              aria-busy={busyAction === "topic"} className="btn-primary min-h-11 px-4 text-sm">
              {spinner("topic")}{t("notes.fromTopic")}
            </button>
            <button type="button" disabled={busy} onClick={() => generate("misconceptions")}
              aria-busy={busyAction === "misconceptions"} className="btn-secondary min-h-11 px-4 text-sm">
              {spinner("misconceptions")}{t("notes.fromMistakes")}
            </button>
          </div>
        </div>
        {loading ? (
          <p role="status" className="mt-4 flex items-center gap-2 text-sm text-[#65685c]">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />{t("notes.loading")}
          </p>
        ) : reviewDone && cards.length > 0 ? (
          <div role="status" className="empty-state mt-4">
            <CheckCircle2 className="mx-auto h-8 w-8 text-[#3c4f3a]" aria-hidden="true" />
            <p className="mt-2 font-semibold text-[#2a2d24]">{t("notes.reviewDone")}</p>
            <p className="mt-1">{t("notes.reviewDoneCopy", { count: cards.length })}</p>
            <button type="button" onClick={restartReview} className="btn-secondary mt-4 min-h-11 px-4 text-sm">
              <RotateCcw className="h-4 w-4" aria-hidden="true" />{t("notes.reviewAgain")}
            </button>
          </div>
        ) : currentCard ? (
          <div className="mt-4">
            <button type="button" onClick={() => setFlipped((f) => !f)}
              aria-pressed={flipped}
              aria-label={`${t("notes.flip")} — ${flipped ? t("notes.cardBack") : t("notes.cardFront")}`}
              className="block min-h-44 w-full rounded-[22px] text-center [perspective:1200px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3c4f3a] focus-visible:ring-offset-2">
              <span
                className="relative block min-h-44 transition-transform duration-500 [transform-style:preserve-3d] motion-reduce:transition-none"
                style={{ transform: flipped ? "rotateY(180deg)" : "rotateY(0deg)" }}
              >
                {([
                  { side: "front", text: currentCard.front, hidden: flipped },
                  { side: "back", text: currentCard.back, hidden: !flipped },
                ] as const).map((face) => (
                  <span key={face.side} aria-hidden={face.hidden}
                    className="absolute inset-0 flex flex-col items-center justify-center rounded-[22px] border border-[#d8d2bf] bg-[#FFFDF6] p-6 shadow-[0_8px_28px_rgba(42,45,36,.045)] [backface-visibility:hidden]"
                    style={face.side === "back" ? { transform: "rotateY(180deg)" } : undefined}>
                    <span className="text-xs font-bold uppercase tracking-wide text-[#3c4f3a]">
                      {currentCard.topic} · {index + 1}/{cards.length} · {t(face.side === "front" ? "notes.cardFront" : "notes.cardBack")}
                    </span>
                    <span className="mt-3 text-lg font-medium leading-relaxed">{face.text}</span>
                    <span className="mt-3 inline-flex items-center gap-1 text-xs text-[#65685c]">
                      <RotateCcw className="h-3 w-3" aria-hidden="true" />{t("notes.flip")}
                    </span>
                  </span>
                ))}
              </span>
            </button>
            <div className="mt-3 flex gap-2" aria-busy={busyAction === "review"}>
              <button type="button" disabled={busy} onClick={() => review("learning")} className="btn-secondary min-h-11 flex-1 text-sm">
                {spinner("review")}{t("notes.learning")}
              </button>
              <button type="button" disabled={busy} onClick={() => review("know")} className="btn-primary min-h-11 flex-1 text-sm">
                {t("notes.know")}
              </button>
            </div>
          </div>
        ) : !loadError ? (
          <p className="empty-state mt-4">{t("notes.noCards")}</p>
        ) : null}
      </section>
    </div>
  );
}
