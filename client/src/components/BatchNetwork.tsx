import { useCallback, useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { useTranslation } from "react-i18next";
import {
  AlertTriangle, BookOpen, Check, Compass, Copy, Inbox, Layers, Link2, Loader2,
  ChevronDown, ExternalLink, Megaphone, MessageCircle, NotebookPen, Plus, Send, Sparkles, Trash2, Users, X,
} from "lucide-react";
import {
  api, ApiError,
  type Batch, type BatchMaterial, type BatchMaterialKind, type BatchMessage,
  type BatchMate, type BatchStudent, type CommonMisconception, type MyBatch,
} from "../lib/api";
import { createPoller } from "../lib/polling";
import { subscribeBatchEvents } from "../lib/api";
import { ProfileAvatar, ProfileModal } from "./Profile";

const card = "rounded-[22px] border border-[#e3dfd2] bg-white/80 p-5 shadow-[0_8px_28px_rgba(42,45,36,.045)] backdrop-blur-[14px] sm:p-6";
const input = "input-field min-h-11 w-full px-3.5 py-2.5 text-sm";
const muted = "text-sm leading-relaxed text-[#65685c]";

type Section = "overview" | "batches" | "students" | "mistakes" | "notes" | "messages";

function errText(err: unknown, fallback: string) {
  return err instanceof ApiError ? err.message : fallback;
}

// A 401/403 on a teacher action almost always means this tab's session was
// replaced by another account sign-in; say that instead of the raw
// "Insufficient permissions" from requireRole.
function teacherErrText(err: unknown, fallback: string, sessionChanged: string) {
  if (err instanceof ApiError && (err.status === 401 || err.status === 403)) return sessionChanged;
  return errText(err, fallback);
}


function setIfChanged<T>(setter: Dispatch<SetStateAction<T>>, next: T) {
  setter((prev) => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next));
}

/** Merge a server snapshot with still-pending optimistic messages. */
function mergeMessages(server: BatchMessage[], local: BatchMessage[]): BatchMessage[] {
  const serverIds = new Set(server.map((m) => m.id));
  const pending = local.filter((m) =>
    m.id.startsWith("temp-") && !serverIds.has(m.id) &&
    !server.some((x) => x.body === m.body && x.sender.role === m.sender.role &&
      (x.recipient?.id ?? null) === (m.recipient?.id ?? null) &&
      Math.abs(Date.parse(x.createdAt) - Date.parse(m.createdAt)) < 120_000));
  return [...server, ...pending].sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
}

/** CP24: append one pushed message, deduping optimistic temp copies. */
function appendMessage(prev: BatchMessage[], message: BatchMessage): BatchMessage[] {
  if (prev.some((m) => m.id === message.id)) return prev;
  const withoutTemp = prev.filter((m) => !(
    m.id.startsWith("temp-") && m.body === message.body &&
    (m.recipient?.id ?? null) === (message.recipient?.id ?? null)));
  return [...withoutTemp, message].sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
}

/** CP21: default to the batch with unread/latest messages, not the oldest.
 * Duplicate same-name batches otherwise silo messages invisibly. */
function normalizeBatchName(name: string): string {
  return name.normalize("NFKC").trim().replace(/\s+/g, " ").toLocaleLowerCase();
}

function duplicateGroups<T extends { id: string; name: string; code: string }>(
  list: T[],
  groupKey: (batch: T) => string = () => "",
): T[][] {
  const groups = new Map<string, T[]>();
  for (const batch of list) {
    const key = `${groupKey(batch)}:${normalizeBatchName(batch.name)}`;
    groups.set(key, [...(groups.get(key) ?? []), batch]);
  }
  return [...groups.values()].filter((group) => group.length > 1);
}

function pickActiveBatch<T extends { id: string; unreadCount?: number; lastMessageAt?: string | null }>(list: T[]): T | null {
  if (!list.length) return null;
  const ts = (v?: string | null) => { const n = Date.parse(v ?? ""); return Number.isNaN(n) ? 0 : n; };
  return [...list].sort((a, b) =>
    ((b.unreadCount ?? 0) > 0 ? 1 : 0) - ((a.unreadCount ?? 0) > 0 ? 1 : 0) ||
    ts(b.lastMessageAt) - ts(a.lastMessageAt))[0] ?? list[0];
}

/**
 * CP23: polling scheduler lives in lib/polling (unit-tested). Next tick is
 * scheduled at run start and a wedged run cannot block polling forever.
 */
function usePolling(fn: () => Promise<void>, intervalMs: number, active: boolean) {
  const ref = useRef(fn);
  ref.current = fn;
  useEffect(() => {
    if (!active) return;
    const poller = createPoller(() => ref.current(), { intervalMs });
    poller.start();
    const onVisible = () => { if (!document.hidden) poller.trigger(); };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    return () => {
      poller.stop();
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
    };
  }, [intervalMs, active]);
}

function Loading({ label }: { label: string }) {
  return <p className="mt-4 flex items-center gap-2 text-sm text-[#65685c]"><Loader2 className="h-4 w-4 animate-spin" />{label}</p>;
}

