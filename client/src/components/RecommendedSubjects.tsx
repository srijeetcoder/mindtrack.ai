import { useMemo, useState } from "react";
import {
  Atom, Banknote, BarChart3, Briefcase, Calculator, Check, Code2, Coins, Cpu, Database,
  FlaskConical, Globe2, Landmark, Languages, Laptop, Leaf, LineChart, Megaphone, Network,
  Plus, Scale, Search, Sigma, Sparkles, TrendingUp, X,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import en from "../locales/en.json";
import bn from "../locales/bn.json";
import type { Subject as SavedSubject } from "../lib/api";

export interface RecommendedSubject {
  id: string;
  name: string;
  description: string;
  icon: typeof Sigma;
  tone: string;
}

type CatalogKey = keyof typeof en.subjects.catalog.items;
type CatalogGroup = "school" | "college";

interface CatalogSubject extends RecommendedSubject {
  group: CatalogGroup;
}

const CATALOG: Array<{ key: CatalogKey; group: CatalogGroup; icon: typeof Sigma; tone: string }> = [
  { key: "math", group: "school", icon: Sigma, tone: "bg-[#EEF5F1] text-[#315B4C]" },
  { key: "physics", group: "school", icon: Atom, tone: "bg-[#F5F4EF] text-[#3E5A50]" },
  { key: "chemistry", group: "school", icon: FlaskConical, tone: "bg-[#FFF4D8] text-[#7A5A1C]" },
  { key: "biology", group: "school", icon: Leaf, tone: "bg-[#EEF5F1] text-[#2F6B52]" },
  { key: "english", group: "school", icon: Languages, tone: "bg-[#F5F4EF] text-[#4E5B55]" },
  { key: "computerScience", group: "school", icon: Laptop, tone: "bg-[#EEF5F1] text-[#315B4C]" },
  { key: "history", group: "school", icon: Landmark, tone: "bg-[#FBF3E4] text-[#6B5420]" },
  { key: "geography", group: "school", icon: Globe2, tone: "bg-[#EEF5F1] text-[#2F6B52]" },
  { key: "economics", group: "school", icon: TrendingUp, tone: "bg-[#FFF4D8] text-[#7A5A1C]" },
  { key: "politicalScience", group: "school", icon: Scale, tone: "bg-[#F5F4EF] text-[#4E5B55]" },
  { key: "accounting", group: "college", icon: Calculator, tone: "bg-[#EEF5F1] text-[#315B4C]" },
  { key: "businessStudies", group: "college", icon: Briefcase, tone: "bg-[#FBF3E4] text-[#6B5420]" },
  { key: "finance", group: "college", icon: Coins, tone: "bg-[#FFF4D8] text-[#7A5A1C]" },
  { key: "statistics", group: "college", icon: BarChart3, tone: "bg-[#EEF5F1] text-[#2F6B52]" },
  { key: "programming", group: "college", icon: Code2, tone: "bg-[#EEF5F1] text-[#315B4C]" },
  { key: "dataStructures", group: "college", icon: Network, tone: "bg-[#F5F4EF] text-[#3E5A50]" },
  { key: "databaseManagement", group: "college", icon: Database, tone: "bg-[#EEF5F1] text-[#315B4C]" },
  { key: "computerOrganization", group: "college", icon: Cpu, tone: "bg-[#F5F4EF] text-[#4E5B55]" },
  { key: "marketing", group: "college", icon: Megaphone, tone: "bg-[#FFF4D8] text-[#7A5A1C]" },
  { key: "microeconomics", group: "college", icon: LineChart, tone: "bg-[#EEF5F1] text-[#2F6B52]" },
  { key: "macroeconomics", group: "college", icon: Banknote, tone: "bg-[#FBF3E4] text-[#6B5420]" },
];

// Wheel showcases a balanced selection from both school and college groups.
const WHEEL_KEYS: CatalogKey[] = [
  "math", "physics", "chemistry", "computerScience", "english",
  "programming", "dataStructures", "finance", "statistics", "accounting",
];

interface RecommendedSubjectsProps {
  onCreate: (preset?: RecommendedSubject) => void;
  savedSubjects?: SavedSubject[];
  onOpenSaved?: (subject: SavedSubject) => void;
  showCatalog?: boolean;
}

export function RecommendedSubjects({
  onCreate,
  savedSubjects = [],
  onOpenSaved,
  showCatalog = true,
}: RecommendedSubjectsProps) {
  const { t, i18n } = useTranslation();
  const [selectedKey, setSelectedKey] = useState<CatalogKey>("math");
  const [catalogQuery, setCatalogQuery] = useState("");

  const localizedName = (key: CatalogKey) =>
    i18n.language === "bn"
      ? bn.subjects.catalog.items[key].name
      : en.subjects.catalog.items[key].name;

  const subjects = useMemo<CatalogSubject[]>(
    () => CATALOG.map((item) => ({
      id: item.key,
      name: t(`subjects.catalog.items.${item.key}.name`),
      description: t(`subjects.catalog.items.${item.key}.description`),
      icon: item.icon,
      tone: item.tone,
      group: item.group,
    })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [t, i18n.language]
  );

  const findSaved = (item: Pick<RecommendedSubject, "id" | "name">): SavedSubject | undefined => {
    const key = item.id as CatalogKey;
    const candidates = new Set<string>([item.name.toLowerCase(), item.id.toLowerCase()]);
    if (en.subjects.catalog.items[key]) {
      candidates.add(en.subjects.catalog.items[key].name.toLowerCase());
      candidates.add(bn.subjects.catalog.items[key].name.toLowerCase());
    }
    return savedSubjects.find((subject) => candidates.has(subject.name.trim().toLowerCase()));
  };

  const wheelSubjects = WHEEL_KEYS.map((key) => subjects.find((subject) => subject.id === key)).filter(
    (subject): subject is CatalogSubject => Boolean(subject)
  );
  const selected = subjects.find((subject) => subject.id === selectedKey) ?? subjects[0];
  const selectedSaved = findSaved(selected);
  const selectedWheelIndex = wheelSubjects.findIndex((subject) => subject.id === selected.id);
  const SelectedIcon = selected.icon;

  const query = catalogQuery.trim().toLowerCase();
  const filteredCatalog = subjects.filter((subject) => {
    if (!query) return true;
    return (
      subject.name.toLowerCase().includes(query) ||
      subject.description.toLowerCase().includes(query) ||
      subject.id.toLowerCase().includes(query)
    );
  });
  const schoolCatalog = filteredCatalog.filter((subject) => subject.group === "school");
  const collegeCatalog = filteredCatalog.filter((subject) => subject.group === "college");

  const selectCatalogItem = (item: CatalogSubject) => setSelectedKey(item.id as CatalogKey);

  const renderCatalogCard = (item: CatalogSubject) => {
    const Icon = item.icon;
    const saved = findSaved(item);
    return (
      <article
        key={item.id}
        className={`flex flex-col rounded-[20px] border bg-white/90 p-4 transition duration-200 hover:-translate-y-0.5 hover:shadow-[0_14px_30px_rgba(37,43,41,.08)] focus-within:shadow-[0_14px_30px_rgba(37,43,41,.08)] ${
          item.id === selectedKey ? "border-[#315B4C]/60" : "border-[#E6E5DE]"
        }`}
      >
        <div className="flex items-start justify-between gap-2">
          <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-2xl ${item.tone}`}>
            <Icon className="h-[18px] w-[18px]" strokeWidth={1.8} />
          </span>
          {saved ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-[#EEF5F1] px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide text-[#315B4C]">
              <Check className="h-3 w-3" strokeWidth={2} /> {t("subjects.catalog.savedBadge")}
            </span>
          ) : (
            <span className="rounded-full border border-[#EAD9AD] bg-[#FFF9EA] px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide text-[#7A5A1C]">
              {t("subjects.catalog.suggestionBadge")}
            </span>
          )}
        </div>
        <h4 className="mt-3 text-sm font-semibold tracking-tight text-[#252B29]">{item.name}</h4>
        <p className="mt-1 flex-1 text-xs leading-relaxed text-[#747C76]">{item.description}</p>
        <div className="mt-4 flex flex-wrap items-center gap-2">
          {saved ? (
            <>
              <button
                type="button"
                onClick={() => {
                  selectCatalogItem(item);
                  if (saved && onOpenSaved) onOpenSaved(saved);
                  else onCreate({ ...item, name: item.name });
                }}
                className="btn-secondary min-h-10 px-3 py-2 text-xs"
              >
                {t("subjects.catalog.openSaved")}
              </button>
              <button
                type="button"
                onClick={() => {
                  selectCatalogItem(item);
                  onCreate(item);
                }}
                className="btn-quiet min-h-10 px-2.5 py-2 text-xs"
              >
                {t("subjects.catalog.addCopy")}
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() => {
                  selectCatalogItem(item);
                  onCreate(item);
                }}
                className="btn-secondary min-h-10 px-3 py-2 text-xs"
              >
                <Plus className="h-3.5 w-3.5" strokeWidth={1.9} /> {t("subjects.catalog.setup")}
              </button>
              <button
                type="button"
                onClick={() => selectCatalogItem(item)}
                className="btn-quiet min-h-10 px-2.5 py-2 text-xs"
              >
                {t("subjects.recommended.details")}
              </button>
            </>
          )}
        </div>
      </article>
    );
  };

  return (
    <>
      <section
        id="subjects-recommended"
        aria-labelledby="subjects-recommended-title"
        className="scroll-section relative overflow-hidden rounded-[26px] border border-[#E6E5DE] bg-gradient-to-br from-[#FFFDF6] via-[#FFFFFF] to-[#F5F4EF] p-5 shadow-[0_16px_40px_rgba(37,43,41,.05)] sm:p-7"
      >
        <div className="pointer-events-none absolute -right-20 -top-24 h-64 w-64 rounded-full bg-[radial-gradient(circle,rgba(255,244,216,.9),transparent_68%)]" aria-hidden="true" />
        <div className="pointer-events-none absolute -bottom-24 -left-16 h-64 w-64 rounded-full bg-[radial-gradient(circle,rgba(220,231,222,.75),transparent_70%)]" aria-hidden="true" />

        <div className="relative z-10 flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
          <div className="max-w-2xl">
            <p className="text-[11px] font-bold uppercase tracking-[.18em] text-[#315B4C]">{t("subjects.recommended.eyebrow")}</p>
            <h2 id="subjects-recommended-title" className="mt-2 text-2xl font-semibold tracking-tight text-[#252B29]">{t("subjects.recommended.title")}</h2>
            <p className="mt-1.5 text-sm leading-relaxed text-[#747C76]">{t("subjects.recommended.description")}</p>
          </div>
          <button type="button" onClick={() => onCreate()} className="btn-secondary min-h-11 shrink-0 px-4 text-sm">
            <Plus className="h-4 w-4" strokeWidth={1.8} /> {t("subjects.recommended.custom")}
          </button>
        </div>

        <div className="relative z-10 mt-7 grid items-center gap-7 lg:grid-cols-[minmax(0,1fr)_292px]">
          {/* Desktop subject wheel */}
          <div
            className="relative mx-auto hidden aspect-square w-full max-w-[600px] lg:block"
            role="group"
            aria-label={t("subjects.recommended.wheelLabel")}
          >
            <div className="subject-wheel-halo absolute inset-[3%] rounded-full" aria-hidden="true" />
            <div className="absolute inset-[5%] rounded-full border border-[#DCE7DE] bg-white/55 shadow-[inset_0_0_60px_rgba(49,91,76,.06)] backdrop-blur-[2px]" aria-hidden="true" />
            <div className="wheel-orbit-ring absolute inset-[6.5%] rounded-full border border-dashed border-[#C8D9CF]" aria-hidden="true" />
            <div className="absolute inset-[11%] rounded-full border border-[#FFF4D8]" aria-hidden="true" />

            <svg className="absolute inset-0 h-full w-full" viewBox="0 0 100 100" aria-hidden="true">
              {wheelSubjects.map((subject, index) => {
                const angle = (index / wheelSubjects.length) * Math.PI * 2 - Math.PI / 2;
                const x = 50 + Math.cos(angle) * 41.5;
                const y = 50 + Math.sin(angle) * 41.5;
                const isSelected = subject.id === selectedKey;
                return (
                  <line
                    key={subject.id}
                    x1="50"
                    y1="50"
                    x2={x}
                    y2={y}
                    stroke={isSelected ? "#315B4C" : "#D6E3DB"}
                    strokeWidth={isSelected ? 0.55 : 0.35}
                    strokeDasharray={isSelected ? undefined : "1.6 2.2"}
                    strokeLinecap="round"
                    opacity={isSelected ? 0.75 : 0.9}
                  />
                );
              })}
            </svg>

            {/* Layered central learning path focal element */}
            <div className="absolute inset-[24%] rounded-full border border-white/80 bg-[radial-gradient(circle_at_32%_26%,#FFFFFF_0%,#FFFDF6_48%,#FFF4D8_100%)] shadow-[0_24px_60px_rgba(49,91,76,.16),inset_0_2px_0_rgba(255,255,255,.9)]">
              <div className="absolute inset-[8%] rounded-full border border-[#DCE7DE]/80 bg-white/70 backdrop-blur-sm" />
              <div className="absolute inset-[15%] grid place-items-center rounded-full bg-gradient-to-br from-white to-[#F5F8F4] p-3 text-center shadow-[inset_0_0_24px_rgba(49,91,76,.06)]">
                <div>
                  <span className="mx-auto grid h-11 w-11 place-items-center rounded-2xl bg-[#315B4C] text-white shadow-[0_10px_24px_rgba(49,91,76,.24)]">
                    <Sparkles className="h-5 w-5" strokeWidth={1.7} />
                  </span>
                  <p className="mt-2 text-[11px] font-bold uppercase tracking-[.14em] text-[#315B4C]">{t("subjects.recommended.center")}</p>
                  <p className="mx-auto mt-1 max-w-[128px] text-[10px] leading-snug text-[#747C76]">{t("subjects.recommended.centerDesc")}</p>
                  {selectedWheelIndex >= 0 && (
                    <p className="mt-2 inline-flex items-center rounded-full bg-[#FFF4D8] px-2 py-0.5 text-[10px] font-semibold text-[#7A5A1C]">
                      {t("subjects.recommended.choice", { current: selectedWheelIndex + 1, total: wheelSubjects.length })}
                    </p>
                  )}
                </div>
              </div>
            </div>

            {wheelSubjects.map((subject, index) => {
              const Icon = subject.icon;
              const angle = (index / wheelSubjects.length) * Math.PI * 2 - Math.PI / 2;
              const left = 50 + Math.cos(angle) * 41.5;
              const top = 50 + Math.sin(angle) * 41.5;
              const isSelected = subject.id === selectedKey;
              return (
                <button
                  type="button"
                  key={subject.id}
                  aria-pressed={isSelected}
                  aria-label={subject.name}
                  onClick={() => setSelectedKey(subject.id as CatalogKey)}
                  className={`wheel-bubble absolute grid aspect-square place-items-center rounded-full border bg-white/95 p-2 backdrop-blur focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#315B4C] focus-visible:ring-offset-2 ${
                    isSelected
                      ? "wheel-bubble-selected border-[#315B4C]"
                      : "border-[#E6E5DE] hover:border-[#B8CDBB]"
                  }`}
                  style={{ left: `${left}%`, top: `${top}%`, animationDelay: `${index * -0.55}s` }}
                >
                  <span className="flex flex-col items-center justify-center">
                    <span className={`grid h-8 w-8 place-items-center rounded-full ${subject.tone}`}>
                      <Icon className="h-4 w-4" strokeWidth={1.8} />
                    </span>
                    <span className="mt-1.5 max-w-[94px] break-words px-1 text-center text-[10.5px] font-semibold leading-[1.2] text-[#252B29]">
                      {subject.name}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>

          {/* Mobile subject bubble grid */}
          <div className="lg:hidden">
            <p className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-[#747C76]">{t("subjects.recommended.mobileSelectorLabel")}</p>
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3" role="group" aria-label={t("subjects.recommended.accessibleList")}>
              {wheelSubjects.map((subject) => {
                const Icon = subject.icon;
                const isSelected = subject.id === selectedKey;
                return (
                  <button
                    type="button"
                    key={`mobile-${subject.id}`}
                    onClick={() => setSelectedKey(subject.id as CatalogKey)}
                    aria-pressed={isSelected}
                    className={`flex min-h-[84px] flex-col items-center justify-center gap-1.5 rounded-[22px] border p-2.5 text-center transition duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#315B4C] focus-visible:ring-offset-2 ${
                      isSelected
                        ? "border-[#315B4C] bg-[#EEF5F1] shadow-[0_0_0_4px_#DCE7DE]"
                        : "border-[#E6E5DE] bg-white/90 hover:border-[#B8CDBB]"
                    }`}
                  >
                    <span className={`grid h-8 w-8 place-items-center rounded-full ${subject.tone}`}>
                      <Icon className="h-4 w-4" strokeWidth={1.8} />
                    </span>
                    <span className="text-[11px] font-semibold leading-tight text-[#252B29]">{subject.name}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Selected subject detail */}
          <aside className="rounded-[22px] border border-[#E6E5DE] bg-white/85 p-5 shadow-[0_12px_30px_rgba(37,43,41,.05)] backdrop-blur">
            <div className="flex items-center gap-2 text-[#315B4C]">
              <span className="grid h-6 w-6 place-items-center rounded-full bg-[#EEF5F1]">
                <Check className="h-3.5 w-3.5" strokeWidth={2} />
              </span>
              <span className="text-[11px] font-bold uppercase tracking-[.14em]">{t("subjects.recommended.selected")}</span>
            </div>
            <div className="mt-4 flex items-center gap-3">
              <span className={`grid h-11 w-11 shrink-0 place-items-center rounded-2xl ${selected.tone}`}>
                <SelectedIcon className="h-5 w-5" strokeWidth={1.8} />
              </span>
              <div className="min-w-0">
                <h3 className="text-lg font-semibold leading-tight tracking-tight text-[#252B29]">{selected.name}</h3>
                <span className={`mt-1 inline-flex rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${
                  selectedSaved
                    ? "bg-[#EEF5F1] text-[#315B4C]"
                    : "border border-[#EAD9AD] bg-[#FFF9EA] text-[#7A5A1C]"
                }`}>
                  {selectedSaved ? t("subjects.recommended.savedBadge") : t("subjects.recommended.suggestionBadge")}
                </span>
              </div>
            </div>
            <p className="mt-3 text-sm leading-relaxed text-[#747C76]">{selected.description}</p>

            {selectedSaved ? (
              <div className="mt-6 space-y-2">
                <button
                  type="button"
                  onClick={() => {
                    if (onOpenSaved) onOpenSaved(selectedSaved);
                    else onCreate({ ...selected, name: selected.name });
                  }}
                  className="btn-primary min-h-11 w-full px-4 text-sm"
                >
                  {t("subjects.recommended.openSaved")}
                </button>
                <button
                  type="button"
                  onClick={() => onCreate(selected)}
                  className="btn-secondary min-h-11 w-full px-4 text-sm"
                >
                  {t("subjects.recommended.createCopy")}
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => onCreate(selected)}
                className="btn-primary mt-6 min-h-11 w-full px-4 text-sm"
              >
                {t("subjects.recommended.start")}
              </button>
            )}
            <p className="mt-3 text-center text-[11px] text-[#747C76]">
              {selected.group === "school" ? t("subjects.catalog.groupSchool") : t("subjects.catalog.groupCollege")}
            </p>
          </aside>
        </div>

        <div className="relative z-10 mt-6 hidden flex-wrap gap-2 lg:flex" aria-label={t("subjects.recommended.accessibleList")} role="group">
          {wheelSubjects.map((subject) => {
            const isSelected = subject.id === selectedKey;
            return (
              <button
                type="button"
                key={`list-${subject.id}`}
                onClick={() => setSelectedKey(subject.id as CatalogKey)}
                aria-pressed={isSelected}
                className={`min-h-10 rounded-xl px-3 py-2 text-left text-xs font-semibold transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#315B4C] focus-visible:ring-offset-2 ${
                  isSelected
                    ? "bg-[#315B4C] text-white"
                    : "border border-transparent bg-[#F5F4EF] text-[#747C76] hover:border-[#D9E4DD] hover:text-[#252B29]"
                }`}
              >
                {subject.name}
              </button>
            );
          })}
        </div>
      </section>

      {showCatalog && (
        <section
          id="subjects-catalog"
          aria-labelledby="subjects-catalog-title"
          className="scroll-section rounded-[26px] border border-[#E6E5DE] bg-white/85 p-5 shadow-[0_14px_36px_rgba(37,43,41,.04)] sm:p-7"
        >
          <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-end">
            <div className="max-w-2xl">
              <p className="text-[11px] font-bold uppercase tracking-[.18em] text-[#315B4C]">{t("subjects.catalog.eyebrow")}</p>
              <h2 id="subjects-catalog-title" className="mt-2 text-2xl font-semibold tracking-tight text-[#252B29]">{t("subjects.catalog.title")}</h2>
              <p className="mt-1.5 text-sm leading-relaxed text-[#747C76]">{t("subjects.catalog.description")}</p>
            </div>
            <div className="relative w-full lg:max-w-xs">
              <label htmlFor="catalog-search" className="sr-only">{t("subjects.catalog.searchLabel")}</label>
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#747C76]" strokeWidth={1.8} />
              <input
                id="catalog-search"
                type="search"
                value={catalogQuery}
                onChange={(event) => setCatalogQuery(event.target.value)}
                placeholder={t("subjects.catalog.searchPlaceholder")}
                className="input-field min-h-11 w-full pl-10 pr-10 text-sm"
              />
              {catalogQuery && (
                <button
                  type="button"
                  onClick={() => setCatalogQuery("")}
                  aria-label={t("common.clearSearch")}
                  className="absolute right-2.5 top-1/2 grid h-8 w-8 -translate-y-1/2 place-items-center rounded-full text-[#747C76] transition-colors hover:bg-[#F5F4EF] hover:text-[#252B29] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#315B4C]"
                >
                  <X className="h-4 w-4" strokeWidth={1.8} />
                </button>
              )}
            </div>
          </div>

          {filteredCatalog.length === 0 ? (
            <div className="mt-7 rounded-2xl border border-dashed border-[#D9E4DD] bg-[#FFFDF6] p-8 text-center">
              <Search className="mx-auto h-7 w-7 text-[#315B4C]" strokeWidth={1.6} />
              <p className="mt-3 text-sm font-semibold text-[#252B29]">{t("subjects.catalog.noResults")}</p>
              <p className="mt-1 text-xs text-[#747C76]">{t("subjects.catalog.emptyQueryHint")}</p>
              <button type="button" onClick={() => setCatalogQuery("")} className="btn-secondary mt-4 min-h-10 px-4 text-xs">
                {t("common.clearSearch")}
              </button>
            </div>
          ) : (
            <div className="mt-7 space-y-8">
              {[
                { key: "school" as const, title: t("subjects.catalog.groupSchool"), items: schoolCatalog },
                { key: "college" as const, title: t("subjects.catalog.groupCollege"), items: collegeCatalog },
              ].filter((group) => group.items.length > 0).map((group) => (
                <div key={group.key} data-catalog-group={group.key}>
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <h3 className="flex items-center gap-2 text-sm font-semibold text-[#252B29]">
                      <span className="h-2 w-2 rounded-full bg-[#315B4C]" aria-hidden="true" />
                      {group.title}
                    </h3>
                    <span className="rounded-full bg-[#F5F4EF] px-2.5 py-1 text-[11px] font-semibold text-[#747C76]">
                      {t("subjects.catalog.countLabel", { count: group.items.length })}
                    </span>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                    {group.items.map(renderCatalogCard)}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}
    </>
  );
}
