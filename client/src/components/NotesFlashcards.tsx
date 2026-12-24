import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Camera, FileText, Layers, Loader2, RotateCcw } from "lucide-react";
import { api, type Flashcard, type StudyNote } from "../lib/api";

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
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [index, setIndex] = useState(0);
  const [flipped, setFlipped] = useState(false);

  const load = useCallback(async () => {
    try {
      const [n, c] = await Promise.all([api.listNotes(), api.listFlashcards()]);
      setNotes(n.notes); setCards(c.flashcards);
    } catch { /* empty states below */ }
  }, []);
  useEffect(() => { void load(); }, [load]);

  async function run(fn: () => Promise<void>) {
    setBusy(true); setError(null);
    try { await fn(); } catch (e) { setError(e instanceof Error ? e.message : t("notes.error")); }
    finally { setBusy(false); }
  }
  const analyzeText = () => run(async () => {
    const { note } = await api.createNote({ title: title.trim() || t("notes.untitled"), text, language: lang });
    setNotes((prev) => [note, ...prev.filter((n) => n.id !== note.id)]); setText("");
  });
  const analyzeFile = (file: File | undefined) => {
    if (!file) return;
    if (file.type === "application/pdf") { setError(t("notes.pdfUnsupported")); return; }
    void run(async () => {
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
  const makeCards = (note: StudyNote) => run(async () => {
    const { flashcards } = await api.noteFlashcards(note.id, lang);
    setCards((prev) => [...flashcards, ...prev.filter((c) => !flashcards.some((f) => f.id === c.id))]);
    setIndex(0); setFlipped(false);
  });
  const generate = (source: "topic" | "misconceptions") => run(async () => {
    const { flashcards } = await api.generateFlashcards({ source, topic: topic.trim() || undefined, language: lang });
    setCards((prev) => [...flashcards, ...prev]); setIndex(0); setFlipped(false);
  });
  const review = (result: "know" | "learning") => {
    const card = cards[index]; if (!card) return;
    void run(async () => {
      const { flashcard } = await api.reviewFlashcard(card.id, result);
      setCards((prev) => prev.map((c) => c.id === card.id ? flashcard : c));
      setFlipped(false); setIndex((i) => Math.min(i + 1, cards.length - 1));
    });
  };
  const card = cards[index];
  const dueCount = cards.filter((c) => new Date(c.dueAt) <= new Date()).length;

  return (
    <div className="space-y-6">
      {error && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">{error}</p>}
      <section className="rounded-2xl border border-[#e3dfd2] bg-white/70 p-5">
        <h2 className="flex items-center gap-2 font-semibold"><FileText className="h-5 w-5" />{t("notes.title")}</h2>
        <p className="mt-1 text-sm text-[#65685c]">{t("notes.subtitle")}</p>
        <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder={t("notes.titlePlaceholder")}
          className="mt-4 min-h-11 w-full rounded-xl border border-[#e3dfd2] bg-white px-3 text-base" />
        <textarea value={text} onChange={(e) => setText(e.target.value)} placeholder={t("notes.textPlaceholder")} rows={5}
          className="mt-3 w-full rounded-xl border border-[#e3dfd2] bg-white px-3 py-2 text-base" />
        <div className="mt-3 flex flex-wrap gap-2">
          <button disabled={busy || text.trim().length < 20} onClick={analyzeText} className="btn-primary min-h-11 px-4 text-sm disabled:opacity-50">
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}{t("notes.analyze")}
          </button>
          <label className="btn-secondary inline-flex min-h-11 cursor-pointer items-center gap-2 px-4 text-sm">
            <Camera className="h-4 w-4" />{t("notes.upload")}
            <input type="file" accept=".txt,.md,text/plain,text/markdown,image/jpeg,image/png,image/webp" className="sr-only"
              onChange={(e) => { analyzeFile(e.target.files?.[0]); e.target.value = ""; }} />
          </label>
        </div>
        <p className="mt-2 text-xs text-[#65685c]">{t("notes.fileHint")}</p>
      </section>

      {notes.map((note) => (
        <article key={note.id} className="rounded-2xl border border-[#e3dfd2] bg-white/70 p-5">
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
          <button disabled={busy} onClick={() => makeCards(note)} className="btn-secondary mt-4 min-h-11 px-4 text-sm disabled:opacity-50">
            <Layers className="h-4 w-4" />{t("notes.makeCards")}
          </button>
        </article>
      ))}

      <section className="rounded-2xl border border-[#e3dfd2] bg-white/70 p-5">
        <h2 className="flex items-center gap-2 font-semibold"><Layers className="h-5 w-5" />{t("notes.flashcards")}</h2>
        <p className="mt-1 text-sm text-[#65685c]">{t("notes.due", { count: dueCount })}</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <input value={topic} onChange={(e) => setTopic(e.target.value)} placeholder={t("notes.topicPlaceholder")}
            className="min-h-11 flex-1 rounded-xl border border-[#e3dfd2] bg-white px-3 text-base" />
          <button disabled={busy || !topic.trim()} onClick={() => generate("topic")} className="btn-primary min-h-11 px-4 text-sm disabled:opacity-50">{t("notes.fromTopic")}</button>
          <button disabled={busy} onClick={() => generate("misconceptions")} className="btn-secondary min-h-11 px-4 text-sm disabled:opacity-50">{t("notes.fromMistakes")}</button>
        </div>
        {card ? (
          <div className="mt-4">
            <button onClick={() => setFlipped((f) => !f)} aria-label={t("notes.flip")}
              className="flex min-h-44 w-full flex-col items-center justify-center rounded-2xl border border-[#d8d2bf] bg-[#FFFDF6] p-6 text-center shadow-sm">
              <span className="text-xs font-bold uppercase tracking-wide text-[#3c4f3a]">{card.topic} · {index + 1}/{cards.length}</span>
              <span className="mt-3 text-lg font-medium">{flipped ? card.back : card.front}</span>
              <span className="mt-3 inline-flex items-center gap-1 text-xs text-[#65685c]"><RotateCcw className="h-3 w-3" />{t("notes.flip")}</span>
            </button>
            <div className="mt-3 flex gap-2">
              <button disabled={busy} onClick={() => review("learning")} className="btn-secondary min-h-11 flex-1 text-sm">{t("notes.learning")}</button>
              <button disabled={busy} onClick={() => review("know")} className="btn-primary min-h-11 flex-1 text-sm">{t("notes.know")}</button>
            </div>
          </div>
        ) : <p className="mt-4 text-sm text-[#65685c]">{t("notes.noCards")}</p>}
      </section>
    </div>
  );
}
