import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { setLanguage } from "../i18n";
import { ArrowRight, CalendarDays, Check, Languages, Timer } from "lucide-react";
import Logo from "./Logo";

interface LandingPageProps {
  onStart: () => void;
  onSignIn: () => void;
  isAuthenticated?: boolean;
  onOpenDashboard?: () => void;
}

function useReveal() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const root = ref.current;
    if (!root) return;
    const items = root.querySelectorAll(".landing-reveal");
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      items.forEach((el) => el.classList.add("is-visible"));
      return;
    }
    if (typeof IntersectionObserver === "undefined") {
      items.forEach((el) => el.classList.add("is-visible"));
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => entries.forEach((e) => { if (e.isIntersecting) { e.target.classList.add("is-visible"); observer.unobserve(e.target); } }),
      { threshold: 0.15 },
    );
    items.forEach((el) => observer.observe(el));
    // Safety net: anything already in the viewport must never stay
    // invisible if the observer missed it (tab restored, bfcache, etc.).
    const revealInView = () => {
      items.forEach((el) => {
        const rect = el.getBoundingClientRect();
        if (rect.top < window.innerHeight && rect.bottom > 0) el.classList.add("is-visible");
      });
    };
    const fallback = window.setTimeout(revealInView, 1_200);
    document.addEventListener("visibilitychange", revealInView);
    return () => {
      observer.disconnect();
      window.clearTimeout(fallback);
      document.removeEventListener("visibilitychange", revealInView);
    };
  }, []);
  return ref;
}

