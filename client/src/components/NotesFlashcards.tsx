import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Camera, CheckCircle2, FileText, Layers, Loader2, RotateCcw } from "lucide-react";
import { api, type Flashcard, type StudyNote } from "../lib/api";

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
  const [title, setTitle] = useState("");
  const [text, setText] = useState("");
  const [topic, setTopic] = useState("");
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
      const [n, c] = await Promise.all([api.listNotes(), api.listFlashcards()]);
      setNotes(n.notes); setCards(c.flashcards);
    } catch {
      setLoadError(t("notes.loadError"));
    } finally {
      setLoading(false);
    }
  }, [t]);
  useEffect(() => { void load(); }, [load]);

  async function run(action: string, fn: () => Promise<void>) {
    setBusyAction(action); setError(null);
    try { await fn(); } catch (e) { setError(e instanceof Error ? e.message : t("notes.error")); }
    finally { setBusyAction(null); }
  }
  const analyzeText = () => run("analyze", async () => {
    const { note } = await api.createNote({ title: title.trim() || t("notes.untitled"), text, language: lang });
    setNotes((prev) => [note, ...prev.filter((n) => n.id !== note.id)]); setText("");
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
        <p className="mt-2 text-xs leading-relaxed text-[#65685c]">{t("notes.fileHint")}</p>
      </section>

      {loading ? (
        <p role="status" className="flex items-center gap-2 text-sm text-[#65685c]">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />{t("notes.loading")}
        </p>
      ) : !loadError && notes.length === 0 ? (
        <p className="empty-state">{t("notes.noNotes")}</p>
      ) : null}

      {notes.map((note) => (
        <article key={note.id} className={card}>
          <h3 className="font-semibold">{note.title}</h3>
          <p className="mt-2 text-sm leading-relaxed">{note.summary}</p>
          {note.extractedQuestion && <p className="mt-3 rounded-xl bg-[#f4f1e6] p-3 text-sm"><strong>{t("notes.question")}:</strong> {note.extractedQuestion}</p>}
          {note.hint && <p className="mt-2 text-sm"><strong>{t("notes.hint")}:</strong> {note.hint}</p>}
          {note.solutionSteps.length > 0 && <ol className="mt-2 list-decimal space-y-1 pl-5 text-sm">{note.solutionSteps.map((s, i) => <li key={i}>{s}</li>)}</ol>}
          {[["concepts", note.keyConcepts], ["traps", note.commonTraps], ["practice", note.practiceQuestions]].map(([key, items]) =>
            (items as string[]).length > 0 && (
              <div key={key as string} className="mt-3">
                <h4 className="text-xs font-bold uppercase tracking-wide text-[#3c4f3a]">{t(`notes.${key}`)}</h4>
                <ul className="mt-1 list-disc space-y-1 pl-5 text-sm">{(items as string[]).map((item, i) => <li key={i}>{item}</li>)}</ul>
              </div>
            ))}
          <button type="button" disabled={busy} onClick={() => makeCards(note)}
            aria-busy={busyAction === `makeCards:${note.id}`}
            className="btn-secondary mt-4 min-h-11 px-4 text-sm">
            {spinner(`makeCards:${note.id}`) ?? <Layers className="h-4 w-4" aria-hidden="true" />}{t("notes.makeCards")}
          </button>
        </article>
      ))}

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
