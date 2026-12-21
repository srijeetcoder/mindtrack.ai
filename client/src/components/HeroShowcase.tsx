import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { CalendarDays, Check, Timer } from "lucide-react";
import { MathText } from "./MathText";

const CYCLE_MS = 4_500;
const TYPE_MS = 2_600;

interface HeroCase {
  topic: string;
  question: string;
  answer: string;
  note: string;
  memory: string;
  revision: string;
  meta: string;
  status: "masteryActive" | "masteryReinforcing" | "masteryMastered";
  dots: 1 | 2 | 3;
  dotColor: string;
}

const CASES: HeroCase[] = [
  {
    topic: "landing.cardTopic", question: "landing.cardQuestion", answer: "landing.cardAnswer",
    note: "landing.cardNote", memory: "landing.cardMemory", revision: "landing.heroCase1Revision",
    meta: "landing.mockMeta", status: "masteryActive", dots: 1, dotColor: "#C28A28",
  },
  {
    topic: "landing.heroCase2Topic", question: "landing.heroCase2Question", answer: "landing.heroCase2Answer",
    note: "landing.heroCase2Note", memory: "landing.cardMemory", revision: "landing.heroCase2Revision",
    meta: "landing.heroCase2Meta", status: "masteryReinforcing", dots: 2, dotColor: "#7d9b76",
  },
  {
    topic: "landing.heroCase3Topic", question: "landing.heroCase3Question", answer: "landing.heroCase3Answer",
    note: "landing.heroCase3Note", memory: "landing.cardMemory", revision: "landing.heroCase3Revision",
    meta: "landing.heroCase3Meta", status: "masteryActive", dots: 1, dotColor: "#C28A28",
  },
  {
    topic: "landing.heroCase4Topic", question: "landing.heroCase4Question", answer: "landing.heroCase4Answer",
    note: "landing.heroCase4Note", memory: "landing.heroCase4Memory", revision: "landing.heroCase4Revision",
    meta: "landing.heroCase4Meta", status: "masteryMastered", dots: 3, dotColor: "#3c4f3a",
  },
];

/** Split into user-perceived characters so Bengali conjuncts type cleanly. */
function graphemes(text: string): string[] {
  const Segmenter = (Intl as unknown as { Segmenter?: typeof Intl.Segmenter }).Segmenter;
  if (Segmenter) {
    return Array.from(new Segmenter(undefined, { granularity: "grapheme" }).segment(text), (s) => s.segment);
  }
  return Array.from(text);
}

function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(() =>
    typeof window !== "undefined" ? window.matchMedia(query).matches : false);
  useEffect(() => {
    const mq = window.matchMedia(query);
    const onChange = () => setMatches(mq.matches);
    onChange();
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, [query]);
  return matches;
}

