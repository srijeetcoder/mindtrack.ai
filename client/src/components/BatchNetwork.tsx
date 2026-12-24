import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { BookOpen, Check, Copy, Loader2, Plus, Trash2, Users } from "lucide-react";
import { api, ApiError, type Batch, type BatchMaterial, type BatchStudent, type CommonMisconception, type MyBatch } from "../lib/api";

const card = "rounded-[22px] border border-[#e3dfd2] bg-white/80 p-5 shadow-[0_8px_28px_rgba(42,45,36,.045)] backdrop-blur-[14px] sm:p-6";
const input = "input-field min-h-11 w-full px-3.5 py-2.5 text-sm";

function errText(err: unknown, fallback: string) {
  return err instanceof ApiError ? err.message : fallback;
}

export function TeacherDashboard({ userName }: { userName: string }) {
  const { t } = useTranslation();
  const [batches, setBatches] = useState<Batch[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [students, setStudents] = useState<BatchStudent[]>([]);
  const [mistakes, setMistakes] = useState<CommonMisconception[]>([]);
  const [loading, setLoading] = useState(true);
  const [detailLoading, setDetailLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [newName, setNewName] = useState("");
  const [creating, setCreating] = useState(false);
  const [addEmail, setAddEmail] = useState("");
  const [adding, setAdding] = useState(false);
  const [addError, setAddError] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [materials, setMaterials] = useState<BatchMaterial[]>([]);
  const [syllabusTitle, setSyllabusTitle] = useState("");
  const [syllabusContent, setSyllabusContent] = useState("");
  const [addingSyllabus, setAddingSyllabus] = useState(false);

  const selected = batches.find((b) => b.id === selectedId) ?? null;

  const loadDetail = useCallback(async (batchId: string) => {
    setDetailLoading(true);
    try {
      const [s, m, mat] = await Promise.allSettled([api.teacherStudents(batchId), api.teacherMisconceptions(batchId), api.teacherMaterials(batchId)]);
      if (s.status === "fulfilled") setStudents(s.value.students);
      if (m.status === "fulfilled") setMistakes(m.value.misconceptions);
      if (mat.status === "fulfilled") setMaterials(mat.value.materials);
      // Only surface a load error when nothing could load; never show a raw
      // server permission string for a partially successful teacher load.
      if (s.status === "rejected" && m.status === "rejected" && mat.status === "rejected") setError(t("teacher.loadError"));
    } finally {
      setDetailLoading(false);
    }
  }, [t]);

  useEffect(() => {
    let alive = true;
    api.teacherBatches()
      .then(({ batches: list }) => {
        if (!alive) return;
        setBatches(list);
        if (list[0]) { setSelectedId(list[0].id); void loadDetail(list[0].id); }
      })
      .catch(() => { if (alive) setError(t("teacher.loadError")); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [loadDetail, t]);

  async function createBatch(e: React.FormEvent) {
    e.preventDefault();
    if (!newName.trim() || creating) return;
    setCreating(true); setError(null); setNotice(null);
    try {
      const { batch } = await api.createBatch(newName.trim());
      setBatches((cur) => [...cur, batch]);
      setSelectedId(batch.id);
      setStudents([]); setMistakes([]); setMaterials([]);
      setNewName("");
      setNotice(t("teacher.batchCreated", { code: batch.code }));
    } catch (err) {
      setError(errText(err, t("teacher.createError")));
    } finally { setCreating(false); }
  }

  async function addStudent(e: React.FormEvent) {
    e.preventDefault();
    if (!selected || !addEmail.trim() || adding) return;
    setAdding(true); setAddError(null); setNotice(null);
    try {
      const { student } = await api.addBatchStudent(selected.id, addEmail.trim());
      setStudents((cur) => [...cur, student]);
      setBatches((cur) => cur.map((b) => b.id === selected.id ? { ...b, studentCount: b.studentCount + 1 } : b));
      setAddEmail("");
      setNotice(t("teacher.studentAdded"));
    } catch (err) {
      const status = err instanceof ApiError ? err.status : null;
      const msg = err instanceof ApiError ? err.message : "";
      setAddError(
        status === 404 ? t("teacher.addNoAccount")
        : status === 409 ? t("teacher.addAlready")
        : msg.includes("not a student") ? t("teacher.addNotStudent")
        : status === 400 ? t("teacher.addInvalidEmail")
        : t("teacher.addError"),
      );
    } finally { setAdding(false); }
  }

  async function removeStudent(student: BatchStudent) {
    if (!selected) return;
    setError(null);
    try {
      await api.removeBatchStudent(selected.id, student.id);
      setStudents((cur) => cur.filter((s) => s.id !== student.id));
      setBatches((cur) => cur.map((b) => b.id === selected.id ? { ...b, studentCount: Math.max(0, b.studentCount - 1) } : b));
    } catch (err) {
      setError(errText(err, t("teacher.removeError")));
    }
  }

  async function addSyllabus(e: React.FormEvent) {
    e.preventDefault();
    if (!selected || !syllabusTitle.trim() || !syllabusContent.trim() || addingSyllabus) return;
    setAddingSyllabus(true); setError(null); setNotice(null);
    try {
      const { material, geniffyStatus } = await api.addBatchMaterial(selected.id, syllabusTitle.trim(), syllabusContent.trim());
      setMaterials((cur) => [material, ...cur]);
      setSyllabusTitle(""); setSyllabusContent("");
      setNotice(t(geniffyStatus === "synced" ? "teacher.syllabusAdded" : "teacher.syllabusAddedOffline"));
    } catch (err) {
      setError(errText(err, t("teacher.syllabusError")));
    } finally { setAddingSyllabus(false); }
  }

  async function onSyllabusFile(file: File | undefined) {
    if (!file) return;
    const text = await file.text();
    setSyllabusContent(text.slice(0, 100_000));
    if (!syllabusTitle.trim()) setSyllabusTitle(file.name.replace(/\.(txt|md)$/i, ""));
  }

  async function deleteMaterial(material: BatchMaterial) {
    if (!selected) return;
    setError(null);
    try {
      await api.deleteBatchMaterial(selected.id, material.id);
      setMaterials((cur) => cur.filter((m) => m.id !== material.id));
    } catch (err) {
      setError(errText(err, t("teacher.syllabusDeleteError")));
    }
  }

  async function copyCode(code: string) {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(code);
      window.setTimeout(() => setCopied(null), 2000);
    } catch { setCopied(null); }
  }

  return (
    <div className="mx-auto w-full max-w-6xl px-4 pb-16 pt-8 sm:px-6">
      <p className="text-xs font-bold uppercase tracking-[.18em] text-[#3c4f3a]">{t("teacher.workspace")}</p>
      <h1 className="mt-2 text-2xl font-semibold tracking-tight sm:text-3xl">{t("teacher.greeting", { name: userName.split(" ")[0] })}</h1>
      <p className="mt-2 max-w-2xl text-sm leading-relaxed text-[#65685c]">{t("teacher.subtitle")}</p>

      {notice && <p role="status" className="mt-5 rounded-2xl border border-[#D8DFC9] bg-[#F2F5EA] px-4 py-3 text-sm text-[#3c4f3a]">{notice}</p>}
      {error && <p role="alert" className="alert-error mt-5 px-4 py-3 text-sm">{error}</p>}

      <div className="mt-7 grid gap-5 lg:grid-cols-[340px_1fr]">
        <div className="space-y-5">
          <section className={card} aria-labelledby="teacher-batches-title">
            <h2 id="teacher-batches-title" className="font-semibold">{t("teacher.myBatches")}</h2>
            {loading ? (
              <p className="mt-4 flex items-center gap-2 text-sm text-[#65685c]"><Loader2 className="h-4 w-4 animate-spin" />{t("teacher.loading")}</p>
            ) : batches.length === 0 ? (
              <p className="mt-3 text-sm leading-relaxed text-[#65685c]">{t("teacher.noBatches")}</p>
            ) : (
              <ul className="mt-4 space-y-2">
                {batches.map((batch) => (
                  <li key={batch.id}>
                    <button
                      type="button"
                      onClick={() => { setSelectedId(batch.id); void loadDetail(batch.id); }}
                      aria-current={batch.id === selectedId}
                      className={`min-h-11 w-full rounded-2xl border px-4 py-3 text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3c4f3a] ${batch.id === selectedId ? "border-[#3c4f3a] bg-[#3c4f3a] text-white" : "border-[#e3dfd2] bg-white hover:bg-[#FFFDF6]"}`}
                    >
                      <span className="block truncate text-sm font-semibold">{batch.name}</span>
                      <span className={`mt-0.5 flex items-center gap-1.5 text-xs ${batch.id === selectedId ? "text-white/80" : "text-[#65685c]"}`}>
                        <Users className="h-3.5 w-3.5" />{t("teacher.studentCount", { count: batch.studentCount })} · {batch.code}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <form onSubmit={createBatch} className="mt-5 space-y-2.5">
              <label htmlFor="new-batch-name" className="block text-[13px] font-semibold">{t("teacher.createBatch")}</label>
              <input id="new-batch-name" data-allow-paste value={newName} onChange={(e) => setNewName(e.target.value)} placeholder={t("teacher.batchNamePlaceholder")} className={input} maxLength={120} />
              <button type="submit" disabled={creating || !newName.trim()} className="btn-primary btn-pill min-h-11 w-full px-4 text-sm disabled:opacity-50">
                {creating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}{t("teacher.createBtn")}
              </button>
            </form>
          </section>
        </div>

        <div className="min-w-0 space-y-5">
          {!selected ? (
            <section className={card}><p className="text-sm text-[#65685c]">{t("teacher.selectBatch")}</p></section>
          ) : (
            <>
              <section className={card}>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0">
                    <h2 className="truncate text-lg font-semibold">{selected.name}</h2>
                    <p className="mt-1 text-sm text-[#65685c]">{t("teacher.joinHint")}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <code className="rounded-xl bg-[#eef0e4] px-3.5 py-2 text-sm font-bold tracking-wider text-[#3c4f3a]">{selected.code}</code>
                    <button type="button" onClick={() => void copyCode(selected.code)} className="btn-secondary btn-pill min-h-11 px-3.5 text-sm font-semibold" aria-label={t("teacher.copyCode")}>
                      {copied === selected.code ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                      {copied === selected.code ? t("teacher.copied") : t("teacher.copyCode")}
                    </button>
                  </div>
                </div>
              </section>

              <section className={card} aria-labelledby="teacher-students-title">
                <h2 id="teacher-students-title" className="font-semibold">{t("teacher.students")} ({students.length})</h2>
                {detailLoading ? (
                  <p className="mt-4 flex items-center gap-2 text-sm text-[#65685c]"><Loader2 className="h-4 w-4 animate-spin" />{t("teacher.loading")}</p>
                ) : students.length === 0 ? (
                  <p className="mt-3 text-sm text-[#65685c]">{t("teacher.noStudents")}</p>
                ) : (
                  <ul className="mt-4 divide-y divide-[#EFEEE8]">
                    {students.map((student) => (
                      <li key={student.id} className="flex min-h-11 items-center justify-between gap-3 py-2.5">
                        <span className="min-w-0">
                          <span className="block truncate text-sm font-semibold">{student.name}</span>
                          <span className="block truncate text-xs text-[#65685c]">{student.email}</span>
                        </span>
                        <button type="button" onClick={() => void removeStudent(student)} aria-label={t("teacher.removeStudent", { name: student.name })} className="btn-destructive grid h-11 w-11 shrink-0 place-items-center rounded-xl">
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
                <form onSubmit={addStudent} className="mt-5 flex flex-col gap-2.5 sm:flex-row">
                  <label htmlFor="add-student-email" className="sr-only">{t("teacher.addByEmail")}</label>
                  <input id="add-student-email" data-allow-paste type="email" value={addEmail} onChange={(e) => { setAddEmail(e.target.value); setAddError(null); }} placeholder={t("teacher.addByEmail")} className={`${input} flex-1`} />
                  <button type="submit" disabled={adding || !addEmail.trim()} className="btn-primary btn-pill min-h-11 shrink-0 px-4 text-sm disabled:opacity-50">
                    {adding ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}{t("teacher.addBtn")}
                  </button>
                </form>
                {addError && <p role="alert" className="alert-error mt-3 px-4 py-3 text-sm">{addError}</p>}
              </section>

              <section className={card} aria-labelledby="teacher-syllabus-title">
                <h2 id="teacher-syllabus-title" className="flex items-center gap-2 font-semibold"><BookOpen className="h-4 w-4 text-[#3c4f3a]" />{t("teacher.syllabus")}</h2>
                <p className="mt-1 text-xs text-[#65685c]">{t("teacher.syllabusCopy")}</p>
                {detailLoading ? (
                  <p className="mt-4 flex items-center gap-2 text-sm text-[#65685c]"><Loader2 className="h-4 w-4 animate-spin" />{t("teacher.loading")}</p>
                ) : materials.length === 0 ? (
                  <p className="mt-3 text-sm text-[#65685c]">{t("teacher.noSyllabus")}</p>
                ) : (
                  <ul className="mt-4 divide-y divide-[#EFEEE8]">
                    {materials.map((material) => (
                      <li key={material.id} className="flex min-h-11 items-center justify-between gap-3 py-2.5">
                        <span className="min-w-0">
                          <span className="block truncate text-sm font-semibold">{material.filename}</span>
                          <span className="block text-xs text-[#65685c]">{new Date(material.uploadedAt).toLocaleDateString()} · {material.geniffySourceId ? t("teacher.syllabusSynced") : t("teacher.syllabusUnsynced")}</span>
                        </span>
                        <button type="button" onClick={() => void deleteMaterial(material)} aria-label={t("teacher.deleteSyllabus", { name: material.filename })} className="btn-destructive grid h-11 w-11 shrink-0 place-items-center rounded-xl">
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
                <form onSubmit={addSyllabus} className="mt-5 space-y-2.5">
                  <label htmlFor="syllabus-title" className="block text-[13px] font-semibold">{t("teacher.syllabusTitle")}</label>
                  <input id="syllabus-title" data-allow-paste value={syllabusTitle} onChange={(e) => setSyllabusTitle(e.target.value)} placeholder={t("teacher.syllabusTitlePlaceholder")} className={input} maxLength={200} />
                  <label htmlFor="syllabus-content" className="block text-[13px] font-semibold">{t("teacher.syllabusContent")}</label>
                  <textarea id="syllabus-content" data-allow-paste value={syllabusContent} onChange={(e) => setSyllabusContent(e.target.value)} placeholder={t("teacher.syllabusContentPlaceholder")} className={`${input} min-h-28 resize-y`} maxLength={100000} />
                  <label htmlFor="syllabus-file" className="block text-[13px] font-semibold">{t("teacher.syllabusFile")}</label>
                  <input id="syllabus-file" type="file" accept=".txt,.md,text/plain,text/markdown" onChange={(e) => void onSyllabusFile(e.target.files?.[0])} className="block w-full text-sm text-[#65685c] file:mr-3 file:min-h-11 file:rounded-full file:border file:border-[#e3dfd2] file:bg-white file:px-4 file:text-sm file:font-semibold" />
                  <button type="submit" disabled={addingSyllabus || !syllabusTitle.trim() || !syllabusContent.trim()} className="btn-primary btn-pill min-h-11 w-full px-4 text-sm disabled:opacity-50 sm:w-auto">
                    {addingSyllabus ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}{addingSyllabus ? t("teacher.syllabusAdding") : t("teacher.syllabusAdd")}
                  </button>
                </form>
              </section>

              <section className={card} aria-labelledby="teacher-mistakes-title">
                <h2 id="teacher-mistakes-title" className="font-semibold">{t("teacher.commonMistakes")}</h2>
                <p className="mt-1 text-xs text-[#65685c]">{t("teacher.commonMistakesCopy")}</p>
                {detailLoading ? (
                  <p className="mt-4 flex items-center gap-2 text-sm text-[#65685c]"><Loader2 className="h-4 w-4 animate-spin" />{t("teacher.loading")}</p>
                ) : mistakes.length === 0 ? (
                  <p className="mt-3 text-sm text-[#65685c]">{t("teacher.noMistakes")}</p>
                ) : (
                  <ol className="mt-4 space-y-3">
                    {mistakes.map((m, i) => (
                      <li key={m.misconceptionKey} className="rounded-2xl border border-[#e3dfd2] bg-[#FFFDF6] p-4">
                        <div className="flex flex-wrap items-baseline justify-between gap-2">
                          <p className="min-w-0 text-sm font-semibold"><span className="text-[#7A6A45]">#{i + 1}</span> {m.topic}</p>
                          <p className="text-xs font-bold text-[#3c4f3a]">{t("teacher.studentsAffected", { count: m.totalStudents })}</p>
                        </div>
                        <p className="mt-1.5 text-sm leading-relaxed text-[#4c5044]">{m.description}</p>
                        <div className="mt-3 flex flex-wrap gap-2 text-[11px] font-bold uppercase tracking-wide">
                          <span className="rounded-full bg-[#fdf3f0] px-2.5 py-1 text-[#A3392F]">{t("teacher.active")} {m.activeCount}</span>
                          <span className="rounded-full bg-[#FBF3DC] px-2.5 py-1 text-[#7A6A45]">{t("teacher.reinforcing")} {m.reinforcingCount}</span>
                          <span className="rounded-full bg-[#eef0e4] px-2.5 py-1 text-[#3c4f3a]">{t("teacher.mastered")} {m.masteredCount}</span>
                        </div>
                      </li>
                    ))}
                  </ol>
                )}
              </section>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

export function StudentBatches() {
  const { t } = useTranslation();
  const [batches, setBatches] = useState<MyBatch[]>([]);
  const [code, setCode] = useState("");
  const [loading, setLoading] = useState(true);
  const [joining, setJoining] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    api.myBatches()
      .then(({ batches: list }) => { if (alive) setBatches(list); })
      .catch(() => { if (alive) setError(t("batches.loadError")); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [t]);

  async function join(e: React.FormEvent) {
    e.preventDefault();
    if (!code.trim() || joining) return;
    setJoining(true); setError(null); setNotice(null);
    try {
      const { batch, alreadyJoined } = await api.joinBatch(code.trim().toUpperCase());
      if (!alreadyJoined) {
        const { batches: list } = await api.myBatches();
        setBatches(list);
      }
      setCode("");
      setNotice(alreadyJoined ? t("batches.alreadyJoined", { name: batch.name }) : t("batches.joined", { name: batch.name }));
    } catch (err) {
      setError(errText(err, t("batches.joinError")));
    } finally { setJoining(false); }
  }

  return (
    <section className={card} aria-labelledby="student-batches-title">
      <h2 id="student-batches-title" className="font-semibold">{t("batches.title")}</h2>
      <p className="mt-1 text-sm leading-relaxed text-[#65685c]">{t("batches.copy")}</p>
      {notice && <p role="status" className="mt-4 rounded-2xl border border-[#D8DFC9] bg-[#F2F5EA] px-4 py-3 text-sm text-[#3c4f3a]">{notice}</p>}
      {error && <p role="alert" className="alert-error mt-4 px-4 py-3 text-sm">{error}</p>}
      {loading ? (
        <p className="mt-4 flex items-center gap-2 text-sm text-[#65685c]"><Loader2 className="h-4 w-4 animate-spin" />{t("batches.loading")}</p>
      ) : batches.length === 0 ? (
        <p className="mt-4 text-sm text-[#65685c]">{t("batches.none")}</p>
      ) : (
        <ul className="mt-4 space-y-2">
          {batches.map((batch) => (
            <li key={batch.id} className="flex min-h-11 flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#e3dfd2] bg-[#FFFDF6] px-4 py-3">
              <span className="min-w-0">
                <span className="block truncate text-sm font-semibold">{batch.name}</span>
                <span className="block truncate text-xs text-[#65685c]">{t("batches.teacher", { name: batch.teacher.name })}</span>
              </span>
              <code className="rounded-lg bg-[#eef0e4] px-2.5 py-1 text-xs font-bold tracking-wider text-[#3c4f3a]">{batch.code}</code>
            </li>
          ))}
        </ul>
      )}
      <form onSubmit={join} className="mt-5 flex flex-col gap-2.5 sm:flex-row">
        <label htmlFor="join-batch-code" className="sr-only">{t("batches.codeLabel")}</label>
        <input id="join-batch-code" data-allow-paste value={code} onChange={(e) => setCode(e.target.value)} placeholder={t("batches.codePlaceholder")} className={`${input} flex-1 uppercase`} maxLength={64} />
        <button type="submit" disabled={joining || !code.trim()} className="btn-primary btn-pill min-h-11 shrink-0 px-4 text-sm disabled:opacity-50">
          {joining ? <Loader2 className="h-4 w-4 animate-spin" /> : <Users className="h-4 w-4" />}{t("batches.joinBtn")}
        </button>
      </form>
    </section>
  );
}
