import { useEffect, useState } from "react";
import { MathText } from "./MathText";
import { useTranslation } from "react-i18next";
import { Award, CheckCircle2, Clock, Flame, Languages, Loader2, RefreshCw, XCircle } from "lucide-react";
import { api, type DashboardResponse, type ProgressReportResponse } from "../lib/api";
import { asLanguage, formatDateTime } from "../lib/format";
import { SectionNav } from "./SectionNav";
import { MemoryJourney } from "./MemoryJourney";
import { useToast } from "./Toast";

interface HistoryPanelProps {
  dashboard: DashboardResponse | null;
  loading: boolean;
  onRefresh: () => void;
}

export function HistoryPanel({ dashboard, loading, onRefresh }: HistoryPanelProps) {
  const { t, i18n } = useTranslation();
  const toast = useToast();
  const [showOriginal, setShowOriginal] = useState<Record<string, boolean>>({});
  const [syncingId, setSyncingId] = useState<string | null>(null);
  const [report, setReport] = useState<ProgressReportResponse | null>(null);
  const [reportError, setReportError] = useState(false);
  useEffect(()=>{let c=false;setReportError(false);api.getProgressReport().then(d=>{if(!c)setReport(d)}).catch(()=>{if(!c)setReportError(true)});return()=>{c=true}},[dashboard?.stats.totalAttempts]);
  // Standalone A4 report document, shared by Download HTML and Print/PDF.
  // Report data carries topic + description only (no exact-words field),
  // so the misconception table shows the description verbatim.
  function buildReportHtml(autoPrint = false): string {
    if (!report) return "";
    const esc = (v: unknown) => String(v ?? "").replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]!));
    const locale = lang === "bn" ? "bn-IN" : "en-IN";
    const fmt = (d: string | null) => (d ? new Date(d).toLocaleDateString(locale, { day: "numeric", month: "short", year: "numeric" }) : "—");
    const counts = { ACTIVE: report.misconceptions.active.length, REINFORCING: report.misconceptions.reinforcing.length, MASTERED: report.misconceptions.mastered.length };
    const totalMisc = counts.ACTIVE + counts.REINFORCING + counts.MASTERED;
    const seg = (n: number) => (totalMisc ? Math.round((n / totalMisc) * 1000) / 10 : 0);
    const allMisc = [...report.misconceptions.active, ...report.misconceptions.reinforcing, ...report.misconceptions.mastered];
    const focus = [...new Set(report.misconceptions.active.map((m) => m.topic))].join(", ");
    const teacherNote = focus ? t("report.teacherNoteBody", { topics: focus }) : t("report.teacherNoteEmpty");
    const parentNote = report.attempts.accuracy !== null
      ? t("report.parentNoteBody", { name: report.student?.name ?? "", accuracy: report.attempts.accuracy })
      : t("report.parentNoteEmpty");
    const tile = (label: string, value: string, sub: string) =>
      `<div class="tile"><div class="tile-label">${esc(label)}</div><div class="tile-value">${esc(value)}</div><div class="tile-sub">${esc(sub)}</div></div>`;
    const subjectRows = report.subjects.map((s) => {
      const done = s.topics.filter((tp) => /MASTER|COMPLET|DONE/i.test(tp.status)).length;
      const pct = s.topics.length ? Math.round((done / s.topics.length) * 100) : 0;
      return `<div class="subj"><div class="subj-head"><span>${esc(s.name)}${s.academicLevel ? ` <span class="muted">· ${esc(s.academicLevel)}</span>` : ""}</span><span class="muted">${done}/${s.topics.length} · ${pct}%</span></div><div class="bar"><span style="width:${pct}%;background:#3c4f3a"></span></div>${s.topics.length ? `<div class="topics">${s.topics.map((tp) => `<span class="chip">${esc(tp.title)}</span>`).join("")}</div>` : ""}</div>`;
    }).join("") || `<p class="muted">${esc(t("report.noData"))}</p>`;
    const miscRows = allMisc.map((m) =>
      `<tr><td class="strong">${esc(m.topic)}</td><td>${esc(m.description)}</td><td><span class="pill pill-${esc(m.status)}">${esc(t(`status.${m.status}`, { defaultValue: m.status }))}</span></td></tr>`
    ).join("") || `<tr><td colspan="3" class="muted">${esc(t("report.noData"))}</td></tr>`;
    const mockRows = report.mockExams.map((m) =>
      `<tr><td class="strong">${esc(m.subject)}</td><td>${fmt(m.submittedAt)}</td><td>${m.correctCount ?? "—"}/${m.questionCount}</td><td class="strong">${m.percentage ?? "—"}%</td></tr>`
    ).join("") || `<tr><td colspan="4" class="muted">${esc(t("report.noData"))}</td></tr>`;
    return `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(t("report.title"))} — ${esc(report.student?.name)}</title><style>
@page{size:A4;margin:14mm 14mm 18mm}
*{box-sizing:border-box}body{margin:0;background:#f3f0e6;color:#23261e;font:14px/1.55 Inter,"Segoe UI",system-ui,"Noto Sans Bengali",sans-serif;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.sheet{max-width:820px;margin:32px auto;background:#fffdf8;padding:48px 52px;box-shadow:0 2px 6px rgb(42 45 36/.06),0 24px 60px -24px rgb(42 45 36/.25)}
header{display:flex;justify-content:space-between;align-items:flex-start;gap:24px;padding-bottom:20px;border-bottom:2px solid #3c4f3a}
.brand{display:flex;align-items:center;gap:12px}.mark{width:42px;height:42px;border-radius:12px;background:#3c4f3a;color:#fff;display:grid;place-items:center;font:600 22px Georgia,serif}
.wordmark{font:600 21px Georgia,"Noto Serif Bengali",serif;letter-spacing:.01em}.tagline{font-size:11px;color:#6b6e61;letter-spacing:.08em;text-transform:uppercase}
.head-meta{text-align:right}.head-meta h1{margin:0;font-size:19px;letter-spacing:-.02em}.muted{color:#6b6e61}.small{font-size:12px}
.student{margin:22px 0 4px;font-size:16px}.student b{font-size:19px;letter-spacing:-.01em}
h2{margin:30px 0 12px;font-size:12px;font-weight:700;letter-spacing:.09em;text-transform:uppercase;color:#3c4f3a}
.tiles{display:grid;grid-template-columns:repeat(4,1fr);gap:12px}
.tile{border:1px solid #e4e0d1;border-radius:14px;padding:14px 16px;background:#fff}
.tile-label{font-size:11px;font-weight:600;letter-spacing:.06em;text-transform:uppercase;color:#6b6e61}
.tile-value{margin-top:4px;font-size:26px;font-weight:650;letter-spacing:-.02em;font-variant-numeric:tabular-nums}
.tile-sub{font-size:12px;color:#6b6e61}
.bar{display:flex;height:9px;border-radius:999px;background:#eef0e4;overflow:hidden}.bar>span{display:block;height:100%}
.legend{display:flex;flex-wrap:wrap;gap:16px;margin-top:8px;font-size:12px;color:#4c5044}
.dot{display:inline-block;width:8px;height:8px;border-radius:50%;margin-right:6px}
.subj{margin-bottom:16px}.subj-head{display:flex;justify-content:space-between;gap:16px;margin-bottom:6px;font-weight:600}
.topics{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px}
.chip{font-size:11.5px;color:#4c5044;border:1px solid #e4e0d1;border-radius:999px;padding:2px 9px;background:#fff}
table{width:100%;border-collapse:collapse;font-size:13px}
th{text-align:left;font-size:11px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:#6b6e61;padding:8px 10px;border-bottom:1px solid #e4e0d1}
td{padding:9px 10px;border-bottom:1px solid #efecdf;vertical-align:top;color:#4c5044}td.strong{color:#23261e;font-weight:600;white-space:nowrap}
.pill{display:inline-block;white-space:nowrap;font-size:11px;font-weight:650;border-radius:999px;padding:2px 9px}
.pill-ACTIVE{background:#fbeeee;color:#a3392f}.pill-REINFORCING{background:#fff4d8;color:#7a5a1c}.pill-MASTERED{background:#eef0e4;color:#2e4034}
.notes{display:grid;grid-template-columns:1fr 1fr;gap:12px}
.note{border:1px solid #e4e0d1;border-left:3px solid #3c4f3a;border-radius:12px;padding:14px 16px;background:#fff}
.note h3{margin:0 0 6px;font-size:13px}.note p{margin:0;color:#4c5044;font-size:13px}
footer{margin-top:36px;padding-top:14px;border-top:1px solid #e4e0d1;font-size:11.5px;color:#5f6357;display:flex;justify-content:space-between;gap:16px}
section,.tile,.note,.subj,tr{break-inside:avoid}thead{display:table-header-group}
@media(max-width:640px){.sheet{margin:0;padding:28px 20px}.tiles{grid-template-columns:1fr 1fr}.notes{grid-template-columns:1fr}header{flex-direction:column}.head-meta{text-align:left}}
@media print{body{background:#fff}.sheet{max-width:none;margin:0;padding:0;box-shadow:none}footer{position:fixed;left:0;right:0;bottom:0;margin:0;background:#fff}}
</style></head><body><main class="sheet">
<header><div class="brand"><div class="mark">M</div><div><div class="wordmark">MindTrack AI</div><div class="tagline">${esc(t("report.title"))}</div></div></div>
<div class="head-meta"><h1>${esc(t("report.title"))}</h1><div class="muted small">${esc(t("report.generated"))}: ${esc(new Date(report.generatedAt).toLocaleString(locale))}</div></div></header>
<p class="student"><b>${esc(report.student?.name)}</b>${report.student?.email ? ` <span class="muted small">${esc(report.student.email)}</span>` : ""}</p>
<section><h2>${esc(t("report.summary"))}</h2><div class="tiles">
${tile(t("report.accuracy"), `${report.attempts.accuracy ?? "—"}%`, `${report.attempts.correct}/${report.attempts.total}`)}
${tile(t("history.totalAttempts"), String(report.attempts.total), t("report.questions"))}
${tile(t("history.mastered"), String(counts.MASTERED), `${t("history.active")}: ${counts.ACTIVE}`)}
${tile(t("report.mocks"), String(report.mockExams.length), report.mockExams[0]?.percentage != null ? `${report.mockExams[0].percentage}%` : "—")}
</div></section>
<section><h2>${esc(t("report.mastery"))}</h2>
<div class="bar"><span style="width:${seg(counts.MASTERED)}%;background:#3c4f3a"></span><span style="width:${seg(counts.REINFORCING)}%;background:#c99a3e"></span><span style="width:${seg(counts.ACTIVE)}%;background:#c45b52"></span></div>
<div class="legend"><span><span class="dot" style="background:#3c4f3a"></span>${esc(t("history.mastered"))} ${counts.MASTERED}</span><span><span class="dot" style="background:#c99a3e"></span>${esc(t("history.reinforcing"))} ${counts.REINFORCING}</span><span><span class="dot" style="background:#c45b52"></span>${esc(t("history.active"))} ${counts.ACTIVE}</span></div>
<div style="margin-top:20px">${subjectRows}</div></section>
<section><h2>${esc(t("report.misconceptions"))}</h2><table><thead><tr><th>${esc(t("report.topic"))}</th><th>${esc(t("report.description"))}</th><th>${esc(t("report.mastery"))}</th></tr></thead><tbody>${miscRows}</tbody></table></section>
<section><h2>${esc(t("report.mocks"))}</h2><table><thead><tr><th>${esc(t("report.subject"))}</th><th>${esc(t("report.date"))}</th><th>${esc(t("report.questions"))}</th><th>${esc(t("report.score"))}</th></tr></thead><tbody>${mockRows}</tbody></table></section>
<section><h2>${esc(t("report.teacherNote"))} · ${esc(t("report.parentNote"))}</h2><div class="notes">
<div class="note"><h3>${esc(t("report.teacherNote"))}</h3><p>${esc(teacherNote)}</p></div>
<div class="note"><h3>${esc(t("report.parentNote"))}</h3><p>${esc(parentNote)}</p></div></div></section>
<footer><span>${esc(t("report.footer"))}</span><span>${esc(fmt(report.generatedAt))}</span></footer>
</main>${autoPrint ? `<script>window.addEventListener("load",function(){setTimeout(function(){window.print()},60)})<\/script>` : ""}</body></html>`;
  }
  function downloadReport() {
    if (!report) return;
    const url = URL.createObjectURL(new Blob([buildReportHtml()], { type: "text/html" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "mindtrack-progress-report.html";
    a.click();
    URL.revokeObjectURL(url);
  }
  function printReport() {
    if (!report) return;
    const w = window.open("", "_blank");
    if (!w) { window.print(); return; }
    w.document.write(buildReportHtml(true));
    w.document.close();
  }
  const lang = asLanguage(i18n.language);
  const isBn = lang === "bn";

  if (loading && !dashboard) {
    return (
      <div className="rounded-[24px] border border-[#e3dfd2] bg-white p-8 text-center shadow-sm">
        <Loader2 className="mx-auto h-6 w-6 animate-spin text-[#3c4f3a]" strokeWidth={1.8} />
        <p className="mt-3 text-sm font-semibold text-[#2a2d24]">
          {isBn ? t("history.translationLoading") : t("history.loading")}
        </p>
        <p className="mt-1 text-xs text-[#65685c]">
          {isBn ? t("history.translationLoadingHint") : t("history.loadingHint")}
        </p>
      </div>
    );
  }

  if (!dashboard) return null;

  const failedKeys = new Set(isBn ? dashboard.translation?.failedKeys ?? [] : []);
  const translationIncomplete = isBn && failedKeys.size > 0;
  const status = dashboard.translation?.status;
  const translationUnavailable = isBn && (status === "unavailable" || status === "partial");

  const navigate = [
    { id: "history-overview", label: t("history.checkpoints.overview") },
    { id: "history-misconceptions", label: t("history.checkpoints.misconceptions") },
    { id: "history-attempts", label: t("history.checkpoints.attempts") },
  ];

  const statCards = [
    {
      label: t("history.totalAttempts"),
      value: dashboard.stats.totalAttempts,
      icon: Clock,
      tone: "bg-[#F5F4EF] text-[#3c4f3a]",
    },
    {
      label: t("history.active"),
      value: dashboard.stats.activeMisconceptions,
      icon: Flame,
      tone: "bg-[#FBEEEE] text-[#A3392F]",
    },
    {
      label: t("history.reinforcing"),
      value: dashboard.stats.reinforcingMisconceptions,
      icon: CheckCircle2,
      tone: "bg-[#FFF4D8] text-[#7A5A1C]",
    },
    {
      label: t("history.mastered"),
      value: dashboard.stats.masteredMisconceptions,
      icon: Award,
      tone: "bg-[#eef0e4] text-[#3c4f3a]",
    },
  ];

  function toggleOriginal(key: string) {
    setShowOriginal((current) => ({ ...current, [key]: !current[key] }));
  }

  function renderTranslatable(
    key: string,
    translated: string,
    original: string,
    options?: { inline?: boolean }
  ) {
    const failed = failedKeys.has(key);
    const showOrig = Boolean(showOriginal[key]);
    if (failed) {
      return (
        <span className="inline-flex flex-wrap items-center gap-2 align-middle">
          <span className="rounded-md bg-[#FFF8E6] px-2 py-0.5 text-[11px] font-semibold text-[#7A5A1C]">
            {t("common.translationUnavailable")}
          </span>
          <button
            type="button"
            onClick={() => toggleOriginal(key)}
            className="btn-quiet min-h-8 px-2 py-1 text-[11px]"
          >
            {showOrig ? t("common.hideOriginal") : t("common.viewOriginal")}
          </button>
          {showOrig && (
            <span lang="en" className="mt-1 block w-full rounded-lg border border-[#e3dfd2] bg-white p-2 text-xs text-[#4c5044]">
              <span className="mb-1 block text-[10px] font-bold uppercase tracking-wide text-[#65685c]">
                {t("history.originalTextLabel")}
              </span>
              <span className="whitespace-pre-wrap"><MathText text={original}/></span>
            </span>
          )}
        </span>
      );
    }
    return <span className={options?.inline ? "" : "whitespace-pre-wrap"}><MathText text={translated}/></span>;
  }

  return (
    <div className="mx-auto max-w-[1100px] space-y-6">
      <SectionNav items={navigate} ariaLabel={t("history.checkpoints.label")} />
      {reportError && !report && <p role="alert" className="alert-error px-4 py-3 text-sm">{t("report.title")} — {t("history.loadingHint")}</p>}
      {report && (() => {
        const counts = { ACTIVE: report.misconceptions.active.length, REINFORCING: report.misconceptions.reinforcing.length, MASTERED: report.misconceptions.mastered.length };
        const totalMisc = counts.ACTIVE + counts.REINFORCING + counts.MASTERED;
        const seg = (n: number) => (totalMisc ? (n / totalMisc) * 100 : 0);
        const allMisc = [...report.misconceptions.active, ...report.misconceptions.reinforcing, ...report.misconceptions.mastered];
        const focus = [...new Set(report.misconceptions.active.map((m) => m.topic))].join(", ");
        const tiles = [
          { label: t("report.accuracy"), value: `${report.attempts.accuracy ?? "—"}%`, sub: `${report.attempts.correct}/${report.attempts.total}` },
          { label: t("history.totalAttempts"), value: String(report.attempts.total), sub: t("report.questions") },
          { label: t("history.mastered"), value: String(counts.MASTERED), sub: `${t("history.active")}: ${counts.ACTIVE}` },
          { label: t("report.mocks"), value: String(report.mockExams.length), sub: report.mockExams[0]?.percentage != null ? `${report.mockExams[0].percentage}%` : "—" },
        ];
        return (
        <section id="progress-report" className="rounded-[20px] border border-[#e3dfd2] bg-white p-5 shadow-[0_1px_2px_rgba(42,45,36,.04),0_8px_24px_-16px_rgba(42,45,36,.14)] sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="text-[11px] font-bold uppercase tracking-[0.09em] text-[#3c4f3a]">MindTrack AI</p>
              <h2 className="mt-1 text-lg font-semibold tracking-tight text-[#2a2d24]">{t("report.title")} — {report.student?.name}</h2>
              <p className="mt-0.5 text-xs text-[#65685c]">{t("report.generated")}: {new Date(report.generatedAt).toLocaleString(lang === "bn" ? "bn-IN" : "en-IN")}</p>
            </div>
            <div className="report-actions flex gap-2">
              <button type="button" onClick={downloadReport} className="btn-secondary min-h-11 px-4 text-sm">{t("report.download")}</button>
              <button type="button" onClick={printReport} className="btn-primary min-h-11 px-4 text-sm">{t("report.print")}</button>
            </div>
          </div>

          <div className="mt-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
            {tiles.map((tile) => (
              <div key={tile.label} className="rounded-[14px] border border-[#e3dfd2] bg-[#FFFDF8] p-4">
                <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#65685c]">{tile.label}</p>
                <p className="mt-1 text-[26px] font-semibold leading-none tracking-tight text-[#2a2d24] tabular-nums">{tile.value}</p>
                <p className="mt-1.5 text-xs text-[#65685c]">{tile.sub}</p>
              </div>
            ))}
          </div>

          <h3 className="mt-6 text-[11px] font-bold uppercase tracking-[0.09em] text-[#3c4f3a]">{t("report.mastery")}</h3>
          <div className="mt-2.5 flex h-2 overflow-hidden rounded-full bg-[#eef0e4]" role="img" aria-label={`${t("history.mastered")} ${counts.MASTERED}, ${t("history.reinforcing")} ${counts.REINFORCING}, ${t("history.active")} ${counts.ACTIVE}`}>
            <span style={{ width: `${seg(counts.MASTERED)}%` }} className="bg-[#3c4f3a]" />
            <span style={{ width: `${seg(counts.REINFORCING)}%` }} className="bg-[#C99A3E]" />
            <span style={{ width: `${seg(counts.ACTIVE)}%` }} className="bg-[#C45B52]" />
          </div>
          <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-[#4c5044]">
            <span><span className="mr-1.5 inline-block h-2 w-2 rounded-full bg-[#3c4f3a]" />{t("history.mastered")} {counts.MASTERED}</span>
            <span><span className="mr-1.5 inline-block h-2 w-2 rounded-full bg-[#C99A3E]" />{t("history.reinforcing")} {counts.REINFORCING}</span>
            <span><span className="mr-1.5 inline-block h-2 w-2 rounded-full bg-[#C45B52]" />{t("history.active")} {counts.ACTIVE}</span>
          </div>

          <div className="mt-5 space-y-4">
            {report.subjects.length === 0 ? <p className="empty-state">{t("report.noData")}</p> : report.subjects.map((s) => {
              const done = s.topics.filter((tp) => /MASTER|COMPLET|DONE/i.test(tp.status)).length;
              const pct = s.topics.length ? Math.round((done / s.topics.length) * 100) : 0;
              return (
                <div key={s.id}>
                  <div className="flex items-baseline justify-between gap-3 text-sm">
                    <span className="font-semibold text-[#2a2d24]">{s.name}{s.academicLevel && <span className="font-normal text-[#65685c]"> · {s.academicLevel}</span>}</span>
                    <span className="text-xs text-[#65685c] tabular-nums">{done}/{s.topics.length} · {pct}%</span>
                  </div>
                  <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-[#eef0e4]"><div className="h-full rounded-full bg-[#3c4f3a] transition-all" style={{ width: `${pct}%` }} /></div>
                  {s.topics.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {s.topics.map((tp) => <span key={tp.title} className="rounded-full border border-[#e3dfd2] bg-white px-2.5 py-0.5 text-[11.5px] text-[#4c5044]">{tp.title}</span>)}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          <h3 className="mt-6 text-[11px] font-bold uppercase tracking-[0.09em] text-[#3c4f3a]">{t("report.misconceptions")}</h3>
          <div className="mt-2 overflow-x-auto">
            <table className="mt-table min-w-[520px]">
              <thead><tr><th>{t("report.topic")}</th><th>{t("report.description")}</th><th>{t("report.mastery")}</th></tr></thead>
              <tbody>
                {allMisc.length === 0 ? <tr><td colSpan={3}>{t("report.noData")}</td></tr> : allMisc.map((m, i) => (
                  <tr key={`${m.topic}-${i}`}>
                    <td className="whitespace-nowrap font-semibold text-[#2a2d24]">{m.topic}</td>
                    <td>{m.description}</td>
                    <td><span className={`inline-block whitespace-nowrap rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${m.status === "MASTERED" ? "bg-[#eef0e4] text-[#2e4034]" : m.status === "REINFORCING" ? "bg-[#FFF4D8] text-[#7A5A1C]" : "bg-[#FBEEEE] text-[#A3392F]"}`}>{t(`status.${m.status}`)}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <h3 className="mt-6 text-[11px] font-bold uppercase tracking-[0.09em] text-[#3c4f3a]">{t("report.mocks")}</h3>
          <div className="mt-2 overflow-x-auto">
            <table className="mt-table min-w-[440px]">
              <thead><tr><th>{t("report.subject")}</th><th>{t("report.date")}</th><th>{t("report.questions")}</th><th>{t("report.score")}</th></tr></thead>
              <tbody>
                {report.mockExams.length === 0 ? <tr><td colSpan={4}>{t("report.noData")}</td></tr> : report.mockExams.map((m, i) => (
                  <tr key={i}>
                    <td className="font-semibold text-[#2a2d24]">{m.subject}</td>
                    <td className="tabular-nums">{m.submittedAt ? new Date(m.submittedAt).toLocaleDateString(lang === "bn" ? "bn-IN" : "en-IN") : "—"}</td>
                    <td className="tabular-nums">{m.correctCount ?? "—"}/{m.questionCount}</td>
                    <td className="font-semibold text-[#2a2d24] tabular-nums">{m.percentage ?? "—"}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="mt-6 grid gap-3 sm:grid-cols-2">
            <div className="rounded-[12px] border border-[#e3dfd2] border-l-[3px] border-l-[#3c4f3a] bg-[#FFFDF8] p-4">
              <h3 className="text-[13px] font-semibold text-[#2a2d24]">{t("report.teacherNote")}</h3>
              <p className="mt-1 text-[13px] leading-relaxed text-[#4c5044]">{focus ? t("report.teacherNoteBody", { topics: focus }) : t("report.teacherNoteEmpty")}</p>
            </div>
            <div className="rounded-[12px] border border-[#e3dfd2] border-l-[3px] border-l-[#3c4f3a] bg-[#FFFDF8] p-4">
              <h3 className="text-[13px] font-semibold text-[#2a2d24]">{t("report.parentNote")}</h3>
              <p className="mt-1 text-[13px] leading-relaxed text-[#4c5044]">{report.attempts.accuracy !== null ? t("report.parentNoteBody", { name: report.student?.name ?? "", accuracy: report.attempts.accuracy }) : t("report.parentNoteEmpty")}</p>
            </div>
          </div>
          <p className="mt-5 border-t border-[#EFEEE8] pt-3 text-[11.5px] text-[#5f6357]">{t("report.footer")}</p>
        </section>
        );
      })()}
      <MemoryJourney dashboard={dashboard} />

      {loading && isBn && (
        <div className="flex items-center gap-2 rounded-2xl border border-[#dde0cd] bg-[#eef0e4] px-4 py-3 text-xs font-medium text-[#2e4034]">
          <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.9} />
          {t("history.translationLoading")}
        </div>
      )}

      {translationUnavailable && !loading && (
        <div className="flex items-start gap-2.5 rounded-2xl border border-[#EAD9AD] bg-[#FFF8E6] px-4 py-3 text-xs text-[#6B4A12]" role="status">
          <Languages className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.9} />
          <div>
            <p className="font-semibold">{t("common.translationUnavailable")}</p>
            <p className="mt-0.5 text-[#7A5A1C]">{t("common.translationUnavailableHint")}</p>
          </div>
        </div>
      )}

      {/* Overview */}
      <section id="history-overview" className="scroll-section space-y-5">
        <div className="flex items-center gap-2">
          <span className="grid h-7 w-7 place-items-center rounded-xl bg-[#eef0e4] text-[#3c4f3a]">
            <Award className="h-4 w-4" strokeWidth={1.8} />
          </span>
          <h2 className="text-lg font-semibold tracking-tight text-[#2a2d24]">{t("history.overviewHeading")}</h2>
        </div>
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          {statCards.map((card) => {
            const Icon = card.icon;
            return (
              <div key={card.label} className="rounded-[20px] border border-[#e3dfd2] bg-white p-4 shadow-[0_8px_24px_rgba(42,45,36,.03)]">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-[#65685c]">{card.label}</span>
                  <span className={`grid h-8 w-8 place-items-center rounded-xl ${card.tone}`}>
                    <Icon className="h-4 w-4" strokeWidth={1.8} />
                  </span>
                </div>
                <p className="mt-2 text-2xl font-semibold tracking-tight text-[#2a2d24]">{card.value}</p>
              </div>
            );
          })}
        </div>

        <div className="rounded-[20px] border border-[#e3dfd2] bg-white p-5 shadow-[0_8px_24px_rgba(42,45,36,.03)] sm:p-6">
          <h3 className="text-base font-semibold text-[#2a2d24]">{t("history.timelineHeading")}</h3>
          <div className="mt-4">
            {dashboard.timeline.length === 0 ? (
              <p className="empty-state">{t("history.noAttempts")}</p>
            ) : (
              <div className="space-y-2.5">
                {dashboard.timeline.map((event) => {
                  const label = event.type === "RELAPSE"
                    ? t("history.timelineRelapse")
                    : event.type === "MASTERY_TRANSITION"
                      ? t("history.timelineMastery")
                      : event.type === "CORRECT_TARGETED"
                        ? t("history.timelineCorrect")
                        : t("history.timelineIncorrect");
                  const tone = event.type === "RELAPSE"
                    ? "bg-[#FBEEEE] text-[#A3392F]"
                    : event.type === "MASTERY_TRANSITION"
                      ? "bg-[#eef0e4] text-[#3c4f3a]"
                      : event.type === "CORRECT_TARGETED"
                        ? "bg-[#eef0e4] text-[#2e4034]"
                        : "bg-[#FFF4D8] text-[#7A5A1C]";
                  return (
                    <div key={event.id} className="flex items-start justify-between gap-3 rounded-xl border border-[#EFEEE8] bg-[#FFFDF6] p-3 text-xs">
                      <div className="min-w-0">
                        <span className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-semibold ${tone}`}>{label}</span>
                        {event.attemptId && (
                          <p className="mt-1 break-all font-mono text-[10px] text-[#65685c]">
                            {t("history.attemptId")}: {event.attemptId}
                          </p>
                        )}
                        {event.masteryEventId && (
                          <p className="break-all font-mono text-[10px] text-[#65685c]">
                            {t("history.masteryEventId")}: {event.masteryEventId}
                          </p>
                        )}
                      </div>
                      <time className="shrink-0 text-[11px] text-[#65685c]">{formatDateTime(event.occurredAt, lang)}</time>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Misconceptions */}
      <section id="history-misconceptions" className="scroll-section rounded-[20px] border border-[#e3dfd2] bg-white p-5 shadow-[0_8px_24px_rgba(42,45,36,.03)] sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-semibold text-[#2a2d24]">{t("history.currentStatusHeading")}</h2>
          <span className="rounded-full bg-[#F5F4EF] px-2.5 py-1 text-[11px] font-semibold text-[#65685c]">
            {dashboard.misconceptions.length}
          </span>
        </div>

        {dashboard.misconceptions.length === 0 ? (
          <p className="empty-state mt-4">{t("history.noMisconceptions")}</p>
        ) : (
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            {dashboard.misconceptions.map((m) => {
              const progressPct = Math.min(100, (m.correctTargetedStreak / 2) * 100);
              const failed = failedKeys.has(`misconception:${m.id}`);
              return (
                <div key={m.id} className="space-y-2.5 rounded-2xl border border-[#e3dfd2] bg-[#FFFDF6] p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <span className="text-[11px] font-semibold uppercase tracking-wide text-[#3c4f3a]">{m.topic}</span>
                      <p className="break-all font-mono text-xs font-semibold text-[#2a2d24]">{m.misconceptionKey}</p>
                    </div>
                    <span
                      className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                        m.status === "MASTERED"
                          ? "bg-[#eef0e4] text-[#2e4034]"
                          : m.status === "REINFORCING"
                            ? "bg-[#FFF4D8] text-[#7A5A1C]"
                            : "bg-[#FBEEEE] text-[#A3392F]"
                      }`}
                    >
                      {t(`status.${m.status}`)}
                    </span>
                  </div>

                  <div className="text-xs leading-relaxed text-[#4c5044]">
                    {failed ? (
                      renderTranslatable(`misconception:${m.id}`, m.description, m.originalDescription)
                    ) : (
                      <>
                        <p><MathText text={m.description}/></p>
                        {isBn && m.originalDescription !== m.description && (
                          <>
                            <button
                              type="button"
                              onClick={() => toggleOriginal(`mc-orig-${m.id}`)}
                              className="btn-quiet mt-1.5 min-h-8 px-2 py-1 text-[11px]"
                            >
                              {showOriginal[`mc-orig-${m.id}`] ? t("common.hideOriginal") : t("common.viewOriginal")}
                            </button>
                            {showOriginal[`mc-orig-${m.id}`] && (
                              <p lang="en" className="mt-1 whitespace-pre-wrap rounded-lg border border-[#e3dfd2] bg-white p-2 text-[11px]">
                                <MathText text={m.originalDescription}/>
                              </p>
                            )}
                          </>
                        )}
                      </>
                    )}
                  </div>

                  <p className="text-[11px] text-[#65685c]">
                    {t("history.streakLabel")}: {m.correctTargetedStreak}/2 · {t("history.latestAttempt")}: {formatDateTime(m.lastSeenAt, lang)}
                  </p>

                  <div className="h-1.5 w-full overflow-hidden rounded-full border border-[#e3dfd2] bg-[#F5F4EF]">
                    <div
                      className={`h-full rounded-full transition-all ${
                        m.status === "MASTERED"
                          ? "bg-[#3c4f3a]"
                          : m.status === "REINFORCING"
                            ? "bg-[#C99A3E]"
                            : "bg-[#C45B52]"
                      }`}
                      style={{ width: `${progressPct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Attempt History */}
      <section id="history-attempts" className="scroll-section rounded-[20px] border border-[#e3dfd2] bg-white p-5 shadow-[0_8px_24px_rgba(42,45,36,.03)] sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-semibold text-[#2a2d24]">{t("history.attemptsTitle")}</h2>
          <span className="rounded-full bg-[#F5F4EF] px-2.5 py-1 text-[11px] font-semibold text-[#65685c]">
            {dashboard.attempts.length}
          </span>
        </div>

        {dashboard.attempts.length === 0 ? (
          <p className="empty-state mt-4">{t("history.noAttempts")}</p>
        ) : (
          <div className="mt-2 divide-y divide-[#EFEEE8]">
            {dashboard.attempts.map((a) => {
              const success = a.isCorrect && a.reasoningValid;
              const questionFailed = failedKeys.has(`attempt:${a.id}:question`);
              const answerFailed = failedKeys.has(`attempt:${a.id}:answer`);
              const reasoningFailed = failedKeys.has(`attempt:${a.id}:reasoning`);
              const feedbackFailed = failedKeys.has(`attempt:${a.id}:feedback`);
              const anyFailed = questionFailed || answerFailed || reasoningFailed || feedbackFailed;
              const origKey = `attempt-orig-${a.id}`;
              const showOrig = Boolean(showOriginal[origKey]);
              const hasDifferentOriginal = isBn && (
                a.originalQuestionText !== a.questionText ||
                a.originalStudentAnswer !== a.studentAnswer ||
                a.originalStudentReasoning !== a.studentReasoning ||
                a.originalAiFeedback !== a.aiFeedback
              );
              return (
                <div key={a.id} className="space-y-2.5 py-4 first:pt-0 last:pb-0">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex min-w-0 flex-wrap items-center gap-2">
                      {success ? (
                        <CheckCircle2 className="h-4 w-4 shrink-0 text-[#3c4f3a]" strokeWidth={1.9} />
                      ) : (
                        <XCircle className="h-4 w-4 shrink-0 text-[#B0453D]" strokeWidth={1.9} />
                      )}
                      <span className="text-xs font-semibold text-[#3c4f3a]">{a.topic}</span>
                      {a.isTargeted && (
                        <span className="rounded-full border border-[#EAD9AD] bg-[#FFF4D8] px-2 py-0.5 text-[10px] font-semibold text-[#7A5A1C]">
                          {t("quiz.targetedBadge")}
                        </span>
                      )}
                      {a.confidence && (
                        <span className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                          a.confidence === "SURE" && !success
                            ? "border-[#EAD9AD] bg-[#FFF4D8] text-[#7A5A1C]"
                            : "border-[#dde0cd] bg-[#eef0e4] text-[#3c4f3a]"
                        }`}>
                          {t(`confidence.badge.${a.confidence}`)}
                        </span>
                      )}
                    </div>
                    <time className="text-xs text-[#65685c]">{formatDateTime(a.createdAt, lang)}</time>
                  </div>

                  <div className="text-sm font-medium leading-relaxed text-[#2a2d24]">
                    {renderTranslatable(`attempt:${a.id}:question`, a.questionText, a.originalQuestionText)}
                  </div>

                  <div className="grid gap-2 rounded-xl border border-[#EFEEE8] bg-[#F5F4EF]/70 p-3 text-xs text-[#4c5044] sm:grid-cols-2">
                    <div>
                      <span className="font-semibold text-[#2a2d24]">{t("history.answerLabel")}:</span>{" "}
                      {renderTranslatable(`attempt:${a.id}:answer`, a.studentAnswer, a.originalStudentAnswer, { inline: true })}
                    </div>
                    <div>
                      <span className="font-semibold text-[#2a2d24]">{t("history.reasoningLabel")}:</span>{" "}
                      {renderTranslatable(`attempt:${a.id}:reasoning`, a.studentReasoning, a.originalStudentReasoning, { inline: true })}
                    </div>
                  </div>

                  <p className="text-xs leading-relaxed text-[#4c5044]">
                    <span className="font-semibold text-[#2a2d24]">{t("history.feedbackLabel")}:</span>{" "}
                    {renderTranslatable(`attempt:${a.id}:feedback`, a.aiFeedback, a.originalAiFeedback, { inline: true })}
                  </p>

                  {(hasDifferentOriginal || anyFailed) && isBn && (
                    <div>
                      <button
                        type="button"
                        onClick={() => toggleOriginal(origKey)}
                        className="btn-quiet min-h-8 px-2 py-1 text-[11px]"
                      >
                        {showOrig ? t("history.hideSourceText") : t("history.sourceText")}
                      </button>
                      {showOrig && (
                        <div lang="en" className="mt-1.5 space-y-1.5 rounded-xl border border-[#e3dfd2] bg-white p-3 text-xs text-[#4c5044]">
                          <p className="text-[10px] font-bold uppercase tracking-wide text-[#65685c]">{t("history.originalTextLabel")}</p>
                          <p className="whitespace-pre-wrap">{a.originalQuestionText}</p>
                          <p><strong>{t("history.answerLabel")}:</strong> {a.originalStudentAnswer}</p>
                          <p><strong>{t("history.reasoningLabel")}:</strong> <MathText text={a.originalStudentReasoning}/></p>
                          <p><strong>{t("history.feedbackLabel")}:</strong> <MathText text={a.originalAiFeedback}/></p>
                        </div>
                      )}
                    </div>
                  )}

                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[10px] text-[#65685c]">
                    <span>{t("history.provenance")}: {t("history.attemptId")} {a.id}</span>
                    {a.generatedQuestionId && <span>· {t("history.generatedQuestionId")}: {a.generatedQuestionId}</span>}
                    {a.geniffySourceId && <span>· {t("history.geniffySourceId")}: {a.geniffySourceId}</span>}
                    {a.geniffyMemoryId !== null && <span>· {t("history.geniffyMemoryId")}: {a.geniffyMemoryId}</span>}
                    <span className={a.geniffySyncStatus === "FAILED" ? "font-semibold text-[#A3392F]" : a.geniffySyncStatus === "COMPLETED" ? "font-semibold text-[#2e4034]" : "font-semibold text-[#7A5A1C]"}>
                      · {a.geniffySyncStatus === "FAILED" ? t("history.syncFailed") : a.geniffySyncStatus === "COMPLETED" ? t("history.syncComplete") : t("history.syncPending")}
                    </span>
                  </div>
                  {a.geniffySyncStatus === "FAILED" && (
                    <button
                      type="button"
                      disabled={syncingId === a.id}
                      onClick={async () => {
                        setSyncingId(a.id);
                        try {
                          await api.syncAttemptMemory(a.id);
                          toast.notify(t("history.retrySyncSuccess"), "success");
                          onRefresh();
                        } catch {
                          toast.notify(t("history.retrySyncFailed"), "error");
                        } finally {
                          setSyncingId(null);
                        }
                      }}
                      className="btn-secondary min-h-11 px-3 py-1.5 text-[11px]"
                    >
                      {syncingId === a.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
                      {syncingId === a.id ? t("history.retrySyncing") : t("history.retrySync")}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
