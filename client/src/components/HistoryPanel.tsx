import { useTranslation } from "react-i18next";
import { Award, CheckCircle2, Clock, Flame, XCircle } from "lucide-react";
import type { DashboardResponse } from "../lib/api";

interface HistoryPanelProps {
  dashboard: DashboardResponse | null;
  loading: boolean;
}

export function HistoryPanel({ dashboard, loading }: HistoryPanelProps) {
  const { t } = useTranslation();

  if (loading && !dashboard) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
        Loading...
      </div>
    );
  }

  if (!dashboard) {
    return null;
  }

  const statCards = [
    {
      label: t("history.totalAttempts"),
      value: dashboard.stats.totalAttempts,
      icon: Clock,
      tone: "text-slate-700 bg-slate-100 border border-slate-200",
    },
    {
      label: t("history.active"),
      value: dashboard.stats.activeMisconceptions,
      icon: Flame,
      tone: "text-rose-700 bg-rose-50 border border-rose-200",
    },
    {
      label: t("history.reinforcing"),
      value: dashboard.stats.reinforcingMisconceptions,
      icon: CheckCircle2,
      tone: "text-amber-700 bg-amber-50 border border-amber-200",
    },
    {
      label: t("history.mastered"),
      value: dashboard.stats.masteredMisconceptions,
      icon: Award,
      tone: "text-emerald-700 bg-emerald-50 border border-emerald-200",
    },
  ];

  return (
    <div className="space-y-6 max-w-[1100px] mx-auto">
      {/* Stats Grid */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {statCards.map((card) => {
          const Icon = card.icon;
          return (
            <div
              key={card.label}
              className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-500">{card.label}</span>
                <span className={`rounded-lg p-1.5 ${card.tone}`}>
                  <Icon className="h-4 w-4" />
                </span>
              </div>
              <p className="mt-2 text-2xl font-bold text-slate-900">{card.value}</p>
            </div>
          );
        })}
      </div>

      {/* Tracked Misconceptions */}
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm space-y-4">
        <h2 className="text-base font-semibold text-slate-900">
          {t("history.misconceptionsTitle")}
        </h2>

        {dashboard.misconceptions.length === 0 ? (
          <p className="text-sm text-slate-500">{t("history.noMisconceptions")}</p>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            {dashboard.misconceptions.map((m) => {
              const progressPct = Math.min(100, (m.correctTargetedStreak / 2) * 100);
              return (
                <div
                  key={m.id}
                  className="rounded-xl border border-slate-200 bg-white p-4 space-y-2.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <span className="text-[11px] font-semibold uppercase tracking-wide text-emerald-700">
                        {m.topic}
                      </span>
                      <p className="font-mono text-xs text-slate-900 font-semibold">
                        {m.misconceptionKey}
                      </p>
                    </div>
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                        m.status === "MASTERED"
                          ? "bg-emerald-100 text-emerald-800"
                          : m.status === "REINFORCING"
                            ? "bg-amber-100 text-amber-800"
                            : "bg-rose-100 text-rose-800"
                      }`}
                    >
                      {t(`status.${m.status}`)}
                    </span>
                  </div>

                  <p className="text-xs text-slate-600 leading-relaxed">{m.description}</p>

                  <div className="h-1.5 w-full rounded-full bg-slate-100 border border-slate-200 overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all ${
                        m.status === "MASTERED"
                          ? "bg-emerald-600"
                          : m.status === "REINFORCING"
                            ? "bg-amber-500"
                            : "bg-rose-400"
                      }`}
                      style={{ width: `${progressPct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Attempt History */}
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm space-y-4">
        <h2 className="text-base font-semibold text-slate-900">
          {t("history.attemptsTitle")}
        </h2>

        {dashboard.attempts.length === 0 ? (
          <p className="text-sm text-slate-500">{t("history.noAttempts")}</p>
        ) : (
          <div className="divide-y divide-slate-100">
            {dashboard.attempts.map((a) => (
              <div key={a.id} className="py-4 first:pt-0 last:pb-0 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    {a.isCorrect && a.reasoningValid ? (
                      <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
                    ) : (
                      <XCircle className="h-4 w-4 text-rose-500 shrink-0" />
                    )}
                    <span className="text-xs font-semibold text-emerald-700">{a.topic}</span>
                    {a.isTargeted && (
                      <span className="rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-medium text-amber-800 border border-amber-200">
                        {t("quiz.targetedBadge")}
                      </span>
                    )}
                  </div>
                  <span className="text-xs text-slate-400">
                    {new Date(a.createdAt).toLocaleString()}
                  </span>
                </div>

                <p className="text-sm font-medium text-slate-900">{a.questionText}</p>
                <div className="grid sm:grid-cols-2 gap-2 text-xs text-slate-600 bg-slate-50 rounded-lg p-3">
                  <div>
                    <span className="font-semibold text-slate-700">
                      {t("history.answerLabel")}:
                    </span>{" "}
                    {a.studentAnswer}
                  </div>
                  <div>
                    <span className="font-semibold text-slate-700">
                      {t("history.reasoningLabel")}:
                    </span>{" "}
                    {a.studentReasoning}
                  </div>
                </div>
                <p className="text-xs text-slate-600">
                  <span className="font-semibold text-slate-700">
                    {t("history.feedbackLabel")}:
                  </span>{" "}
                  {a.aiFeedback}
                </p>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}