export function LandingPage({ onStart, onSignIn, isAuthenticated = false, onOpenDashboard }: LandingPageProps) {
  const { t, i18n } = useTranslation();
  const ref = useReveal();
  useEffect(() => {
    document.documentElement.classList.add("landing-scroll");
    return () => document.documentElement.classList.remove("landing-scroll");
  }, []);
  const loop = [1, 2, 3, 4] as const;

  return (
    <div ref={ref} className="landing relative min-h-[100dvh] overflow-x-clip text-[#2a2d24]">
      <div className="dashboard-atmosphere" aria-hidden="true">
        <span className="dashboard-orb" /><span className="dashboard-orb" /><span className="dashboard-orb" />
      </div>

      <header className="landing-header-in relative z-10 mx-auto flex max-w-6xl items-center justify-between px-5 py-6 sm:px-8">
        <div className="flex items-center gap-2.5">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#3c4f3a] text-white">
            <Logo className="h-[30px] w-[30px]" />
          </span>
          <span className="font-semibold tracking-tight">{t("appTitle")}</span>
        </div>
        <nav className="flex items-center gap-2 sm:gap-4" aria-label={t("appTitle")}>
          <button type="button" onClick={() => void setLanguage(i18n.language === "bn" ? "en" : "bn")}
            aria-label={t("common.switchLanguage")} className="btn-secondary min-h-10 px-3 text-xs">
            <Languages className="h-4 w-4" strokeWidth={1.8} />{t("langToggle")}
          </button>
          {!isAuthenticated && (
            <button type="button" onClick={onSignIn} className="min-h-11 px-2 text-sm font-medium text-[#3c4f3a] underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3c4f3a] rounded-lg">
              {t("landing.ctaSignIn")}
            </button>
          )}
          <button type="button" onClick={isAuthenticated ? onOpenDashboard : onStart} className="btn-primary btn-pill hidden min-h-11 px-4 text-sm sm:inline-flex">
            {isAuthenticated ? t("landing.openDashboard") : t("landing.ctaStart")}
          </button>
        </nav>
      </header>

      <main className="relative z-10">
        {/* Hero */}
        <section className="landing-checkpoint mx-auto grid max-w-6xl items-center gap-14 px-5 pb-24 pt-10 sm:px-8 lg:grid-cols-[1.05fr_.95fr] lg:pt-20">
          <div>
            <h1 className="landing-serif mt-6 text-[clamp(2.6rem,6vw,4.4rem)] leading-[1.04] tracking-[-0.01em]">
              <span className="landing-rise block" style={{ "--rise-delay": ".08s" } as React.CSSProperties}>{t("landing.heroTitleA")}</span>
              <em className="landing-rise block text-[#3c4f3a]" style={{ "--rise-delay": ".2s" } as React.CSSProperties}>{t("landing.heroTitleB")}</em>
            </h1>
            <p className="landing-rise mt-7 max-w-[52ch] text-[17px] leading-[1.75] text-[#4c5044]" style={{ "--rise-delay": ".34s" } as React.CSSProperties}>{t("landing.heroSub")}</p>
            <div className="landing-rise mt-10 flex flex-wrap items-center gap-4" style={{ "--rise-delay": ".46s" } as React.CSSProperties}>
              <button type="button" onClick={isAuthenticated ? onOpenDashboard : onStart} className="btn-primary btn-pill min-h-12 px-6 text-[15px]">
                {isAuthenticated ? t("landing.openDashboard") : t("landing.ctaStart")}<ArrowRight className="h-4 w-4" strokeWidth={1.8} />
              </button>
              {!isAuthenticated && (
                <button type="button" onClick={onSignIn} className="min-h-12 px-2 text-[15px] font-medium text-[#3c4f3a] underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3c4f3a] rounded-lg">
                  {t("landing.ctaSignIn")}
                </button>
              )}
            </div>
            <p className="landing-rise mt-6 text-sm text-[#65685c]" style={{ "--rise-delay": ".56s" } as React.CSSProperties}>{t("landing.heroNote")}</p>
          </div>

          {/* Crafted product moment — the misconception loop, in pure HTML/CSS */}
          <div className="hero-card-in relative mx-auto w-full max-w-[460px]" aria-hidden="true">
            {/* Corner cards — quiet paper chips that settle into the card's corners on load */}
            <span className="corner-chip corner-chip--tl">
              <span className="flex gap-1">
                <span className="h-2 w-2 rounded-full bg-[#C28A28]" />
                <span className="h-2 w-2 rounded-full bg-[#e3dfd2]" />
                <span className="h-2 w-2 rounded-full bg-[#e3dfd2]" />
              </span>
              {t("landing.masteryActive")}
            </span>
            <span className="corner-chip corner-chip--tr">
              <Check className="h-3.5 w-3.5 shrink-0 text-[#3c4f3a]" strokeWidth={2.2} />
              {t("landing.cardMemory")}
            </span>
            <span className="corner-chip corner-chip--bl">
              <CalendarDays className="h-3.5 w-3.5 shrink-0 text-[#A07C2C]" strokeWidth={1.8} />
              {t("landing.planItem3")} · {t("landing.planWhen3")}
            </span>
            <span className="corner-chip corner-chip--br">
              <Timer className="h-3.5 w-3.5 shrink-0 text-[#3c4f3a]" strokeWidth={1.8} />
              {t("landing.mockMeta")}
            </span>
            <div className="absolute -inset-6 rotate-[-2deg] rounded-[32px] bg-[#E9EFE4]/80" />
            <article className="relative rotate-[.5deg] rounded-[28px] border border-[#e3dfd2] bg-white/95 p-7 shadow-[0_30px_70px_rgba(60,79,58,.14)]">
              <p className="text-[11px] font-semibold uppercase tracking-[.2em] text-[#7A6A45]">{t("landing.cardTopic")}</p>
              <p className="landing-serif mt-4 text-[26px] leading-snug">{t("landing.cardQuestion")}</p>
              <div className="mt-6 rounded-2xl bg-[#FBF3E4] px-4 py-3">
                <p className="text-[11px] font-semibold uppercase tracking-[.16em] text-[#A07C2C]">{t("landing.cardAnswerLabel")}</p>
                <p className="mt-1 text-[15px] leading-relaxed">{t("landing.cardAnswer")}</p>
              </div>
              <div className="mt-4 border-l-2 border-[#3c4f3a] pl-4">
                <p className="text-[11px] font-semibold uppercase tracking-[.16em] text-[#3c4f3a]">{t("landing.cardNoteLabel")}</p>
                <p className="mt-1 text-[15px] leading-relaxed text-[#4c5044]">{t("landing.cardNote")}</p>
              </div>
              <div className="mt-6 flex items-center justify-between border-t border-[#e3dfd2] pt-4 text-[13px] text-[#65685c]">
                <span>{t("landing.cardMemory")}</span>
                <span className="flex items-center gap-1.5" title={t("landing.cardMastery")}>
                  <span className="h-2 w-2 rounded-full bg-[#C28A28]" />
                  <span className="h-2 w-2 rounded-full bg-[#e3dfd2]" />
                  <span className="h-2 w-2 rounded-full bg-[#e3dfd2]" />
                </span>
              </div>
            </article>
          </div>
        </section>

        {/* Quiet line */}
        <section className="landing-checkpoint landing-defer landing-reveal mx-auto max-w-3xl px-5 py-16 text-center sm:px-8">
          <p className="landing-serif text-[clamp(1.7rem,3.6vw,2.5rem)] leading-[1.3]">
            {t("landing.quietLine")}<br /><em className="text-[#3c4f3a]">{t("landing.quietLineB")}</em>
          </p>
        </section>

        {/* The loop */}
        <section className="landing-checkpoint landing-defer mx-auto max-w-6xl px-5 py-20 sm:px-8" aria-labelledby="loop-title">
          <div className="landing-reveal max-w-2xl">
            <h2 id="loop-title" className="landing-serif text-[clamp(1.9rem,4vw,2.8rem)] leading-tight">{t("landing.loopTitle")}</h2>
            <p className="mt-3 text-[16px] text-[#65685c]">{t("landing.loopSub")}</p>
          </div>
          <ol className="mt-12">
            {loop.map((n) => (
              <li key={n} className="landing-reveal grid gap-2 border-t border-[#DCD8C9] py-8 sm:grid-cols-[90px_220px_1fr] sm:gap-8">
                <span className="landing-serif text-lg text-[#A07C2C]">0{n}</span>
                <h3 className="landing-serif text-2xl">{t(`landing.loop${n}Title`)}</h3>
                <p className="max-w-[56ch] leading-[1.75] text-[#4c5044]">{t(`landing.loop${n}`)}</p>
              </li>
            ))}
          </ol>
        </section>

        {/* Editorial rows */}
        <section className="landing-checkpoint landing-defer mx-auto max-w-6xl space-y-28 px-5 py-20 sm:px-8">
          <div className="landing-reveal grid items-center gap-10 lg:grid-cols-2">
            <div>
              <h2 className="landing-serif text-[clamp(1.9rem,4vw,2.7rem)] leading-tight">{t("landing.tutorTitle")}</h2>
              <p className="mt-5 max-w-[54ch] leading-[1.8] text-[#4c5044]">{t("landing.tutorBody")}</p>
            </div>
            <div aria-hidden="true" className="rounded-[28px] border border-[#e3dfd2] bg-white/80 p-7 shadow-[0_20px_50px_rgba(60,79,58,.08)]">
              <p className="landing-serif text-xl leading-relaxed">“{t("landing.cardNote")}”</p>
              <p className="mt-4 text-sm text-[#65685c]">fractions_add_denominators</p>
            </div>
          </div>

          <div className="landing-reveal grid items-center gap-10 lg:grid-cols-2">
            <div aria-hidden="true" className="order-2 rounded-[28px] border border-[#e3dfd2] bg-white/80 p-7 shadow-[0_20px_50px_rgba(60,79,58,.08)] lg:order-1">
              {([1, 2, 3] as const).map((n) => (
                <div key={n} className="flex items-baseline justify-between gap-4 border-b border-[#EFEAD9] py-3.5 last:border-0">
                  <span className="text-[15px]">{t(`landing.planItem${n}`)}</span>
                  <span className="shrink-0 text-[13px] text-[#A07C2C]">{t(`landing.planWhen${n}`)}</span>
                </div>
              ))}
            </div>
            <div className="order-1 lg:order-2">
              <h2 className="landing-serif text-[clamp(1.9rem,4vw,2.7rem)] leading-tight">{t("landing.planTitle")}</h2>
              <p className="mt-5 max-w-[54ch] leading-[1.8] text-[#4c5044]">{t("landing.planBody")}</p>
            </div>
          </div>

          <div className="landing-reveal grid items-center gap-10 lg:grid-cols-2">
            <div>
              <h2 className="landing-serif text-[clamp(1.9rem,4vw,2.7rem)] leading-tight">{t("landing.mockTitle")}</h2>
              <p className="mt-5 max-w-[54ch] leading-[1.8] text-[#4c5044]">{t("landing.mockBody")}</p>
            </div>
            <div aria-hidden="true" className="flex items-center gap-6 rounded-[28px] border border-[#e3dfd2] bg-white/80 p-7 shadow-[0_20px_50px_rgba(60,79,58,.08)]">
              <svg viewBox="0 0 80 80" className="h-20 w-20 shrink-0 -rotate-90">
                <circle cx="40" cy="40" r="34" fill="none" stroke="#EFEAD9" strokeWidth="7" />
                <circle cx="40" cy="40" r="34" fill="none" stroke="#3c4f3a" strokeWidth="7" strokeLinecap="round" strokeDasharray="213.6" strokeDashoffset="64" />
              </svg>
              <div>
                <p className="landing-serif text-xl">{t("landing.mockMeta")}</p>
                <p className="mt-1.5 text-sm text-[#65685c]">{t("landing.mockRemembered")}</p>
              </div>
            </div>
          </div>

          <div className="landing-reveal grid items-center gap-10 lg:grid-cols-2">
            <div aria-hidden="true" className="order-2 rounded-[28px] border border-[#e3dfd2] bg-white/80 p-7 shadow-[0_20px_50px_rgba(60,79,58,.08)] lg:order-1">
              <p className="landing-serif text-xl leading-snug">“Fractions need equal-sized pieces — so I find a common denominator first.”</p>
              <p className="mt-3 text-sm text-[#65685c]">1/2 + 1/3 = 3/6 + 2/6 = 5/6</p>
            </div>
            <div className="order-1 lg:order-2">
              <h2 className="landing-serif text-[clamp(1.9rem,4vw,2.7rem)] leading-tight">{t("teachBack.landingTitle")}</h2>
              <p className="mt-5 max-w-[54ch] leading-[1.8] text-[#4c5044]">{t("teachBack.landingBody")}</p>
            </div>
          </div>
          <div className="landing-reveal grid items-center gap-10 lg:grid-cols-2">
            <div>
              <h2 className="landing-serif text-[clamp(1.9rem,4vw,2.7rem)] leading-tight">{t("confidence.landingTitle")}</h2>
              <p className="mt-5 max-w-[54ch] leading-[1.8] text-[#4c5044]">{t("confidence.landingBody")}</p>
              <p className="mt-4 max-w-[54ch] leading-[1.8] text-[#4c5044]">{t("replay.landingBody")}</p>
            </div>
            <div aria-hidden="true" className="rounded-[28px] border border-[#e3dfd2] bg-white/80 p-7 shadow-[0_20px_50px_rgba(60,79,58,.08)]">
              <div className="flex flex-wrap gap-2">
                {(["SURE", "UNSURE", "GUESSING"] as const).map((value, index) => (
                  <span key={value} className={`rounded-full border px-4 py-2 text-sm font-medium ${index === 0 ? "border-[#3c4f3a] bg-[#3c4f3a] text-white" : "border-[#e3dfd2] text-[#565a4c]"}`}>
                    {t(`confidence.${value}`)}
                  </span>
                ))}
              </div>
              <p className="landing-serif mt-6 text-xl leading-snug">“{t("replay.landingQuote")}”</p>
              <p className="mt-3 text-sm text-[#65685c]">{t("replay.title")}</p>
            </div>
          </div>
        </section>

        {/* Mastery — the one saturated moment */}
        <section className="landing-checkpoint landing-defer mx-auto max-w-6xl px-5 py-10 sm:px-8" aria-labelledby="mastery-title">
          <div className="landing-reveal rounded-[36px] bg-[#24473A] px-7 py-14 text-[#F3EFE2] sm:px-14">
            <h2 id="mastery-title" className="landing-serif max-w-2xl text-[clamp(1.9rem,4vw,2.8rem)] leading-tight">{t("landing.masteryTitle")}</h2>
            <p className="mt-5 max-w-[58ch] leading-[1.8] text-[#D8E2D5]">{t("landing.masteryBody")}</p>
            <div className="mt-12 flex flex-wrap items-center gap-x-5 gap-y-4" aria-hidden="true">
              {([["masteryActive", "#E3B341", 1], ["masteryReinforcing", "#A8C3A0", 2], ["masteryMastered", "#F3EFE2", 3]] as const).map(([key, color, dots], i) => (
                <span key={key} className="flex items-center gap-5">
                  {i > 0 && <span className="hidden h-px w-10 bg-[#F3EFE2]/30 sm:block" />}
                  <span className="flex items-center gap-2.5">
                    <span className="flex gap-1">{[0, 1, 2].map((d) => (
                      <span key={d} className="h-2 w-2 rounded-full" style={{ background: d < dots ? color : "rgba(243,239,226,.25)" }} />
                    ))}</span>
                    <span className="text-sm tracking-wide">{t(`landing.${key}`)}</span>
                  </span>
                </span>
              ))}
            </div>
            <p className="landing-serif mt-10 text-lg italic text-[#C9D6C4]">{t("landing.masteryCaption")}</p>
          </div>
        </section>

        {/* Memory */}
        <section className="landing-checkpoint landing-defer landing-reveal mx-auto max-w-3xl px-5 py-24 text-center sm:px-8">
          <h2 className="landing-serif text-[clamp(1.9rem,4vw,2.7rem)] leading-tight">{t("landing.memoryTitle")}</h2>
          <p className="mx-auto mt-5 max-w-[56ch] leading-[1.8] text-[#4c5044]">{t("landing.memoryBody")}</p>
        </section>

        {/* Final CTA */}
        <section className="landing-checkpoint landing-defer landing-reveal mx-auto max-w-3xl px-5 pb-28 pt-4 text-center sm:px-8">
          <h2 className="landing-serif text-[clamp(2rem,4.6vw,3.2rem)] leading-[1.15]">{t("landing.finalTitle")}</h2>
          <p className="mx-auto mt-5 max-w-[50ch] leading-[1.8] text-[#4c5044]">{t("landing.finalSub")}</p>
          <button type="button" onClick={isAuthenticated ? onOpenDashboard : onStart} className="btn-primary btn-pill mt-10 min-h-12 px-7 text-[15px]">
            {isAuthenticated ? t("landing.openDashboard") : t("landing.ctaStart")}<ArrowRight className="h-4 w-4" strokeWidth={1.8} />
          </button>
        </section>
      </main>

      <footer className="relative z-10 border-t border-[#DCD8C9]">
        <div className="mx-auto flex max-w-6xl flex-col gap-3 px-5 py-10 text-sm text-[#65685c] sm:flex-row sm:items-center sm:justify-between sm:px-8">
          <p><span className="font-medium text-[#2a2d24]">{t("appTitle")}</span> · {t("landing.footerTeam")}</p>
          <p className="max-w-md">{t("landing.footerNote")}</p>
          <p>{t("landing.poweredBy")} <span className="font-semibold text-[#3c4f3a]">Geniffy</span></p>
          <a href="https://github.com/srijeetcoder/mindtrack.ai" target="_blank" rel="noreferrer"
            className="font-medium text-[#3c4f3a] underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3c4f3a] rounded">
            {t("landing.footerCode")}
          </a>
        </div>
      </footer>
    </div>
  );
}
