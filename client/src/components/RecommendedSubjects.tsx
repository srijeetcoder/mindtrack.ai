import { useMemo, useState } from "react";
import { BookOpen, Check, Code2, FlaskConical, Globe2, Languages, Lightbulb, Plus, Sigma } from "lucide-react";
import { useTranslation } from "react-i18next";

export interface RecommendedSubject {
  id: string;
  name: string;
  description: string;
  icon: typeof BookOpen;
  tone: string;
}

interface RecommendedSubjectsProps {
  onCreate: (preset?: RecommendedSubject) => void;
}

export function RecommendedSubjects({ onCreate }: RecommendedSubjectsProps) {
  const { t } = useTranslation();
  const [selectedId, setSelectedId] = useState("mathematics");
  const subjects = useMemo<RecommendedSubject[]>(() => [
    { id: "mathematics", name: t("subjects.recommended.math"), description: t("subjects.recommended.mathDesc"), icon: Sigma, tone: "bg-[#E5F0EA] text-[#315B4C]" },
    { id: "science", name: t("subjects.recommended.science"), description: t("subjects.recommended.scienceDesc"), icon: FlaskConical, tone: "bg-[#F2EBDD] text-[#8A6530]" },
    { id: "english", name: t("subjects.recommended.english"), description: t("subjects.recommended.englishDesc"), icon: Languages, tone: "bg-[#E9EDF3] text-[#405A76]" },
    { id: "computer", name: t("subjects.recommended.computer"), description: t("subjects.recommended.computerDesc"), icon: Code2, tone: "bg-[#E8E7F0] text-[#554C77]" },
    { id: "world", name: t("subjects.recommended.world"), description: t("subjects.recommended.worldDesc"), icon: Globe2, tone: "bg-[#F0E7E1] text-[#805641]" },
  ], [t]);
  const selected = subjects.find((subject) => subject.id === selectedId) ?? subjects[0];
  const selectedIndex = subjects.findIndex((subject) => subject.id === selectedId);

  return (
    <section className="relative overflow-hidden rounded-[24px] border border-[#E6E5DE] bg-white p-5 sm:p-7">
      <div className="relative z-10 flex flex-col justify-between gap-2 sm:flex-row">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-[.18em] text-[#315B4C]">{t("subjects.recommended.eyebrow")}</p>
          <h2 className="mt-2 text-xl font-semibold tracking-tight">{t("subjects.recommended.title")}</h2>
          <p className="mt-1 max-w-xl text-sm text-[#747C76]">{t("subjects.recommended.description")}</p>
        </div>
        <button type="button" onClick={() => onCreate()} className="inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-xl border border-[#315B4C] px-4 text-sm font-semibold text-[#315B4C] transition hover:bg-[#F1F5F1] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#315B4C]">
          <Plus className="h-4 w-4" strokeWidth={1.8} /> {t("subjects.recommended.custom")}
        </button>
      </div>

      <div className="mt-7 grid items-center gap-7 lg:grid-cols-[minmax(0,1fr)_280px]">
        <div className="relative mx-auto aspect-square w-full max-w-[430px]">
          <div className="absolute inset-[13%] rounded-full border border-[#E6E5DE] bg-[#F8F8F4]/80 shadow-[inset_0_0_45px_rgba(49,91,76,.06)]" />
          <div className="absolute inset-[29%] grid place-items-center rounded-full border border-[#DCE7DE] bg-[#F3F8F3] text-center shadow-[0_18px_40px_rgba(49,91,76,.12)]">
            <div><Lightbulb className="mx-auto h-6 w-6 text-[#D4A45F]" strokeWidth={1.7} /><p className="mt-2 text-xs font-semibold text-[#315B4C]">{t("subjects.recommended.center")}</p><p className="mt-1 max-w-[110px] text-[10px] leading-relaxed text-[#747C76]">{t("subjects.recommended.centerDesc")}</p></div>
          </div>
          {subjects.map((subject, index) => {
            const Icon = subject.icon;
            const angle = (index / subjects.length) * Math.PI * 2 - Math.PI / 2;
            const left = 50 + Math.cos(angle) * 40;
            const top = 50 + Math.sin(angle) * 40;
            const isSelected = subject.id === selectedId;
            return <button type="button" key={subject.id} aria-pressed={isSelected} aria-label={subject.name} onClick={() => setSelectedId(subject.id)} className={`subject-orbit absolute grid h-[76px] w-[76px] -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border bg-white shadow-[0_10px_24px_rgba(37,43,41,.09)] transition duration-300 hover:scale-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#315B4C] sm:h-[88px] sm:w-[88px] ${isSelected ? "scale-110 border-[#315B4C] ring-4 ring-[#DCE7DE]" : "border-[#E6E5DE]"}`} style={{ left: `${left}%`, top: `${top}%`, animationDelay: `${index * -0.8}s` }}>
              <span className={`grid h-8 w-8 place-items-center rounded-full ${subject.tone}`}><Icon className="h-4 w-4" strokeWidth={1.8} /></span>
              <span className="mt-1 max-w-[68px] truncate text-[10px] font-semibold">{subject.name}</span>
            </button>;
          })}
        </div>

        <div className="rounded-2xl bg-[#F5F4EF] p-5">
          <div className="flex items-center gap-2 text-[#315B4C]"><Check className="h-4 w-4" strokeWidth={1.8} /><span className="text-xs font-bold uppercase tracking-wider">{t("subjects.recommended.selected")}</span></div>
          <h3 className="mt-4 text-xl font-semibold">{selected.name}</h3>
          <p className="mt-2 text-sm leading-relaxed text-[#747C76]">{selected.description}</p>
          <button type="button" onClick={() => onCreate(selected)} className="mt-6 inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#315B4C] px-4 text-sm font-semibold text-white transition hover:bg-[#264B3E] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#315B4C]">
            <BookOpen className="h-4 w-4" strokeWidth={1.8} /> {t("subjects.recommended.start")}
          </button>
          <p className="mt-3 text-center text-[11px] text-[#747C76]">{t("subjects.recommended.choice", { count: Math.max(0, selectedIndex + 1) })}</p>
        </div>
      </div>

      <div className="mt-6 grid grid-cols-2 gap-2 sm:grid-cols-5" aria-label={t("subjects.recommended.accessibleList")}>
        {subjects.map((subject) => <button type="button" key={`list-${subject.id}`} onClick={() => setSelectedId(subject.id)} className={`min-h-11 rounded-xl px-3 py-2 text-left text-xs font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#315B4C] ${subject.id === selectedId ? "bg-[#315B4C] text-white" : "bg-[#F5F4EF] text-[#747C76] hover:text-[#252B29]"}`}>{subject.name}</button>)}
      </div>
    </section>
  );
}