export function HeroShowcase() {
  const { t } = useTranslation();
  const [index, setIndex] = useState(0);
  const [hoverPaused, setHoverPaused] = useState(false);
  const [focusPaused, setFocusPaused] = useState(false);
  const [visible, setVisible] = useState(true);
  const [tabVisible, setTabVisible] = useState(() => typeof document === "undefined" || !document.hidden);
  const [typed, setTyped] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const tiltFrame = useRef(0);
  const touchStart = useRef<{ x: number; y: number } | null>(null);
  const reducedMotion = useMediaQuery("(prefers-reduced-motion: reduce)");
  const finePointer = useMediaQuery("(hover: hover) and (pointer: fine)");

  const current = CASES[index];
  const answerText = t(current.answer);
  const noteText = t(current.note);
  const answerParts = graphemes(answerText);
  const noteParts = graphemes(noteText);
  const totalChars = answerParts.length + noteParts.length;
  const shown = reducedMotion ? totalChars : Math.min(typed, totalChars);
  const shownAnswer = answerParts.slice(0, shown).join("");
  const shownNote = noteParts.slice(0, Math.max(0, shown - answerParts.length)).join("");
  const typingAnswer = shown < answerParts.length;
  const typingNote = !typingAnswer && shown < totalChars;
  const paused = hoverPaused || focusPaused || !visible || !tabVisible || reducedMotion;

  const goTo = useCallback((next: number) => {
    setIndex(((next % CASES.length) + CASES.length) % CASES.length);
  }, []);

  // Auto-cycle with remaining-time bookkeeping, so pausing on hover
  // resumes where it left off instead of restarting the 4.5s.
  const remainingRef = useRef(CYCLE_MS);
  useEffect(() => { remainingRef.current = CYCLE_MS; }, [index]);
  useEffect(() => {
    if (paused) return;
    const startedAt = performance.now();
    const timer = window.setTimeout(() => goTo(index + 1), remainingRef.current);
    return () => {
      window.clearTimeout(timer);
      remainingRef.current = Math.max(0, remainingRef.current - (performance.now() - startedAt));
    };
  }, [paused, index, goTo]);

  // Typing: one rAF loop per case, eased so it starts briskly and settles.
  useEffect(() => {
    setTyped(0);
    if (reducedMotion || !visible || !tabVisible) return;
    let frame = 0;
    const start = performance.now() + 250;
    const tick = (now: number) => {
      const progress = Math.min(1, Math.max(0, (now - start) / TYPE_MS));
      const eased = 1 - Math.pow(1 - progress, 1.25);
      setTyped(Math.round(eased * totalChars));
      if (progress < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
    // totalChars changes with language too, which should retype the case.
  }, [index, reducedMotion, visible, tabVisible, totalChars]);

  // Pause when scrolled offscreen or the tab is hidden.
  useEffect(() => {
    const root = rootRef.current;
    let observer: IntersectionObserver | undefined;
    if (root && typeof IntersectionObserver !== "undefined") {
      observer = new IntersectionObserver(
        ([entry]) => setVisible(entry.isIntersecting),
        { threshold: 0.3 },
      );
      observer.observe(root);
    }
    const onVisibility = () => setTabVisible(!document.hidden);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      observer?.disconnect();
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);

  useEffect(() => () => cancelAnimationFrame(tiltFrame.current), []);

  const onPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!finePointer || reducedMotion || event.pointerType !== "mouse") return;
    const root = rootRef.current;
    if (!root) return;
    const rect = root.getBoundingClientRect();
    const x = (event.clientX - rect.left) / rect.width - 0.5;
    const y = (event.clientY - rect.top) / rect.height - 0.5;
    cancelAnimationFrame(tiltFrame.current);
    tiltFrame.current = requestAnimationFrame(() => {
      root.style.setProperty("--tilt-y", `${(x * 8).toFixed(2)}deg`);
      root.style.setProperty("--tilt-x", `${(-y * 7).toFixed(2)}deg`);
      root.style.setProperty("--chip-x", `${(x * 10).toFixed(1)}px`);
      root.style.setProperty("--chip-y", `${(y * 8).toFixed(1)}px`);
    });
  };

  const resetTilt = () => {
    const root = rootRef.current;
    if (!root) return;
    cancelAnimationFrame(tiltFrame.current);
    root.style.setProperty("--tilt-y", "0deg");
    root.style.setProperty("--tilt-x", "0deg");
    root.style.setProperty("--chip-x", "0px");
    root.style.setProperty("--chip-y", "0px");
  };

  const onTouchStart = (event: React.TouchEvent) => {
    const touch = event.touches[0];
    touchStart.current = { x: touch.clientX, y: touch.clientY };
  };
  const onTouchEnd = (event: React.TouchEvent) => {
    const start = touchStart.current;
    touchStart.current = null;
    if (!start || (event.target as HTMLElement).closest("button")) return;
    const touch = event.changedTouches[0];
    const dx = touch.clientX - start.x;
    const dy = touch.clientY - start.y;
    if (Math.abs(dx) > 42 && Math.abs(dx) > Math.abs(dy)) goTo(index + (dx < 0 ? 1 : -1));
    else if (Math.abs(dx) < 12 && Math.abs(dy) < 12) goTo(index + 1);
  };

  const statusDots = (size: string) => (
    <span className="flex gap-1" aria-hidden="true">
      {[0, 1, 2].map((d) => (
        <span key={d} className={`${size} rounded-full transition-colors duration-500`}
          style={{ background: d < current.dots ? current.dotColor : "#e3dfd2" }} />
      ))}
    </span>
  );

  return (
    <div
      ref={rootRef}
      className="hero-showcase hero-card-in relative mx-auto w-full max-w-[460px]"
      role="region"
      aria-roledescription="carousel"
      aria-label={t("landing.heroCasesLabel")}
      onPointerEnter={(e) => { if (e.pointerType === "mouse") setHoverPaused(true); }}
      onPointerLeave={() => { setHoverPaused(false); resetTilt(); }}
      onPointerMove={onPointerMove}
      onFocus={() => setFocusPaused(true)}
      onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setFocusPaused(false); }}
      onTouchStart={onTouchStart}
      onTouchEnd={onTouchEnd}
    >
      <div className="relative">
      <span className="corner-chip corner-chip--tl" aria-hidden="true">
        {statusDots("h-2 w-2")}
        <span key={`status-${index}`} className="hero-case-fade">{t(`landing.${current.status}`)}</span>
      </span>
      <span className="corner-chip corner-chip--tr" aria-hidden="true">
        <Check className="h-3.5 w-3.5 shrink-0 text-[#3c4f3a]" strokeWidth={2.2} />
        <span key={`mem-${index}`} className="hero-case-fade">{t(current.memory)}</span>
      </span>
      <span className="corner-chip corner-chip--bl" aria-hidden="true">
        <CalendarDays className="h-3.5 w-3.5 shrink-0 text-[#A07C2C]" strokeWidth={1.8} />
        <span key={`rev-${index}`} className="hero-case-fade">{t(current.revision)}</span>
      </span>
      <span className="corner-chip corner-chip--br" aria-hidden="true">
        <Timer className="h-3.5 w-3.5 shrink-0 text-[#3c4f3a]" strokeWidth={1.8} />
        <span key={`meta-${index}`} className="hero-case-fade">{t(current.meta)}</span>
      </span>

      <div className="absolute -inset-6 rotate-[-2deg] rounded-[32px] bg-[#E9EFE4]/80" aria-hidden="true" />
      <article
        className="hero-case-card relative rounded-[28px] border border-[#e3dfd2] bg-white/95 p-6 shadow-[0_30px_70px_rgba(60,79,58,.14)] sm:p-7"
        aria-label={`${t(current.topic)}. ${t(current.question)} ${t("landing.cardAnswerLabel")}: ${answerText} ${t("landing.cardNoteLabel")}: ${noteText}`}
      >
        <div key={index} className="hero-case-fade" aria-hidden="true">
          <p className="text-[11px] font-semibold uppercase tracking-[.2em] text-[#7A6A45]">{t(current.topic)}</p>
          <p className="landing-serif mt-4 min-h-[4.25rem] text-[clamp(1.35rem,5.4vw,1.625rem)] leading-snug sm:min-h-[4.5rem]">
            <MathText text={t(current.question)} />
          </p>
          <div className="mt-5 rounded-2xl bg-[#FBF3E4] px-4 py-3 sm:mt-6">
            <p className="text-[11px] font-semibold uppercase tracking-[.16em] text-[#A07C2C]">{t("landing.cardAnswerLabel")}</p>
            <p className="mt-1 min-h-[3rem] text-[15px] leading-relaxed">
              {shownAnswer}
              {typingAnswer && <span className="hero-caret" />}
            </p>
          </div>
          <div className="mt-4 border-l-2 border-[#3c4f3a] pl-4">
            <p className="text-[11px] font-semibold uppercase tracking-[.16em] text-[#3c4f3a]">{t("landing.cardNoteLabel")}</p>
            <p className="mt-1 min-h-[4.5rem] text-[15px] leading-relaxed text-[#4c5044] sm:min-h-[3rem]">
              {shownNote}
              {typingNote && <span className="hero-caret" />}
            </p>
          </div>
          <div className="mt-5 flex items-center justify-between gap-3 border-t border-[#e3dfd2] pt-4 text-[13px] text-[#65685c] sm:mt-6">
            <span>{t(current.memory)}</span>
            <span title={t("landing.cardMastery")}>{statusDots("h-2 w-2")}</span>
          </div>
        </div>
      </article>
      </div>

      <div className="relative z-[3] mt-9 flex items-center justify-center gap-1.5">
        {CASES.map((c, i) => (
          <button
            key={c.topic}
            type="button"
            onClick={() => goTo(i)}
            aria-label={t("landing.heroCaseGoTo", { topic: t(c.topic) })}
            aria-current={i === index ? "true" : undefined}
            className="group flex min-h-11 min-w-11 items-center justify-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3c4f3a]"
          >
            <span className={`relative block h-2 overflow-hidden rounded-full bg-[#d8d2bd] transition-all duration-500 ${i === index ? "w-9" : "w-2 group-hover:bg-[#b9b08d]"}`}>
              {i === index && (
                <span
                  key={`progress-${index}`}
                  className="hero-case-progress absolute inset-y-0 left-0 rounded-full bg-[#3c4f3a]"
                  style={{
                    animationDuration: `${CYCLE_MS}ms`,
                    animationDelay: `-${CYCLE_MS - remainingRef.current}ms`,
                    animationPlayState: paused ? "paused" : "running",
                  }}
                />
              )}
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}