export function TeacherDashboard({ userName }: { userName: string }) {
  const [viewingProfileId, setViewingProfileId] = useState<string | null>(null);
  const { t } = useTranslation();
  const [section, setSection] = useState<Section>("overview");
  const [navOpen, setNavOpen] = useState(false);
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
  const [liveError, setLiveError] = useState(false);
  const [liveAt, setLiveAt] = useState<string | null>(null);
  const [mergePrimaryByGroup, setMergePrimaryByGroup] = useState<Record<string, string>>({});
  const [mergingGroup, setMergingGroup] = useState<string | null>(null);

  const selected = batches.find((b) => b.id === selectedId) ?? null;
  const announcements = useMemo(() => messages.filter((m) => m.recipient === null), [messages]);
  const unread = useMemo(
    () => messages.filter((m) => m.sender.role === "STUDENT" && m.recipient !== null && !m.readAt).length,
    [messages],
  );
  const activeTotal = useMemo(() => mistakes.reduce((sum, m) => sum + m.activeCount, 0), [mistakes]);
  const teacherDuplicateGroups = useMemo(() => duplicateGroups(batches), [batches]);
  const totalStudents = useMemo(() => batches.reduce((sum, b) => sum + b.studentCount, 0), [batches]);
  const chatStudent = students.find((s) => s.id === chatStudentId) ?? students[0] ?? null;
  const thread = useMemo(() => {
    if (!chatStudent) return [];
    return messages.filter(
      (m) => m.recipient !== null && (m.sender.id === chatStudent.id || m.recipient.id === chatStudent.id),
    );
  }, [messages, chatStudent]);

  const teacherThreadRef = useRef<HTMLUListElement | null>(null);
  const teacherThreadLenRef = useRef(0);
  useEffect(() => {
    if (thread.length > teacherThreadLenRef.current) {
      teacherThreadRef.current?.lastElementChild?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
    teacherThreadLenRef.current = thread.length;
  }, [thread.length]);

  const selectedIdRef = useRef<string | null>(null);
  selectedIdRef.current = selectedId;
  const loadDetail = useCallback(async (batchId: string) => {
    setDetailLoading(true);
    try {
      const [s, m, mat, msg] = await Promise.allSettled([
        api.teacherStudents(batchId), api.teacherMisconceptions(batchId),
        api.teacherMaterials(batchId), api.teacherMessages(batchId),
      ]);
      if (selectedIdRef.current !== batchId) return;
      if (s.status === "fulfilled") setStudents(s.value.students);
      if (m.status === "fulfilled") setMistakes(m.value.misconceptions);
      if (mat.status === "fulfilled") setMaterials(mat.value.materials);
      if (msg.status === "fulfilled") setMessages((prev) => mergeMessages(msg.value.messages, prev));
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
        const first = pickActiveBatch(list);
        if (first) { setSelectedId(first.id); void loadDetail(first.id); }
      })
      .catch(() => { if (alive) setError(t("teacher.loadError")); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [loadDetail, t]);


  const markedReadRef = useRef<Set<string>>(new Set());
  const teacherMsgGenRef = useRef(0);
  const teacherMsgAppliedRef = useRef(0);
  // CP23: messages poll on their own fast lane. Previously one
  // Promise.allSettled over batches/students/misconceptions/materials/
  // messages meant a single hung call (several had no timeout) blocked
  // message application and every later poll.
  const refreshTeacherMessages = useCallback(async () => {
    if (!selectedId) return;
    const batchId = selectedId;
    const gen = ++teacherMsgGenRef.current;
    try {
      const { messages: incoming } = await api.teacherMessages(batchId);
      if (selectedIdRef.current !== batchId || gen < teacherMsgAppliedRef.current) return;
      teacherMsgAppliedRef.current = gen;
      setLiveError(false);
      setLiveAt(new Date().toLocaleTimeString());
      setMessages((prev) => {
        const merged = mergeMessages(incoming, prev);
        return JSON.stringify(prev) === JSON.stringify(merged) ? prev : merged;
      });
    } catch {
      if (selectedIdRef.current === batchId) setLiveError(true);
    }
  }, [selectedId]);

  const refreshLive = useCallback(async () => {
    if (!selectedId) return;
    const batchId = selectedId;
    const apply = <T,>(promise: Promise<T>, fn: (value: T) => void) =>
      promise.then((value) => { if (selectedIdRef.current === batchId) fn(value); }).catch(() => undefined);
    await Promise.allSettled([
      api.teacherBatches().then(({ batches: list }) => setIfChanged(setBatches, list)).catch(() => undefined),
      apply(api.teacherStudents(batchId), ({ students: list }) => setIfChanged(setStudents, list)),
      apply(api.teacherMisconceptions(batchId), ({ misconceptions: list }) => setIfChanged(setMistakes, list)),
      apply(api.teacherMaterials(batchId), ({ materials: list }) => setIfChanged(setMaterials, list)),
    ]);
  }, [selectedId]);

  usePolling(refreshTeacherMessages, 1500, !!selectedId && !loading);
  // CP24: server push; polling above stays as fallback.
  useEffect(() => {
    if (!selectedId || loading) return;
    const batchId = selectedId;
    return subscribeBatchEvents(`/api/teacher/batches/${batchId}/events`, (message) => {
      if (selectedIdRef.current !== batchId) return;
      setLiveError(false);
      setLiveAt(new Date().toLocaleTimeString());
      setMessages((prev) => appendMessage(prev, message));
    }, () => { setLiveError(false); setLiveAt(new Date().toLocaleTimeString()); });
  }, [selectedId, loading]);
  usePolling(refreshLive, section === "messages" ? 10000 : 10000, !!selectedId && !loading);

  // Auto-mark student messages read while the conversation is open.
  useEffect(() => {
    if (section !== "messages" || !selectedId || !chatStudent) return;
    const unreadThread = thread.filter((m) => m.sender.role === "STUDENT" && !m.readAt && !markedReadRef.current.has(m.id));
    if (!unreadThread.length) return;
    unreadThread.forEach((m) => {
      markedReadRef.current.add(m.id);
      void api.markTeacherMessageRead(selectedId, m.id).catch(() => markedReadRef.current.delete(m.id));
    });
    const now = new Date().toISOString();
    setMessages((prev) => prev.map((m) => unreadThread.some((u) => u.id === m.id) ? { ...m, readAt: now } : m));
  }, [section, selectedId, chatStudent, thread]);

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
      if (err instanceof ApiError && err.status === 409 && err.code === "DUPLICATE_BATCH") {
        const existing = err.data.batch as Batch | undefined;
        if (existing?.id) {
          setBatches((cur) => cur.some((b) => b.id === existing.id) ? cur : [...cur, existing]);
          selectBatch(existing.id);
          setNewName("");
          setSection("batches");
          setNotice(t("teacher.duplicateBatch", { name: existing.name, code: existing.code }));
        } else {
          setError(err.message);
        }
      } else {
        setError(errText(err, t("teacher.createError")));
      }
    } finally { setCreating(false); }
  }

  async function mergeDuplicates(group: Batch[]) {
    const groupKey = normalizeBatchName(group[0].name);
    const primary = group.find((b) => b.id === mergePrimaryByGroup[groupKey]) ?? group[0];
    const duplicates = group.filter((b) => b.id !== primary.id);
    if (!duplicates.length || mergingGroup) return;
    const codes = duplicates.map((b) => b.code).join(", ");
    if (!window.confirm(t("teacher.mergeConfirm", { codes, name: primary.name, code: primary.code }))) return;
    setMergingGroup(groupKey); setError(null); setNotice(null);
    try {
      for (const duplicate of duplicates) {
        await api.mergeDuplicateBatch(primary.id, duplicate.id);
      }
      const { batches: list } = await api.teacherBatches();
      setBatches(list);
      selectBatch(primary.id);
      setNotice(t("teacher.mergeDone", { name: primary.name, code: primary.code }));
    } catch (err) {
      setError(teacherErrText(err, t("teacher.mergeError"), t("teacher.sessionChanged")));
      // A partial merge may have succeeded; refresh so UI matches server.
      try {
        const { batches: list } = await api.teacherBatches();
        setBatches(list);
        if (list.some((b) => b.id === primary.id)) selectBatch(primary.id);
      } catch { /* keep current list */ }
    } finally { setMergingGroup(null); }
  }

  async function addStudent(e: React.FormEvent) {
    e.preventDefault();
    if (!selected || !addEmail.trim() || adding) return;
    setAdding(true); setAddError(null); setNotice(null);
    try {
      const batchId = selected.id;
      const { student } = await api.addBatchStudent(batchId, addEmail.trim());
      if (selectedIdRef.current === batchId) setStudents((cur) => cur.some((x) => x.id === student.id) ? cur : [...cur, student]);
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
      const batchId = selected.id;
      const { material, geniffyStatus } = await api.addBatchMaterial(batchId, noteTitle.trim(), noteContent.trim(), noteKind);
      if (selectedIdRef.current === batchId) setMaterials((cur) => [material, ...cur.filter((m) => m.id !== material.id)]);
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
    const body = announcement.trim();
    const tempId = `temp-${Date.now()}`;
    setPostingAnnouncement(true); setAnnounceError(null); setNotice(null);
    setMessages((cur) => [...cur, {
      id: tempId, batchId: selected.id, body, createdAt: new Date().toISOString(), readAt: null,
      sender: { id: "me", name: userName, role: "TEACHER" }, recipient: null,
    }]);
    setAnnouncement("");
    try {
      const batchId = selected.id;
      const { message } = await api.postAnnouncement(batchId, body);
      if (selectedIdRef.current === batchId) setMessages((cur) => mergeMessages([...cur.filter((m) => m.id !== tempId && m.id !== message.id), message], []));
      setNotice(t("teacher.announcePosted"));
    } catch (err) {
      setMessages((cur) => cur.filter((m) => m.id !== tempId));
      setAnnouncement((cur) => cur || body);
      setAnnounceError(teacherErrText(err, t("teacher.announceError"), t("teacher.sessionChanged")));
    } finally { setPostingAnnouncement(false); }
  }

  async function sendDirect(e: React.FormEvent) {
    e.preventDefault();
    if (!selected || !chatStudent || !directBody.trim() || sendingDirect) return;
    const body = directBody.trim();
    const tempId = `temp-${Date.now()}`;
    setSendingDirect(true); setDirectError(null); setNotice(null);
    setMessages((cur) => [...cur, {
      id: tempId, batchId: selected.id, body, createdAt: new Date().toISOString(), readAt: null,
      sender: { id: "me", name: userName, role: "TEACHER" },
      recipient: { id: chatStudent.id, name: chatStudent.name, role: "STUDENT" },
    }]);
    setDirectBody("");
    try {
      const batchId = selected.id;
      const { message } = await api.sendStudentMessage(batchId, chatStudent.id, body);
      if (selectedIdRef.current === batchId) setMessages((cur) => mergeMessages([...cur.filter((m) => m.id !== tempId && m.id !== message.id), message], []));
      setNotice(t("teacher.messageSent"));
    } catch (err) {
      setMessages((cur) => cur.filter((m) => m.id !== tempId));
      setDirectBody((cur) => cur || body);
      setDirectError(teacherErrText(err, t("teacher.messageError"), t("teacher.sessionChanged")));
    } finally { setSendingDirect(false); }
  }

  async function copyCode(code: string) {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(code);
      window.setTimeout(() => setCopied(null), 2000);
    } catch { setCopied(null); }
  }

  useEffect(() => {
    if (!navOpen) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setNavOpen(false); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [navOpen]);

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
      : batches.length === 0 ? <p className="empty-state mt-3">{t("teacher.noBatches")}</p>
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
                <span className="block break-words text-sm font-semibold">{batch.name}</span>
                <span className={`mt-0.5 flex items-center gap-1.5 text-xs ${batch.id === selectedId ? "text-white/80" : "text-[#65685c]"}`}>
                  <Users className="h-3.5 w-3.5 shrink-0" /><span>{t("teacher.studentCount", { count: batch.studentCount })} · <span className="whitespace-nowrap font-bold">{batch.code}</span></span>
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
    : mistakes.length === 0 ? <p className="empty-state mt-3">{t("teacher.noMistakes")}</p>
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
    <div className="relative mx-auto flex w-full max-w-[1440px] items-start gap-5 px-4 pb-16 pt-6 sm:px-6 md:px-6 lg:px-8">
      {viewingProfileId && (
        <ProfileModal userId={viewingProfileId} isSelf={false} onClose={() => setViewingProfileId(null)} />
      )}
      <button
        type="button"
        aria-label={t("common.closeMenu")}
        aria-hidden={!navOpen}
        tabIndex={navOpen ? 0 : -1}
        onClick={() => setNavOpen(false)}
        className={`nav-backdrop fixed inset-0 z-[70] bg-[#2a2d24]/45 md:hidden ${navOpen ? "nav-backdrop-open" : ""}`}
      />
      <aside
        id="teacher-navigation"
        aria-label={t("teacher.workspace")}
        data-open={navOpen}
        className={`nav-drawer fixed inset-y-0 left-0 z-[80] flex w-[280px] max-w-[86vw] shrink-0 flex-col gap-4 overflow-y-auto border-r border-[#e3dfd2] bg-[#FFFDF6] p-5 shadow-2xl transition-[translate,visibility] duration-500 ease-[cubic-bezier(.22,1,.36,1)] md:sticky md:top-[96px] md:z-20 md:h-[calc(100dvh-120px)] md:w-[232px] md:translate-x-0 md:overflow-y-auto md:border-transparent md:bg-transparent md:p-1 md:shadow-none ${navOpen ? "visible translate-x-0" : "invisible -translate-x-full md:visible md:translate-x-0"}`}
      >
        <div className="flex items-center justify-between gap-2 md:hidden">
          <p className="text-[11px] font-bold uppercase tracking-[.16em] text-[#7A6A45]">{t("teacher.workspace")}</p>
          <button type="button" onClick={() => setNavOpen(false)} aria-label={t("common.closeMenu")} className="btn-secondary grid h-11 w-11 shrink-0 place-items-center rounded-xl">
            <X className="h-5 w-5" strokeWidth={1.8} />
          </button>
        </div>
        <div className="sidebar-card rounded-[20px] border border-white/65 bg-[#FFFDF6]/[.68] p-2 shadow-[0_8px_28px_rgba(42,45,36,.045)] backdrop-blur-[14px]">
          <p className="hidden px-3 pb-1 pt-2 text-[11px] font-bold uppercase tracking-[.16em] text-[#7A6A45] md:block">{t("teacher.workspace")}</p>
          <nav className="space-y-1.5" aria-label={t("teacher.workspace")}>
          {nav.map(({ id, label, icon: Icon, badge }) => (
            <button
              key={id} type="button" onClick={() => { setSection(id); setNavOpen(false); }} aria-current={section === id}
              className={`sidebar-link flex min-h-12 w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3c4f3a] ${section === id ? "bg-[#3c4f3a] text-white shadow-[0_10px_22px_rgba(60,79,58,.2)]" : "text-[#565a4c] hover:bg-[#F1F0EA] hover:text-[#2a2d24]"}`}
            >
              <Icon className="h-5 w-5 shrink-0" strokeWidth={1.8} />
              <span className="min-w-0 flex-1 break-words leading-snug">{label}</span>
              {badge ? <span className="rounded-full bg-[#A3392F] px-2 py-0.5 text-[11px] font-bold text-white">{badge}</span> : null}
              {section === id && !badge ? <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#FFF4D8]" aria-hidden="true" /> : null}
            </button>
          ))}
          </nav>
        </div>
        <div className="rounded-[20px] border border-white/65 bg-[#FFFDF6]/[.68] p-4 shadow-[0_8px_28px_rgba(42,45,36,.045)] backdrop-blur-[14px]">
          <label htmlFor="global-batch" className="block text-[11px] font-bold uppercase tracking-[.16em] text-[#7A6A45]">{t("teacher.myBatches")}</label>
          <select
            id="global-batch" value={selectedId ?? ""} disabled={loading || batches.length === 0}
            onChange={(e) => selectBatch(e.target.value)}
            className="input-field mt-2 min-h-11 w-full px-3 py-2.5 text-[13px] font-semibold"
            title={selected ? `${selected.code} · ${selected.name}` : undefined}
          >
            {batches.map((b) => <option key={b.id} value={b.id}>{b.code} · {b.name}{(b.unreadCount ?? 0) > 0 ? ` (${b.unreadCount} new)` : ""}</option>)}
          </select>
          {selected && <p className="mt-2 break-words text-xs text-[#65685c]">{t("teacher.studentCount", { count: selected.studentCount })} · <span className="whitespace-nowrap font-bold text-[#3c4f3a]">{selected.code}</span></p>}
        </div>
        <div className="shrink-0 rounded-2xl border border-[#e3dfd2] bg-white p-4 shadow-[0_8px_20px_rgba(42,45,36,.04)]">
          <div className="flex items-center gap-2 text-[#3c4f3a]">
            <span className="grid h-7 w-7 place-items-center rounded-xl bg-[#eef0e4]"><Sparkles className="h-3.5 w-3.5" strokeWidth={1.8} /></span>
            <p className="text-xs font-semibold leading-snug">{t("home.adaptiveLoop")}</p>
          </div>
          <p className="mt-2 text-[11px] leading-relaxed text-[#65685c]">{t("home.adaptiveLoopCopy")}</p>
          <div className="mt-3 inline-flex items-center gap-1 rounded-full bg-[#eef0e4] px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-[#3c4f3a]">
            <Sparkles className="h-3 w-3" strokeWidth={1.9} /> {t("home.memoryOn")}
          </div>
        </div>
      </aside>

      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => setNavOpen((open) => !open)}
            aria-label={navOpen ? t("common.closeMenu") : t("common.openMenu")}
            aria-expanded={navOpen}
            aria-controls="teacher-navigation"
            className="btn-secondary grid h-11 w-11 shrink-0 place-items-center rounded-xl md:hidden"
          >
            <span className="hamburger" data-open={navOpen} aria-hidden="true"><span /><span /><span /></span>
          </button>
          <p className="text-xs font-bold uppercase tracking-[.18em] text-[#3c4f3a]">{t("teacher.workspace")}</p>
        </div>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight sm:text-3xl">{t("teacher.greeting", { name: userName.split(" ")[0] })}</h1>
        <p className={`mt-2 max-w-2xl ${muted}`}>{section === "overview" ? t("teacher.overviewCopy") : t("teacher.subtitle")}</p>


        {notice && <p role="status" className="mt-5 rounded-2xl border border-[#D8DFC9] bg-[#F2F5EA] px-4 py-3 text-sm text-[#3c4f3a]">{notice}</p>}
        {error && <p role="alert" className="alert-error mt-5 px-4 py-3 text-sm">{error}</p>}
        {teacherDuplicateGroups.map((group) => (
          <p key={normalizeBatchName(group[0].name)} role="alert" className="mt-5 rounded-2xl border border-[#E5C878] bg-[#FFF8E1] px-4 py-3 text-sm font-medium text-[#6B5510]">
            {t("teacher.duplicateWarning", { name: group[0].name, codes: group.map((b) => b.code).join(", ") })}
          </p>
        ))}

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
                ) : <p className="empty-state mt-3">{t("teacher.noTopMistake")}</p>}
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
              {teacherDuplicateGroups.map((group) => {
                const groupKey = normalizeBatchName(group[0].name);
                const primary = group.find((b) => b.id === mergePrimaryByGroup[groupKey]) ?? group[0];
                return (
                  <section key={groupKey} className="rounded-[22px] border border-[#E5C878] bg-[#FFF8E1] p-5 shadow-[0_8px_28px_rgba(42,45,36,.045)] sm:p-6" aria-labelledby={`merge-${groupKey}`}>
                    <h2 id={`merge-${groupKey}`} className="flex items-center gap-2 font-semibold text-[#6B5510]"><AlertTriangle className="h-5 w-5" />{t("teacher.duplicateTitle")}</h2>
                    <p className="mt-1 text-sm leading-relaxed text-[#6B5510]">{t("teacher.duplicateCopy")}</p>
                    <fieldset className="mt-4 space-y-2">
                      <legend className="text-[13px] font-bold text-[#6B5510]">{t("teacher.primaryBatch")}</legend>
                      {group.map((batch) => (
                        <label key={batch.id} className="flex min-h-11 cursor-pointer flex-wrap items-center gap-x-3 gap-y-1 rounded-2xl border border-[#E5C878] bg-white/80 px-4 py-3 text-sm">
                          <input
                            type="radio" name={`merge-primary-${groupKey}`} value={batch.id}
                            checked={primary.id === batch.id}
                            onChange={() => setMergePrimaryByGroup((cur) => ({ ...cur, [groupKey]: batch.id }))}
                            className="h-4 w-4 accent-[#3c4f3a]"
                          />
                          <span className="font-bold">{batch.name}</span>
                          <code className="whitespace-nowrap rounded bg-[#eef0e4] px-1.5 py-0.5 text-xs font-bold text-[#3c4f3a]">{batch.code}</code>
                          <span className="text-xs text-[#65685c]">{t("teacher.studentCount", { count: batch.studentCount })}{(batch.unreadCount ?? 0) > 0 ? ` · ${batch.unreadCount} new` : ""}</span>
                        </label>
                      ))}
                    </fieldset>
                    <button
                      type="button" disabled={mergingGroup !== null}
                      onClick={() => void mergeDuplicates(group)}
                      className="btn-primary btn-pill mt-4 min-h-11 px-4 text-sm disabled:opacity-50"
                    >
                      {mergingGroup === groupKey ? <Loader2 className="h-4 w-4 animate-spin" /> : <Layers className="h-4 w-4" />}
                      {mergingGroup === groupKey ? t("teacher.merging") : t("teacher.mergeBtn", { code: primary.code })}
                    </button>
                  </section>
                );
              })}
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
              : students.length === 0 ? <p className="empty-state mt-3">{t("teacher.noStudents")}</p>
              : (
                <ul className="mt-4 divide-y divide-[#EFEEE8]">
                  {students.map((student) => (
                    <li key={student.id} className="flex min-h-11 items-center justify-between gap-3 py-2.5">
                      <button
                        type="button" onClick={() => setViewingProfileId(student.id)}
                        aria-label={t("profile.viewProfile", { name: student.displayName || student.name })}
                        className="flex min-w-0 items-center gap-2.5 rounded-xl text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3c4f3a]"
                      >
                        <ProfileAvatar name={student.name} displayName={student.displayName} avatarColor={student.avatarColor} size="sm" />
                        <span className="min-w-0">
                          <span className="block truncate text-sm font-semibold">{student.displayName || student.name}</span>
                          <span className="block truncate text-xs text-[#65685c]">{student.email} · {t("teacher.joinedOn", { date: new Date(student.joinedAt).toLocaleDateString() })}</span>
                        </span>
                      </button>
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
              : materials.length === 0 ? <p className="empty-state mt-3">{t("teacher.noNotes")}</p>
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
              {liveError ? <p role="alert" className="alert-error px-4 py-3 text-sm">{t("teacher.liveError")}</p> : liveAt && <p role="status" className="px-1 text-xs font-medium text-[#65685c]"><span className="mr-1.5 inline-block h-2 w-2 rounded-full bg-[#5a7d4f] align-middle" />{t("teacher.liveUpdated", { time: liveAt })}</p>}
              <p className="text-sm font-semibold text-[#3c4f3a]">{selected.name} · {selected.code}</p>
              <section className={card} aria-labelledby="teacher-announce-title">
                <h2 id="teacher-announce-title" className="flex items-center gap-2 font-semibold"><Megaphone className="h-4 w-4 text-[#3c4f3a]" />{t("teacher.announcements")}</h2>
                {detailLoading ? <Loading label={t("teacher.loading")} />
                : announcements.length === 0 ? <p className="empty-state mt-3">{t("teacher.noAnnouncements")}</p>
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
                {students.length === 0 ? <p className="empty-state mt-3">{t("teacher.noStudents")}</p> : (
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
                    : thread.length === 0 ? <p className="empty-state mt-4">{t("teacher.noMessages")}</p>
                    : (
                      <ul ref={teacherThreadRef} className="mt-4 space-y-2.5" aria-live="polite">
                        {thread.map((m) => {
                          const mine = m.sender.role === "TEACHER";
                          return (
                            <li key={m.id} className={`flex ${mine ? "justify-end" : "justify-start"}`}>
                              <div className={`max-w-[85%] rounded-2xl px-4 py-3 sm:max-w-[70%] ${mine ? "bg-[#3c4f3a] text-white" : "border border-[#e3dfd2] bg-[#FFFDF6] text-[#2a2d24]"}`}>
                                <p className="whitespace-pre-wrap break-words [overflow-wrap:anywhere] text-sm leading-relaxed">{m.body}</p>
                                <p className={`mt-1.5 text-[11px] ${mine ? "text-white/85" : "text-[#65685c]"}`}>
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

export function StudentBatchSection() {
  const [viewingProfileId, setViewingProfileId] = useState<string | null>(null);
  const { t, i18n } = useTranslation();
  const [batches, setBatches] = useState<MyBatch[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [mates, setMates] = useState<BatchMate[]>([]);
  const [materials, setMaterials] = useState<BatchMaterial[]>([]);
  const [messages, setMessages] = useState<BatchMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [detailLoading, setDetailLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [joining, setJoining] = useState(false);
  const [reply, setReply] = useState("");
  const [sending, setSending] = useState(false);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [liveError, setLiveError] = useState(false);
  const [liveAt, setLiveAt] = useState<string | null>(null);
  const [mergePrimaryByGroup, setMergePrimaryByGroup] = useState<Record<string, string>>({});
  const [mergingGroup, setMergingGroup] = useState<string | null>(null);

  const selected = batches.find((b) => b.id === selectedId) ?? batches[0] ?? null;
  const studentDuplicateGroups = useMemo(
    () => duplicateGroups(batches, (batch) => batch.teacher.id),
    [batches],
  );
  const announcements = useMemo(() => messages.filter((m) => m.recipient === null), [messages]);
  const thread = useMemo(() => messages.filter((m) => m.recipient !== null), [messages]);
  const fmtDate = (iso: string) => new Date(iso).toLocaleDateString(i18n.language === "bn" ? "bn-IN" : "en-IN", { day: "numeric", month: "short", year: "numeric" });
  const fmtTime = (iso: string) => new Date(iso).toLocaleString(i18n.language === "bn" ? "bn-IN" : "en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

  const studentThreadRef = useRef<HTMLUListElement | null>(null);
  const studentThreadLenRef = useRef(0);
  useEffect(() => {
    if (thread.length > studentThreadLenRef.current) {
      studentThreadRef.current?.lastElementChild?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
    studentThreadLenRef.current = thread.length;
  }, [thread.length]);

  const loadBatches = useCallback(async (keepId?: string) => {
    let { batches: list } = await api.myBatches();
    if (list.length === 0) { // one retry: fresh join/account switch can race
      await new Promise((r) => setTimeout(r, 800));
      list = (await api.myBatches()).batches;
    }
    setBatches((prev) => (list.length === 0 && prev.length > 0 ? prev : list));
    setSelectedId((prev) => keepId ?? (prev && list.some((b) => b.id === prev) ? prev : pickActiveBatch(list)?.id ?? null));
    return list;
  }, []);

  useEffect(() => {
    let alive = true;
    loadBatches()
      .catch(() => { if (alive) setError(t("batches.loadError")); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [loadBatches, t]);

  const studentMarkedRef = useRef<Set<string>>(new Set());
  const studentSelectedRef = useRef<string | null>(null);
  studentSelectedRef.current = selected?.id ?? null;
  const applyStudentMessages = useCallback((batchId: string, incoming: BatchMessage[]) => {
    const unreadMsgs = incoming.filter((x) => x.recipient !== null && x.sender.role === "TEACHER" && !x.readAt);
    unreadMsgs.forEach((x) => {
      if (studentMarkedRef.current.has(x.id)) return;
      studentMarkedRef.current.add(x.id);
      void api.markBatchMessageRead(batchId, x.id).catch(() => studentMarkedRef.current.delete(x.id));
    });
    const now = new Date().toISOString();
    const normalized = unreadMsgs.length
      ? incoming.map((x) => unreadMsgs.some((u) => u.id === x.id) ? { ...x, readAt: now } : x)
      : incoming;
    setMessages((prev) => {
      const merged = mergeMessages(normalized, prev);
      return JSON.stringify(prev) === JSON.stringify(merged) ? prev : merged;
    });
  }, []);

  useEffect(() => {
    if (!selected) { setMates([]); setMaterials([]); setMessages([]); return; }
    let alive = true;
    setDetailLoading(true);
    Promise.allSettled([api.batchMates(selected.id), api.batchMaterials(selected.id), api.batchMessages(selected.id)])
      .then(([m, n, msg]) => {
        if (!alive) return;
        if (m.status === "fulfilled") setMates(m.value.mates);
        if (n.status === "fulfilled") setMaterials(n.value.materials);
        if (msg.status === "fulfilled") applyStudentMessages(selected.id, msg.value.messages);
        if (m.status === "rejected" && n.status === "rejected" && msg.status === "rejected") setError(t("batches.detailError"));
      })
      .finally(() => { if (alive) setDetailLoading(false); });
    return () => { alive = false; };
  }, [selected?.id, t, applyStudentMessages]); // eslint-disable-line react-hooks/exhaustive-deps


  // CP23: fast independent message lane (see teacher note above).
  const studentMsgGenRef = useRef(0);
  const studentMsgAppliedRef = useRef(0);
  const refreshStudentMessages = useCallback(async () => {
    if (!selected) return;
    const batchId = selected.id;
    const gen = ++studentMsgGenRef.current;
    try {
      const { messages: incoming } = await api.batchMessages(batchId);
      if (studentSelectedRef.current !== batchId || gen < studentMsgAppliedRef.current) return;
      studentMsgAppliedRef.current = gen;
      setLiveError(false);
      setLiveAt(new Date().toLocaleTimeString());
      applyStudentMessages(batchId, incoming);
    } catch {
      if (studentSelectedRef.current === batchId) setLiveError(true);
    }
  }, [selected, applyStudentMessages]);

  const refreshStudentLive = useCallback(async () => {
    if (!selected) return;
    const batchId = selected.id;
    const apply = <T,>(promise: Promise<T>, fn: (value: T) => void) =>
      promise.then((value) => { if (studentSelectedRef.current === batchId) fn(value); }).catch(() => undefined);
    await Promise.allSettled([
      api.myBatches().then(({ batches: list }) => { if (list.length > 0) setIfChanged(setBatches, list); }).catch(() => undefined),
      apply(api.batchMates(batchId), ({ mates: list }) => setIfChanged(setMates, list)),
      apply(api.batchMaterials(batchId), ({ materials: list }) => setIfChanged(setMaterials, list)),
    ]);
  }, [selected]);

  usePolling(refreshStudentMessages, 1500, !!selected && !loading);
  // CP24: server push; polling above stays as fallback.
  useEffect(() => {
    if (!selected || loading) return;
    const batchId = selected.id;
    return subscribeBatchEvents(`/api/auth/my-batches/${batchId}/events`, (message) => {
      if (studentSelectedRef.current !== batchId) return;
      setLiveError(false);
      setLiveAt(new Date().toLocaleTimeString());
      if (message.sender.role === "TEACHER" && message.recipient !== null && !message.readAt
          && !studentMarkedRef.current.has(message.id)) {
        studentMarkedRef.current.add(message.id);
        void api.markBatchMessageRead(batchId, message.id).catch(() => studentMarkedRef.current.delete(message.id));
        message = { ...message, readAt: new Date().toISOString() };
      }
      setMessages((prev) => appendMessage(prev, message));
    }, () => { setLiveError(false); setLiveAt(new Date().toLocaleTimeString()); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected?.id, loading]);
  usePolling(refreshStudentLive, 10000, !!selected && !loading);

  async function join(e: React.FormEvent) {
    e.preventDefault();
    if (!code.trim() || joining) return;
    setJoining(true); setError(null); setNotice(null);
    try {
      const { batch, alreadyJoined } = await api.joinBatch(code.trim().toUpperCase());
      await loadBatches(batch.id);
      setCode("");
      setNotice(alreadyJoined ? t("batches.alreadyJoined", { name: batch.name }) : t("batches.joined", { name: batch.name }));
    } catch (err) { setError(errText(err, t("batches.joinError"))); }
    finally { setJoining(false); }
  }

  async function sendReply(e: React.FormEvent) {
    e.preventDefault();
    if (!selected || !reply.trim() || sending) return;
    const body = reply.trim();
    const tempId = `temp-${Date.now()}`;
    const me = mates.find((m) => m.isYou);
    setSending(true); setError(null);
    setMessages((prev) => [...prev, {
      id: tempId, batchId: selected.id, body, createdAt: new Date().toISOString(), readAt: null,
      sender: { id: me?.id ?? "me", name: me?.name ?? t("batches.you"), role: "STUDENT" },
      recipient: { id: selected.teacher.id, name: selected.teacher.name, role: "TEACHER" },
    }]);
    setReply("");
    try {
      const { message } = await api.sendBatchMessage(selected.id, body);
      setMessages((prev) => mergeMessages([...prev.filter((m) => m.id !== tempId && m.id !== message.id), message], []));
    } catch (err) {
      setMessages((prev) => prev.filter((m) => m.id !== tempId));
      setReply(body);
      setError(errText(err, t("batches.messageError")));
    } finally { setSending(false); }
  }

  return (
    <div className="space-y-5">
      {viewingProfileId && (
        <ProfileModal userId={viewingProfileId} isSelf={false} onClose={() => setViewingProfileId(null)} />
      )}
      <section className={card}>
        <h2 className="text-lg font-semibold">{t("batches.sectionTitle")}</h2>
        <p className={`mt-1 ${muted}`}>{t("batches.sectionCopy")}</p>
        {notice && <p role="status" className="mt-4 rounded-2xl border border-[#D8DFC9] bg-[#F2F5EA] px-4 py-3 text-sm text-[#3c4f3a]">{notice}</p>}
        {error && <p role="alert" className="alert-error mt-4 px-4 py-3 text-sm">{error}</p>}
        {studentDuplicateGroups.map((group) => (
          <p key={`${group[0].teacher.id}:${normalizeBatchName(group[0].name)}`} role="alert" className="mt-4 rounded-2xl border border-[#E5C878] bg-[#FFF8E1] px-4 py-3 text-sm font-medium text-[#6B5510]">
            {t("batches.duplicateWarning", { name: group[0].name, codes: group.map((b) => b.code).join(", ") })}
          </p>
        ))}
        {loading ? <Loading label={t("batches.loading")} /> : batches.length === 0 ? (
          <p className="empty-state mt-4">{t("batches.none")}</p>
        ) : (
          <div className="mt-4 flex flex-wrap items-center gap-2" role="tablist" aria-label={t("batches.selectBatch")}>
            {batches.map((batch) => (
              <button key={batch.id} type="button" role="tab" aria-selected={selected?.id === batch.id}
                onClick={() => setSelectedId(batch.id)}
                title={`${batch.code} · ${batch.name}`}
                className={`min-h-11 max-w-full whitespace-normal break-words rounded-2xl px-4 py-2 text-left text-sm font-semibold transition ${selected?.id === batch.id ? "bg-[#3c4f3a] text-white" : "border border-[#e3dfd2] bg-[#FFFDF6] text-[#4c5044] hover:bg-[#F1F0EA]"}`}>
                <span className="whitespace-nowrap font-bold">{batch.code}</span> · {batch.name}{(batch.unreadCount ?? 0) > 0 ? ` (${batch.unreadCount} new)` : ""}
              </button>
            ))}
          </div>
        )}
        {selected && (
          <p className={`mt-3 flex flex-wrap items-center gap-2 ${muted}`}>
            <button
              type="button" onClick={() => setViewingProfileId(selected.teacher.id)}
              aria-label={t("profile.viewProfile", { name: selected.teacher.displayName || selected.teacher.name })}
              className="inline-flex min-h-11 items-center gap-2 rounded-full border border-[#e3dfd2] bg-[#FFFDF6] py-1 pl-1 pr-3 font-semibold text-[#2a2d24] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3c4f3a]"
            >
              <ProfileAvatar name={selected.teacher.name} displayName={selected.teacher.displayName} avatarColor={selected.teacher.avatarColor} size="sm" />
              {t("batches.teacher", { name: selected.teacher.displayName || selected.teacher.name })}
            </button>
            <code className="rounded bg-[#eef0e4] px-1.5 py-0.5 text-xs font-bold text-[#3c4f3a]">{selected.code}</code>
          </p>
        )}
        <form onSubmit={join} className="mt-5 flex flex-col gap-2.5 sm:flex-row">
          <label htmlFor="join-batch-code" className="sr-only">{t("batches.joinAnother")}</label>
          <input id="join-batch-code" data-allow-paste value={code} onChange={(e) => setCode(e.target.value)} placeholder={t("batches.codePlaceholder")} className={`${input} flex-1 uppercase`} maxLength={64} />
          <button type="submit" disabled={joining || !code.trim()} className="btn-primary btn-pill min-h-11 shrink-0 px-4 text-sm disabled:opacity-50">
            {joining ? <Loader2 className="h-4 w-4 animate-spin" /> : <Users className="h-4 w-4" />}{batches.length ? t("batches.joinAnother") : t("batches.joinBtn")}
          </button>
        </form>
      </section>

      {selected && (detailLoading ? <section className={card}><Loading label={t("batches.detailLoading")} /></section> : (
        <div className="grid gap-5 lg:grid-cols-2">
          <section className={card} aria-labelledby="mates-title">
            <h3 id="mates-title" className="flex items-center gap-2 font-semibold"><Users className="h-5 w-5 text-[#3c4f3a]" />{t("batches.mates")}<span className="text-sm font-normal text-[#65685c]">{t("batches.matesCount", { count: mates.length })}</span></h3>
            {mates.length === 0 ? <p className="empty-state mt-3">{t("batches.matesNone")}</p> : (
              <ul className="mt-4 space-y-2">
                {mates.map((mate) => (
                  <li key={mate.id} className="flex min-h-11 items-center justify-between gap-3 rounded-2xl border border-[#e3dfd2] bg-[#FFFDF6] px-4 py-2.5">
                    <button
                      type="button" onClick={() => setViewingProfileId(mate.id)}
                      aria-label={t("profile.viewProfile", { name: mate.displayName || mate.name })}
                      className="flex min-w-0 items-center gap-2.5 rounded-xl text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3c4f3a]"
                    >
                      <ProfileAvatar name={mate.name} displayName={mate.displayName} avatarColor={mate.avatarColor} />
                      <span className="min-w-0"><span className="block truncate text-sm font-semibold">{mate.displayName || mate.name}</span>
                      <span className="block text-xs text-[#65685c]">{t("batches.joinedOn", { date: fmtDate(mate.joinedAt) })}</span></span>
                    </button>
                    {mate.isYou && <span className="shrink-0 rounded-full bg-[#3c4f3a] px-2.5 py-1 text-[11px] font-bold text-white">{t("batches.you")}</span>}
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className={card} aria-labelledby="announce-title">
            <h3 id="announce-title" className="flex items-center gap-2 font-semibold"><Megaphone className="h-5 w-5 text-[#3c4f3a]" />{t("batches.announcements")}</h3>
            {announcements.length === 0 ? <p className="empty-state mt-3">{t("batches.announcementsNone")}</p> : (
              <ul className="mt-4 space-y-3">
                {[...announcements].reverse().map((m) => (
                  <li key={m.id} className="rounded-2xl border border-[#D8DFC9] bg-[#F2F5EA] px-4 py-3">
                    <p className="whitespace-pre-wrap break-words [overflow-wrap:anywhere] text-sm leading-relaxed">{m.body}</p>
                    <p className="mt-1.5 text-xs text-[#65685c]">{m.sender.name} · {fmtTime(m.createdAt)}</p>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className={`${card} lg:col-span-2`} aria-labelledby="notes-title">
            <h3 id="notes-title" className="flex items-center gap-2 font-semibold"><NotebookPen className="h-5 w-5 text-[#3c4f3a]" />{t("batches.notes")}</h3>
            {materials.length === 0 ? <p className="empty-state mt-3">{t("batches.notesNone")}</p> : (
              <ul className="mt-4 space-y-3">
                {materials.map((mat) => {
                  const isLink = mat.kind === "LINK" && mat.content && /^https?:\/\//i.test(mat.content.trim());
                  const long = (mat.content?.length ?? 0) > 280;
                  const open = expanded === mat.id;
                  return (
                    <li key={mat.id} className="rounded-2xl border border-[#e3dfd2] bg-[#FFFDF6] px-4 py-3.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="min-w-0 truncate text-sm font-semibold">{mat.filename}</span>
                        <span className="flex shrink-0 items-center gap-2">
                          <span className="rounded-full bg-[#eef0e4] px-2.5 py-1 text-[11px] font-bold text-[#3c4f3a]">{t(`batches.kind${mat.kind}`)}</span>
                          <span className="text-xs text-[#65685c]">{fmtDate(mat.uploadedAt)}</span>
                        </span>
                      </div>
                      {isLink ? (
                        <a href={mat.content!.trim()} target="_blank" rel="noreferrer" className="mt-2 inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-[#3c4f3a] underline underline-offset-2">
                          {t("batches.openLink")}<ExternalLink className="h-4 w-4" />
                        </a>
                      ) : mat.content ? (
                        <>
                          <p className={`mt-2 whitespace-pre-wrap break-words [overflow-wrap:anywhere] text-sm leading-relaxed text-[#4c5044] ${long && !open ? "line-clamp-4" : ""}`}>{mat.content}</p>
                          {long && (
                            <button type="button" onClick={() => setExpanded(open ? null : mat.id)} aria-expanded={open}
                              className="mt-1 inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-[#3c4f3a]">
                              {open ? t("batches.showLess") : t("batches.showMore")}
                              <ChevronDown className={`h-4 w-4 transition-transform ${open ? "rotate-180" : ""}`} />
                            </button>
                          )}
                        </>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          <section className={`${card} lg:col-span-2`} aria-labelledby="messages-title">
            <h3 id="messages-title" className="flex items-center gap-2 font-semibold"><MessageCircle className="h-5 w-5 text-[#3c4f3a]" />{t("batches.messages")}</h3>
            {liveError ? <p role="alert" className="alert-error mt-3 px-4 py-3 text-sm">{t("batches.liveError")}</p> : liveAt && <p role="status" className="mt-3 px-1 text-xs font-medium text-[#65685c]"><span className="mr-1.5 inline-block h-2 w-2 rounded-full bg-[#5a7d4f] align-middle" />{t("batches.liveUpdated", { time: liveAt })}</p>}
            {thread.length === 0 ? <p className="empty-state mt-3">{t("batches.messagesNone")}</p> : (
              <ul ref={studentThreadRef} className="mt-4 space-y-2.5" aria-live="polite">
                {thread.map((m) => {
                  const mine = m.sender.role === "STUDENT";
                  return (
                    <li key={m.id} className={`flex ${mine ? "justify-end" : "justify-start"}`}>
                      <div className={`max-w-[85%] rounded-2xl px-4 py-3 sm:max-w-[70%] ${mine ? "bg-[#3c4f3a] text-white" : "border border-[#e3dfd2] bg-[#FFFDF6]"}`}>
                        {!mine && <p className="mb-1 text-[11px] font-bold uppercase tracking-wider text-[#3c4f3a]">{m.sender.name} · {t("batches.teacherLabel")}</p>}
                        <p className="whitespace-pre-wrap break-words [overflow-wrap:anywhere] text-sm leading-relaxed">{m.body}</p>
                        <p className={`mt-1 text-[11px] ${mine ? "text-white/85" : "text-[#65685c]"}`}>{fmtTime(m.createdAt)}</p>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
            <form onSubmit={sendReply} className="mt-5 flex flex-col gap-2.5 sm:flex-row">
              <label htmlFor="batch-reply" className="sr-only">{t("batches.messagePlaceholder")}</label>
              <input id="batch-reply" value={reply} onChange={(e) => setReply(e.target.value)} placeholder={t("batches.messagePlaceholder")} className={`${input} flex-1`} maxLength={4000} />
              <button type="submit" disabled={sending || !reply.trim()} className="btn-primary btn-pill min-h-11 shrink-0 px-4 text-sm disabled:opacity-50">
                {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}{sending ? t("batches.sending") : t("batches.send")}
              </button>
            </form>
          </section>
        </div>
      ))}
    </div>
  );
}
