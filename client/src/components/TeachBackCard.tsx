import { useEffect, useRef, useState } from "react";
import { MathText } from "./MathText";
import { useTranslation } from "react-i18next";
import { Loader2, MessagesSquare, Mic, Square } from "lucide-react";
import { api, type TeachBackResponse } from "../lib/api";
import { asLanguage } from "../lib/format";

export function TeachBackCard({ misconceptionId, onDone }: { misconceptionId: string; onDone?: () => void }) {
  const { t, i18n } = useTranslation();
  const lang = asLanguage(i18n.language);
  const [explanation, setExplanation] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<TeachBackResponse | null>(null);
  const [listening, setListening] = useState(false);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const recognitionRef = useRef<{ stop: () => void } | null>(null);
  type SpeechRecognitionCtor = new () => {
    lang: string; interimResults: boolean; continuous: boolean;
    onresult: ((e: { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
    onerror: (() => void) | null; onend: (() => void) | null; start: () => void; stop: () => void;
  };
  function toggleVoice() {
    if (listening) { recognitionRef.current?.stop(); return; }
    const w = window as unknown as { SpeechRecognition?: SpeechRecognitionCtor; webkitSpeechRecognition?: SpeechRecognitionCtor };
    const Ctor = w.SpeechRecognition ?? w.webkitSpeechRecognition;
    if (!Ctor) { setVoiceError(t("teachBack.voiceUnsupported")); return; }
    const rec = new Ctor();
    rec.lang = lang === "bn" ? "bn-IN" : "en-IN"; rec.interimResults = true; rec.continuous = true;
    rec.onresult = (e) => {
      let finalText = "";
      for (let i = e.resultIndex; i < e.results.length; i++) if (e.results[i].isFinal) finalText += e.results[i][0].transcript;
      if (finalText) setExplanation(prev => `${prev}${prev && !prev.endsWith(" ") ? " " : ""}${finalText}`.slice(0,3000));
    };
    rec.onerror = () => { setVoiceError(t("teachBack.voiceError")); setListening(false); };
    rec.onend = () => setListening(false);
    recognitionRef.current = rec; setVoiceError(null); setListening(true);
    try { rec.start(); } catch { setVoiceError(t("teachBack.voiceError")); setListening(false); }
  }

  useEffect(() => () => { try { recognitionRef.current?.stop(); } catch { /* already stopped */ } }, []);
  async function submit() {
    try { recognitionRef.current?.stop(); } catch { /* already stopped */ }
    setListening(false);
    if (explanation.trim().length < 20) {
      setError(t("teachBack.tooShort"));
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const res = await api.teachBack({ misconceptionId, explanation: explanation.trim(), language: lang });
      setResult(res);
      onDone?.();
    } catch (err) {
      setError(t("teachBack.submitError"));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="rounded-[24px] border border-white/60 bg-[#FFFDF6]/70 p-5 shadow-[inset_0_1px_0_rgb(255_255_255/60%)]">
      <div className="flex items-center gap-2">
        <MessagesSquare className="h-5 w-5 text-[#3c4f3a]" strokeWidth={1.9} />
        <h3 className="font-serif text-lg text-[#2a2d24]">{t("teachBack.title")}</h3>
      </div>
      <p className="mt-1.5 text-sm leading-relaxed text-[#565a4c]">{t("teachBack.prompt")}</p>

      {!result && (
        <>
          <textarea
            value={explanation}
            onChange={(e) => setExplanation(e.target.value)}
            placeholder={t("teachBack.placeholder")}
            rows={4}
            maxLength={3000}
            className="input-field mt-3 w-full px-3.5 py-2.5 text-sm"
            aria-label={t("teachBack.title")}
          />
          {error && <p className="mt-2 text-sm text-[#A3392F]" role="alert">{error}</p>}
          {voiceError && <p className="mt-2 text-sm text-[#A3392F]" role="alert">{voiceError}</p>}
          <button type="button" onClick={toggleVoice} aria-pressed={listening} className="btn-secondary mt-3 mr-2 inline-flex min-h-11 items-center gap-2 px-4 py-2 text-xs">
            {listening ? <Square className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
            {listening ? t("teachBack.voiceStop") : t("teachBack.voiceStart")}
          </button>
          {listening && <span className="text-xs font-medium text-[#3c4f3a]" aria-live="polite">{t("teachBack.voiceListening")}</span>}
          <button
            type="button"
            disabled={submitting || listening}
            aria-busy={submitting}
            onClick={() => void submit()}
            className="btn-primary mt-3 min-h-11 px-4 py-2 text-xs"
          >
            {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
            {submitting ? t("teachBack.submitting") : t("teachBack.submit")}
          </button>
        </>
      )}

      {result && (
        <div className="mt-3 space-y-2" aria-live="polite">
          <p className="text-sm font-semibold text-[#3c4f3a]">
            {t(`teachBack.verdict${result.evaluation.verdict}`)}
            {" · "}
            <span className="font-medium text-[#565a4c]">{t(`status.${result.misconception.status}`)} ({result.misconception.correctTargetedStreak}/2)</span>
          </p>
          <p className="text-sm leading-relaxed text-[#2a2d24]"><MathText text={result.evaluation.feedback}/></p>
          {result.evaluation.missing && (
            <p className="text-sm text-[#565a4c]">
              <span className="font-medium">{t("teachBack.missing")}:</span> <MathText text={result.evaluation.missing}/>
            </p>
          )}
          {result.memorySaved && <p className="text-xs text-[#8A918B]">{t("teachBack.remembered")}</p>}
        </div>
      )}
    </div>
  );
}
