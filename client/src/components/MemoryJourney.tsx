import { Award, CheckCircle2, Flame, Sprout } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { DashboardResponse } from "../lib/api";
import { asLanguage, formatDate } from "../lib/format";
import { MathText } from "./MathText";

const STAGES = ["ACTIVE", "REINFORCING", "MASTERED"] as const;

export function MemoryJourney({ dashboard, compact = false }: { dashboard: DashboardResponse | null; compact?: boolean }) {
  const { t, i18n } = useTranslation();
  const lang = asLanguage(i18n.language);
  if (!dashboard || dashboard.misconceptions.length === 0) return null;
  const items = dashboard.misconceptions.slice(0, compact ? 2 : 6);

  return (
    <section aria-label={t("journey.title")} className="glass-card rounded-[28px] p-6 sm:p-7">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <p className="text-xs font-bold uppercase tracking-[.18em] text-[#3c4f3a]">{t("journey.eyebrow")}</p>
          <h2 className="mt-1 text-xl font-semibold tracking-tight text-[#2a2d24]">{t("journey.title")}</h2>
          <p className="mt-1 text-sm text-[#65685c]">{t("journey.subtitle")}</p>
        </div>
        <Sprout className="h-8 w-8 text-[#4e6242]" strokeWidth={1.6} aria-hidden="true" />
      </div>

      <div className="mt-6 space-y-7">
        {items.map((m) => {
          const stageIdx = STAGES.indexOf(m.status);
          const pct = m.status === "MASTERED" ? 100 : m.status === "REINFORCING" ? 50 : Math.min(25, m.correctTargetedStreak * 25);
          const related = dashboard.attempts
            .filter((a) => a.targetMisconceptionId === m.id || a.id === m.currentAttemptId || a.topic === m.topic)
            .slice(0, 4)
            .reverse();
          return (
            <article key={m.id} className="rounded-3xl border border-[#e3dfd2] bg-white/60 p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-semibold text-[#2a2d24]"><MathText text={m.topic} /></h3>
                <span className="rounded-full bg-[#eef0e4] px-2.5 py-1 text-[11px] font-bold text-[#3c4f3a]">
                  {t(`journey.stage.${m.status}`)} · {m.correctTargetedStreak}/2
                </span>
              </div>
              <p className="mt-1 line-clamp-2 text-sm leading-relaxed text-[#65685c]"><MathText text={m.description} /></p>

              <div className="relative mt-6 px-1" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label={t("journey.title")}>
                <div className="h-2 rounded-full bg-[#e3dfd2]" />
                <div className="journey-bar absolute left-1 top-0 h-2 rounded-full bg-gradient-to-r from-[#c8a24a] via-[#7d8f5f] to-[#3c4f3a]" style={{ width: `calc(${pct}% - 4px)` }} />
                <div className="mt-3 flex justify-between">
                  {STAGES.map((s, i) => (
                    <div key={s} className={`flex flex-col items-center gap-1 text-center ${i === 0 ? "items-start text-left" : i === 2 ? "items-end text-right" : ""}`}>
                      <span className={`grid h-8 w-8 place-items-center rounded-full border-2 transition ${i <= stageIdx ? "border-[#3c4f3a] bg-[#3c4f3a] text-white" : "border-[#ccd2b8] bg-white text-[#98a086]"}`}>
                        {s === "ACTIVE" ? <Flame className="h-4 w-4" /> : s === "REINFORCING" ? <Sprout className="h-4 w-4" /> : <Award className="h-4 w-4" />}
                      </span>
                      <span className={`text-[10px] font-bold uppercase tracking-wide ${i <= stageIdx ? "text-[#3c4f3a]" : "text-[#98a086]"}`}>{t(`journey.stage.${s}`)}</span>
                    </div>
                  ))}
                </div>
              </div>

              {related.length > 0 && (
                <ol className="relative mt-5 space-y-3 border-l-2 border-dashed border-[#ccd2b8] pl-5">
                  {related.map((a) => (
                    <li key={a.id} className="relative">
                      <span className={`absolute -left-[27px] top-1 grid h-3.5 w-3.5 place-items-center rounded-full ${a.isCorrect ? "bg-[#3c4f3a]" : "bg-[#c8a24a]"}`} />
                      <p className="text-[11px] font-semibold uppercase tracking-wide text-[#98a086]">
                        {formatDate(a.createdAt, lang)} · {a.isCorrect ? t("journey.correct") : t("journey.wrong")}
                        {a.confidence === "SURE" && !a.isCorrect ? ` · ${t("journey.wasSure")}` : ""}
                      </p>
                      <p className="mt-0.5 text-sm text-[#2a2d24]">{t("journey.youSaid")} <MathText text={a.studentAnswer} /></p>
                      {a.studentReasoning && <p className="line-clamp-2 text-xs italic leading-relaxed text-[#65685c]">“<MathText text={a.studentReasoning} />”</p>}
                    </li>
                  ))}
                  {m.status === "MASTERED" && (
                    <li className="flex items-center gap-2 text-sm font-semibold text-[#3c4f3a]">
                      <CheckCircle2 className="h-4 w-4" /> {t("journey.masteredNote")}
                    </li>
                  )}
                </ol>
              )}
            </article>
          );
        })}
      </div>
      <style>{`.journey-bar{transition:width 1s cubic-bezier(.22,1,.36,1)}@media (prefers-reduced-motion:reduce){.journey-bar{transition:none}}`}</style>
    </section>
  );
}
