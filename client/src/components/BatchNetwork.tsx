import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  AlertTriangle, BookOpen, Check, Compass, Copy, Inbox, Layers, Link2, Loader2,
  Megaphone, MessageCircle, NotebookPen, Plus, Send, Trash2, Users,
} from "lucide-react";
import {
  api, ApiError,
  type Batch, type BatchMaterial, type BatchMaterialKind, type BatchMessage,
  type BatchStudent, type CommonMisconception, type MyBatch,
} from "../lib/api";

const card = "rounded-[22px] border border-[#e3dfd2] bg-white/80 p-5 shadow-[0_8px_28px_rgba(42,45,36,.045)] backdrop-blur-[14px] sm:p-6";
const input = "input-field min-h-11 w-full px-3.5 py-2.5 text-sm";
const muted = "text-sm leading-relaxed text-[#65685c]";

type Section = "overview" | "batches" | "students" | "mistakes" | "notes" | "messages";

function errText(err: unknown, fallback: string) {
  return err instanceof ApiError ? err.message : fallback;
}

function Loading({ label }: { label: string }) {
  return <p className="mt-4 flex items-center gap-2 text-sm text-[#65685c]"><Loader2 className="h-4 w-4 animate-spin" />{label}</p>;
}

export function TeacherDashboard({ userName }: { userName: string }) {
  const { t } = useTranslation();
  const [section, setSection] = useState<Section>("overview");
  const [batches, setBatches] = useState<Batch[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [students, setStudents] = useState<BatchStudent[]>([]);
  const [mistakes, setMistakes] = useState<CommonMisconception[]>([]);
  const [materials, setMaterials] = useState<BatchMaterial[]>([]);
  const [messages, setMessages] = useState<BatchMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [detailLoading, setDetailLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);

  const [newName, setNewName] = useState("");
  const [creating, setCreating] = useState(false);
  const [addEmail, setAddEmail] = useState("");
  const [adding, setAdding] = useState(false);
  const [addError, setAddError] = useState<string | null>(null);

  const [noteKind, setNoteKind] = useState<BatchMaterialKind>("NOTE");
  const [noteTitle, setNoteTitle] = useState("");
  const [noteContent, setNoteContent] = useState("");
  const [addingNote, setAddingNote] = useState(false);
  const [noteError, setNoteError] = useState<string | null>(null);

  const [announcement, setAnnouncement] = useState("");
  const [postingAnnouncement, setPostingAnnouncement] = useState(false);
  const [announceError, setAnnounceError] = useState<string | null>(null);
  const [chatStudentId, setChatStudentId] = useState<string | null>(null);
  const [directBody, setDirectBody] = useState("");
  const [sendingDirect, setSendingDirect] = useState(false);
  const [directError, setDirectError] = useState<string | null>(null);

  const selected = batches.find((b) => b.id === selectedId) ?? null;
  const announcements = useMemo(() => messages.filter((m) => m.recipient === null), [messages]);
  const unread = useMemo(
    () => messages.filter((m) => m.sender.role === "STUDENT" && m.recipient !== null && !m.readAt).length,
    [messages],
  );
  const activeTotal = useMemo(() => mistakes.reduce((sum, m) => sum + m.activeCount, 0), [mistakes]);
  const totalStudents = useMemo(() => batches.reduce((sum, b) => sum + b.studentCount, 0), [batches]);
  const chatStudent = students.find((s) => s.id === chatStudentId) ?? students[0] ?? null;
  const thread = useMemo(() => {
    if (!chatStudent) return [];
    return messages.filter(
      (m) => m.recipient !== null && (m.sender.id === chatStudent.id || m.recipient.id === chatStudent.id),
    );
  }, [messages, chatStudent]);

  const loadDetail = useCallback(async (batchId: string) => {
    setDetailLoading(true);
    try {
      const [s, m, mat, msg] = await Promise.allSettled([
        api.teacherStudents(batchId), api.teacherMisconceptions(batchId),
        api.teacherMaterials(batchId), api.teacherMessages(batchId),
      ]);
      if (s.status === "fulfilled") setStudents(s.value.students);
      if (m.status === "fulfilled") setMistakes(m.value.misconceptions);
      if (mat.status === "fulfilled") setMaterials(mat.value.materials);
      if (msg.status === "fulfilled") setMessages(msg.value.messages);
      if ([s, m, mat, msg].every((r) => r.status === "rejected")) setError(t("teacher.loadError"));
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

  function selectBatch(id: string) {
    setSelectedId(id);
    setChatStudentId(null);
    setStudents([]); setMistakes([]); setMaterials([]); setMessages([]);
    void loadDetail(id);
  }

  async function createBatch(e: React.FormEvent) {
    e.preventDefault();
    if (!newName.trim() || creating) return;
    setCreating(true); setError(null); setNotice(null);
    try {
      const { batch } = await api.createBatch(newName.trim());
      setBatches((cur) => [...cur, batch]);
      setSelectedId(batch.id);
      setStudents([]); setMistakes([]); setMaterials([]); setMessages([]);
      setNewName("");
      setNotice(t("teacher.batchCreated", { code: batch.code }));
      setSection("batches");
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

  async function addNote(e: React.FormEvent) {
    e.preventDefault();
    if (!selected || !noteTitle.trim() || !noteContent.trim() || addingNote) return;
    setAddingNote(true); setNoteError(null); setNotice(null);
    try {
      const { material, geniffyStatus } = await api.addBatchMaterial(selected.id, noteTitle.trim(), noteContent.trim(), noteKind);
      setMaterials((cur) => [material, ...cur]);
      setNoteTitle(""); setNoteContent("");
      setNotice(t(geniffyStatus === "unavailable" ? "teacher.noteAddedOffline" : "teacher.noteAdded"));
    } catch (err) {
      setNoteError(errText(err, t("teacher.noteError")));
    } finally { setAddingNote(false); }
  }

  async function onNoteFile(file: File | undefined) {
    if (!file) return;
    const text = await file.text();
    setNoteContent(text.slice(0, 100_000));
    if (!noteTitle.trim()) setNoteTitle(file.name.replace(/\.(txt|md)$/i, ""));
  }

  async function deleteMaterial(material: BatchMaterial) {
    if (!selected) return;
    setNoteError(null);
    try {
      await api.deleteBatchMaterial(selected.id, material.id);
      setMaterials((cur) => cur.filter((m) => m.id !== material.id));
    } catch (err) {
      setNoteError(errText(err, t("teacher.noteDeleteError")));
    }
  }

  async function postAnnouncement(e: React.FormEvent) {
    e.preventDefault();
    if (!selected || !announcement.trim() || postingAnnouncement) return;
    setPostingAnnouncement(true); setAnnounceError(null); setNotice(null);
    try {
      const { message } = await api.postAnnouncement(selected.id, announcement.trim());
      setMessages((cur) => [...cur, message]);
      setAnnouncement("");
      setNotice(t("teacher.announcePosted"));
    } catch (err) {
      setAnnounceError(errText(err, t("teacher.announceError")));
    } finally { setPostingAnnouncement(false); }
  }

  async function sendDirect(e: React.FormEvent) {
    e.preventDefault();
    if (!selected || !chatStudent || !directBody.trim() || sendingDirect) return;
    setSendingDirect(true); setDirectError(null); setNotice(null);
    try {
      const { message } = await api.sendStudentMessage(selected.id, chatStudent.id, directBody.trim());
      setMessages((cur) => [...cur, message]);
      setDirectBody("");
      setNotice(t("teacher.messageSent"));
    } catch (err) {
      setDirectError(errText(err, t("teacher.messageError")));
    } finally { setSendingDirect(false); }
  }

  async function copyCode(code: string) {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(code);
      window.setTimeout(() => setCopied(null), 2000);
    } catch { setCopied(null); }
  }

  const nav: Array<{ id: Section; label: string; icon: typeof Compass; badge?: number }> = [
    { id: "overview", label: t("teacher.navOverview"), icon: Compass },
    { id: "batches", label: t("teacher.navBatches"), icon: Layers },
    { id: "students", label: t("teacher.navStudents"), icon: Users },
    { id: "mistakes", label: t("teacher.navMistakes"), icon: AlertTriangle, badge: activeTotal || undefined },
    { id: "notes", label: t("teacher.navNotes"), icon: NotebookPen },
    { id: "messages", label: t("teacher.navMessages"), icon: MessageCircle, badge: unread || undefined },
  ];

  const joinCodeCard = selected && (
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
  );

  const batchList = (
    <>
      {loading ? <Loading label={t("teacher.loading")} />
      : batches.length === 0 ? <p className={`mt-3 ${muted}`}>{t("teacher.noBatches")}</p>
      : (
        <ul className="mt-4 space-y-2">
          {batches.map((batch) => (
            <li key={batch.id}>
              <button
                type="button"
                onClick={() => selectBatch(batch.id)}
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
    </>
  );

  const mistakesList = detailLoading ? <Loading label={t("teacher.loading")} />
    : mistakes.length === 0 ? <p className={`mt-3 ${muted}`}>{t("teacher.noMistakes")}</p>
    : (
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
    );

  return (
    <div className="mx-auto flex w-full max-w-[1440px] flex-col gap-5 px-4 pb-16 pt-6 sm:px-6 lg:flex-row lg:px-8">
      {/* Mobile top bar */}
      <nav aria-label={t("teacher.workspace")} className="flex gap-2 overflow-x-auto pb-1 lg:hidden">
        {nav.map(({ id, label, icon: Icon, badge }) => (
          <button
            key={id} type="button" onClick={() => setSection(id)} aria-current={section === id}
            className={`flex min-h-11 shrink-0 items-center gap-2 rounded-full border px-4 text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3c4f3a] ${section === id ? "border-[#3c4f3a] bg-[#3c4f3a] text-white" : "border-[#e3dfd2] bg-white/80 text-[#4c5044]"}`}
          >
            <Icon className="h-4 w-4" />{label}
            {badge ? <span className="rounded-full bg-[#A3392F] px-2 py-0.5 text-[11px] font-bold text-white">{badge}</span> : null}
          </button>
        ))}
      </nav>

      {/* Desktop sidebar, mirroring the student dashboard */}
      <aside className="sticky top-[96px] hidden h-[calc(100dvh-120px)] w-[240px] shrink-0 flex-col gap-4 overflow-y-auto p-1 lg:flex">
        <div className="sidebar-card rounded-[20px] border border-white/65 bg-[#FFFDF6]/[.68] p-2 shadow-[0_8px_28px_rgba(42,45,36,.045)] backdrop-blur-[14px]">
          <p className="px-3 pb-1 pt-2 text-[11px] font-bold uppercase tracking-[.16em] text-[#7A6A45]">{t("teacher.workspace")}</p>
          {nav.map(({ id, label, icon: Icon, badge }) => (
            <button
              key={id} type="button" onClick={() => setSection(id)} aria-current={section === id}
              className={`sidebar-link flex min-h-12 w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3c4f3a] ${section === id ? "bg-[#3c4f3a] text-white" : "text-[#4c5044] hover:bg-[#eef0e4]"}`}
            >
              <Icon className="h-[18px] w-[18px] shrink-0" strokeWidth={1.8} />
              <span className="min-w-0 flex-1 truncate">{label}</span>
              {badge ? <span className="rounded-full bg-[#A3392F] px-2 py-0.5 text-[11px] font-bold text-white">{badge}</span> : null}
            </button>
          ))}
        </div>
        <div className="rounded-[20px] border border-white/65 bg-[#FFFDF6]/[.68] p-4 shadow-[0_8px_28px_rgba(42,45,36,.045)] backdrop-blur-[14px]">
          <label htmlFor="global-batch" className="block text-[11px] font-bold uppercase tracking-[.16em] text-[#7A6A45]">{t("teacher.myBatches")}</label>
          <select
            id="global-batch" value={selectedId ?? ""} disabled={loading || batches.length === 0}
            onChange={(e) => selectBatch(e.target.value)}
            className="input-field mt-2 min-h-11 w-full px-3 py-2.5 text-sm font-semibold"
          >
            {batches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select>
          {selected && <p className="mt-2 text-xs text-[#65685c]">{t("teacher.studentCount", { count: selected.studentCount })} · {selected.code}</p>}
        </div>
      </aside>

      <div className="min-w-0 flex-1">
        <p className="text-xs font-bold uppercase tracking-[.18em] text-[#3c4f3a]">{t("teacher.workspace")}</p>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight sm:text-3xl">{t("teacher.greeting", { name: userName.split(" ")[0] })}</h1>
        <p className={`mt-2 max-w-2xl ${muted}`}>{section === "overview" ? t("teacher.overviewCopy") : t("teacher.subtitle")}</p>

        {/* Mobile batch selector */}
        <div className="mt-5 lg:hidden">
          <label htmlFor="global-batch-mobile" className="block text-[13px] font-semibold">{t("teacher.myBatches")}</label>
          <select
            id="global-batch-mobile" value={selectedId ?? ""} disabled={loading || batches.length === 0}
            onChange={(e) => selectBatch(e.target.value)}
            className="input-field mt-1.5 min-h-11 w-full px-3 py-2.5 text-sm font-semibold"
          >
            {batches.map((b) => <option key={b.id} value={b.id}>{b.name} · {b.code}</option>)}
          </select>
        </div>

        {notice && <p role="status" className="mt-5 rounded-2xl border border-[#D8DFC9] bg-[#F2F5EA] px-4 py-3 text-sm text-[#3c4f3a]">{notice}</p>}
        {error && <p role="alert" className="alert-error mt-5 px-4 py-3 text-sm">{error}</p>}

        <div className="mt-7 space-y-5">
          {section === "overview" && (
            <>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
                {[
                  { label: t("teacher.statBatches"), value: batches.length, icon: Layers },
                  { label: t("teacher.statStudents"), value: totalStudents, icon: Users },
                  { label: t("teacher.statActive"), value: activeTotal, icon: AlertTriangle },
                  { label: t("teacher.statNotes"), value: materials.length, icon: NotebookPen },
                  { label: t("teacher.statUnread"), value: unread, icon: Inbox },
                ].map(({ label, value, icon: Icon }) => (
                  <div key={label} className={`${card} !p-4`}>
                    <Icon className="h-5 w-5 text-[#3c4f3a]" strokeWidth={1.8} />
                    <p className="mt-2 text-2xl font-semibold tracking-tight">{loading || detailLoading ? "…" : value}</p>
                    <p className="mt-0.5 text-xs font-semibold text-[#65685c]">{label}</p>
                  </div>
                ))}
              </div>
              {joinCodeCard}
              <section className={card}>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h2 className="font-semibold">{t("teacher.topMistake")}</h2>
                  <button type="button" onClick={() => setSection("mistakes")} className="btn-secondary btn-pill min-h-11 px-4 text-sm font-semibold">{t("teacher.viewMistakes")}</button>
                </div>
                {detailLoading ? <Loading label={t("teacher.loading")} />
                : mistakes[0] ? (
                  <div className="mt-4 rounded-2xl border border-[#e3dfd2] bg-[#FFFDF6] p-4">
                    <p className="text-sm font-semibold">{mistakes[0].topic} · {t("teacher.studentsAffected", { count: mistakes[0].totalStudents })}</p>
                    <p className="mt-1.5 text-sm leading-relaxed text-[#4c5044]">{mistakes[0].description}</p>
                  </div>
                ) : <p className={`mt-3 ${muted}`}>{t("teacher.noTopMistake")}</p>}
              </section>
              <section className={card}>
                <h2 className="font-semibold">{t("teacher.quickActions")}</h2>
                <div className="mt-4 flex flex-wrap gap-2.5">
                  <button type="button" onClick={() => setSection("messages")} className="btn-primary btn-pill min-h-11 px-4 text-sm"><Megaphone className="h-4 w-4" />{t("teacher.announceClass")}</button>
                  <button type="button" onClick={() => setSection("notes")} className="btn-secondary btn-pill min-h-11 px-4 text-sm font-semibold"><NotebookPen className="h-4 w-4" />{t("teacher.addNote")}</button>
                  <button type="button" onClick={() => setSection("messages")} className="btn-secondary btn-pill min-h-11 px-4 text-sm font-semibold"><MessageCircle className="h-4 w-4" />{t("teacher.messageStudent")}</button>
                </div>
              </section>
            </>
          )}

          {section === "batches" && (
            <>
              <section className={card} aria-labelledby="teacher-batches-title">
                <h2 id="teacher-batches-title" className="font-semibold">{t("teacher.myBatches")}</h2>
                {batchList}
              </section>
              {joinCodeCard}
            </>
          )}

          {section !== "overview" && section !== "batches" && !selected && (
            <section className={card}><p className={muted}>{t("teacher.selectBatch")}</p></section>
          )}

          {section === "students" && selected && (
            <section className={card} aria-labelledby="teacher-students-title">
              <h2 id="teacher-students-title" className="font-semibold">{t("teacher.students")} ({students.length})</h2>
              {detailLoading ? <Loading label={t("teacher.loading")} />
              : students.length === 0 ? <p className={`mt-3 ${muted}`}>{t("teacher.noStudents")}</p>
              : (
                <ul className="mt-4 divide-y divide-[#EFEEE8]">
                  {students.map((student) => (
                    <li key={student.id} className="flex min-h-11 items-center justify-between gap-3 py-2.5">
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-semibold">{student.name}</span>
                        <span className="block truncate text-xs text-[#65685c]">{student.email} · {t("teacher.joinedOn", { date: new Date(student.joinedAt).toLocaleDateString() })}</span>
                      </span>
                      <span className="flex shrink-0 items-center gap-2">
                        <button
                          type="button" aria-label={t("teacher.messageAction", { name: student.name })}
                          onClick={() => { setChatStudentId(student.id); setSection("messages"); }}
                          className="btn-secondary grid h-11 w-11 place-items-center rounded-xl"
                        >
                          <MessageCircle className="h-4 w-4" />
                        </button>
                        <button type="button" onClick={() => void removeStudent(student)} aria-label={t("teacher.removeStudent", { name: student.name })} className="btn-destructive grid h-11 w-11 place-items-center rounded-xl">
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </span>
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
          )}

          {section === "mistakes" && selected && (
            <section className={card} aria-labelledby="teacher-mistakes-title">
              <h2 id="teacher-mistakes-title" className="font-semibold">{t("teacher.commonMistakes")}</h2>
              <p className="mt-1 text-xs text-[#65685c]">{t("teacher.commonMistakesCopy")}</p>
              {mistakesList}
            </section>
          )}

          {section === "notes" && selected && (
            <section className={card} aria-labelledby="teacher-notes-title">
              <h2 id="teacher-notes-title" className="flex items-center gap-2 font-semibold"><BookOpen className="h-4 w-4 text-[#3c4f3a]" />{t("teacher.notes")}</h2>
              <p className="mt-1 text-xs text-[#65685c]">{t("teacher.notesCopy")}</p>
              {detailLoading ? <Loading label={t("teacher.loading")} />
              : materials.length === 0 ? <p className={`mt-3 ${muted}`}>{t("teacher.noNotes")}</p>
              : (
                <ul className="mt-4 divide-y divide-[#EFEEE8]">
                  {materials.map((material) => (
                    <li key={material.id} className="flex min-h-11 items-center justify-between gap-3 py-2.5">
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-semibold">{material.filename}</span>
                        <span className="mt-1 flex flex-wrap items-center gap-2 text-xs text-[#65685c]">
                          <span className="rounded-full bg-[#eef0e4] px-2 py-0.5 font-bold text-[#3c4f3a]">
                            {t(material.kind === "LINK" ? "teacher.kindLink" : material.kind === "NOTE" ? "teacher.kindNote" : "teacher.kindSyllabus")}
                          </span>
                          {new Date(material.uploadedAt).toLocaleDateString()}
                          {material.kind === "SYLLABUS" && <>· {material.geniffySourceId ? t("teacher.syllabusSynced") : t("teacher.syllabusUnsynced")}</>}
                          {material.kind === "LINK" && material.content && (
                            <a href={material.content} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-semibold text-[#3c4f3a] underline underline-offset-2">
                              <Link2 className="h-3.5 w-3.5" />{t("teacher.openLink")}
                            </a>
                          )}
                        </span>
                        {material.kind !== "LINK" && material.content && (
                          <span className="mt-1 line-clamp-2 block text-xs leading-relaxed text-[#65685c]">{material.content}</span>
                        )}
                      </span>
                      <button type="button" onClick={() => void deleteMaterial(material)} aria-label={t("teacher.deleteNote", { name: material.filename })} className="btn-destructive grid h-11 w-11 shrink-0 place-items-center rounded-xl">
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              <form onSubmit={addNote} className="mt-5 space-y-2.5">
                <div className="flex flex-wrap gap-2" role="group" aria-label={t("teacher.notes")}>
                  {(["NOTE", "LINK", "SYLLABUS"] as BatchMaterialKind[]).map((kind) => (
                    <button
                      key={kind} type="button" onClick={() => setNoteKind(kind)} aria-pressed={noteKind === kind}
                      className={`min-h-11 rounded-full border px-4 text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3c4f3a] ${noteKind === kind ? "border-[#3c4f3a] bg-[#3c4f3a] text-white" : "border-[#e3dfd2] bg-white text-[#4c5044]"}`}
                    >
                      {t(kind === "LINK" ? "teacher.kindLink" : kind === "NOTE" ? "teacher.kindNote" : "teacher.kindSyllabus")}
                    </button>
                  ))}
                </div>
                <label htmlFor="note-title" className="block text-[13px] font-semibold">{t("teacher.noteTitle")}</label>
                <input id="note-title" data-allow-paste value={noteTitle} onChange={(e) => setNoteTitle(e.target.value)} placeholder={t("teacher.noteTitlePlaceholder")} className={input} maxLength={200} />
                {noteKind === "LINK" ? (
                  <>
                    <label htmlFor="note-link" className="block text-[13px] font-semibold">{t("teacher.linkUrl")}</label>
                    <input id="note-link" data-allow-paste type="url" value={noteContent} onChange={(e) => setNoteContent(e.target.value)} placeholder={t("teacher.linkPlaceholder")} className={input} maxLength={2000} />
                  </>
                ) : (
                  <>
                    <label htmlFor="note-content" className="block text-[13px] font-semibold">{t("teacher.noteContent")}</label>
                    <textarea id="note-content" data-allow-paste value={noteContent} onChange={(e) => setNoteContent(e.target.value)} placeholder={t("teacher.noteContentPlaceholder")} className={`${input} min-h-28 resize-y`} maxLength={100000} />
                    <label htmlFor="note-file" className="block text-[13px] font-semibold">{t("teacher.noteFile")}</label>
                    <input id="note-file" type="file" accept=".txt,.md,text/plain,text/markdown" onChange={(e) => void onNoteFile(e.target.files?.[0])} className="block w-full text-sm text-[#65685c] file:mr-3 file:min-h-11 file:rounded-full file:border file:border-[#e3dfd2] file:bg-white file:px-4 file:text-sm file:font-semibold" />
                  </>
                )}
                <button type="submit" disabled={addingNote || !noteTitle.trim() || !noteContent.trim()} className="btn-primary btn-pill min-h-11 w-full px-4 text-sm disabled:opacity-50 sm:w-auto">
                  {addingNote ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}{addingNote ? t("teacher.noteAdding") : t("teacher.noteAdd")}
                </button>
                {noteError && <p role="alert" className="alert-error px-4 py-3 text-sm">{noteError}</p>}
              </form>
            </section>
          )}

          {section === "messages" && selected && (
            <>
              <section className={card} aria-labelledby="teacher-announce-title">
                <h2 id="teacher-announce-title" className="flex items-center gap-2 font-semibold"><Megaphone className="h-4 w-4 text-[#3c4f3a]" />{t("teacher.announcements")}</h2>
                {detailLoading ? <Loading label={t("teacher.loading")} />
                : announcements.length === 0 ? <p className={`mt-3 ${muted}`}>{t("teacher.noAnnouncements")}</p>
                : (
                  <ul className="mt-4 space-y-3">
                    {[...announcements].reverse().map((m) => (
                      <li key={m.id} className="rounded-2xl border border-[#e3dfd2] bg-[#FFFDF6] p-4">
                        <p className="text-sm leading-relaxed text-[#2a2d24]">{m.body}</p>
                        <p className="mt-2 text-xs text-[#65685c]">{m.sender.name} · {new Date(m.createdAt).toLocaleString()}</p>
                      </li>
                    ))}
                  </ul>
                )}
                <form onSubmit={postAnnouncement} className="mt-5 space-y-2.5">
                  <label htmlFor="announcement-body" className="sr-only">{t("teacher.announcements")}</label>
                  <textarea id="announcement-body" data-allow-paste value={announcement} onChange={(e) => setAnnouncement(e.target.value)} placeholder={t("teacher.announcePlaceholder")} className={`${input} min-h-20 resize-y`} maxLength={4000} />
                  <button type="submit" disabled={postingAnnouncement || !announcement.trim()} className="btn-primary btn-pill min-h-11 px-4 text-sm disabled:opacity-50">
                    {postingAnnouncement ? <Loader2 className="h-4 w-4 animate-spin" /> : <Megaphone className="h-4 w-4" />}{t("teacher.announceBtn")}
                  </button>
                  {announceError && <p role="alert" className="alert-error px-4 py-3 text-sm">{announceError}</p>}
                </form>
              </section>

              <section className={card} aria-labelledby="teacher-direct-title">
                <h2 id="teacher-direct-title" className="flex items-center gap-2 font-semibold"><MessageCircle className="h-4 w-4 text-[#3c4f3a]" />{t("teacher.directMessages")}</h2>
                {students.length === 0 ? <p className={`mt-3 ${muted}`}>{t("teacher.noStudents")}</p> : (
                  <>
                    <label htmlFor="chat-student" className="mt-4 block text-[13px] font-semibold">{t("teacher.chooseStudent")}</label>
                    <select
                      id="chat-student" value={chatStudent?.id ?? ""}
                      onChange={(e) => setChatStudentId(e.target.value)}
                      className="input-field mt-1.5 min-h-11 w-full px-3 py-2.5 text-sm font-semibold sm:max-w-sm"
                    >
                      {students.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                    </select>
                    {detailLoading ? <Loading label={t("teacher.loading")} />
                    : thread.length === 0 ? <p className={`mt-4 ${muted}`}>{t("teacher.noMessages")}</p>
                    : (
                      <ul className="mt-4 space-y-2.5">
                        {thread.map((m) => {
                          const mine = m.sender.role === "TEACHER";
                          return (
                            <li key={m.id} className={`flex ${mine ? "justify-end" : "justify-start"}`}>
                              <div className={`max-w-[85%] rounded-2xl px-4 py-3 sm:max-w-[70%] ${mine ? "bg-[#3c4f3a] text-white" : "border border-[#e3dfd2] bg-[#FFFDF6] text-[#2a2d24]"}`}>
                                <p className="whitespace-pre-wrap text-sm leading-relaxed">{m.body}</p>
                                <p className={`mt-1.5 text-[11px] ${mine ? "text-white/70" : "text-[#65685c]"}`}>
                                  {mine ? t("teacher.you") : m.sender.name} · {new Date(m.createdAt).toLocaleString()}
                                  {!mine && !m.readAt ? ` · ${t("teacher.unread")}` : ""}
                                </p>
                              </div>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                    <form onSubmit={sendDirect} className="mt-5 flex flex-col gap-2.5 sm:flex-row">
                      <label htmlFor="direct-body" className="sr-only">{t("teacher.directMessages")}</label>
                      <input id="direct-body" data-allow-paste value={directBody} onChange={(e) => setDirectBody(e.target.value)} placeholder={t("teacher.messagePlaceholder")} className={`${input} flex-1`} maxLength={4000} />
                      <button type="submit" disabled={sendingDirect || !directBody.trim() || !chatStudent} className="btn-primary btn-pill min-h-11 shrink-0 px-4 text-sm disabled:opacity-50">
                        {sendingDirect ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}{t("teacher.sendBtn")}
                      </button>
                    </form>
                    {directError && <p role="alert" className="alert-error mt-3 px-4 py-3 text-sm">{directError}</p>}
                  </>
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
