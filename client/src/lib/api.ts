const API_BASE = (import.meta.env.VITE_API_BASE_URL ?? import.meta.env.VITE_API_URL ?? "http://localhost:3001").replace(/\/$/, "");
const TOKEN_KEY = "mindtrack_token";

// Tab-scoped session token: localStorage is shared by every tab/window of
// the same browser profile, so signing in as a student in a second window
// used to silently replace the teacher tab's token (teacher UI stayed
// mounted, polling failed silently, sends hit requireRole -> 403
// "Insufficient permissions"). sessionStorage is per-tab, so teacher and
// student can sit side by side. localStorage remains the persistent copy a
// fresh tab inherits on first load.
export function getStoredToken(): string | null {
  try {
    const tabToken = sessionStorage.getItem(TOKEN_KEY);
    // Empty string is an explicit logged-out marker for this tab: without
    // it, signing in in another tab would silently re-authenticate a tab
    // the user deliberately signed out of.
    if (tabToken !== null) return tabToken || null;
    const persisted = localStorage.getItem(TOKEN_KEY);
    if (persisted) sessionStorage.setItem(TOKEN_KEY, persisted);
    return persisted;
  } catch {
    return localStorage.getItem(TOKEN_KEY);
  }
}

export function setStoredToken(token: string | null): void {
  try {
    if (token) {
      sessionStorage.setItem(TOKEN_KEY, token);
      localStorage.setItem(TOKEN_KEY, token);
    } else {
      const tabToken = sessionStorage.getItem(TOKEN_KEY);
      sessionStorage.setItem(TOKEN_KEY, "");
      // Only clear the persistent copy if it is this tab's account; another
      // tab may have signed in as someone else since.
      if (tabToken && localStorage.getItem(TOKEN_KEY) === tabToken) {
        localStorage.removeItem(TOKEN_KEY);
      }
    }
  } catch {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  }
}

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  role: "STUDENT" | "TEACHER";
  preferredLang: "en" | "bn";
}

export interface NextQuestionResponse {
  questionId: string;
  questionText: string;
  topic: string;
  hints: string[];
  isTargeted: boolean;
  targetMisconceptionId: string | null;
  targetMisconceptionKey: string | null;
  briefingUsed: string;
  originalBriefingUsed: string;
  briefingTranslationFailed: boolean;
}

export type AttemptConfidence = "SURE" | "UNSURE" | "GUESSING";
export type ConfidenceQuadrant =
  | "confidentMisconception" | "unsureWrong" | "guessingWrong"
  | "confidentCorrect" | "unsureCorrect" | "luckyGuess";

export interface MistakeReplayResponse {
  replay: {
    attemptId: string;
    topic: string;
    subjectId: string | null;
    topicId: string | null;
    questionText: string;
    studentAnswer: string;
    studentReasoning: string;
    confidence: AttemptConfidence | null;
    misconceptionId: string | null;
    misconceptionKey: string | null;
    misconceptionStatus: string | null;
    createdAt: string;
  } | null;
}

export interface SubmitAttemptResponse {
  attemptId: string;
  confidence: AttemptConfidence | null;
  quadrant: ConfidenceQuadrant | null;
  evaluation: {
    isCorrect: boolean;
    reasoningValid: boolean;
    misconceptionKey: string | null;
    misconceptionDescription: string | null;
    feedback: string;
  };
  misconception: {
    id: string;
    misconceptionKey: string;
    status: "ACTIVE" | "REINFORCING" | "MASTERED";
    correctTargetedStreak: number;
  } | null;
}

export interface TeachBackResponse {
  attemptId: string;
  evaluation: { verdict: "STRONG" | "ALMOST" | "SHAKY"; feedback: string; missing: string | null };
  misconception: { id: string; misconceptionKey: string; status: string; correctTargetedStreak: number };
  memorySaved: boolean;
}

export interface RevisionQueueResponse { dueToday:number; items:Array<{id:string;topic:string;misconceptionKey:string;description:string;status:string;dueAt:string;overdueDays:number}> }
export interface ProgressReportResponse { generatedAt:string; student:{name:string;email:string}|null; subjects:Array<{id:string;name:string;academicLevel:string|null;topics:Array<{title:string;status:string}>}>; attempts:{total:number;correct:number;accuracy:number|null}; misconceptions:Record<"active"|"reinforcing"|"mastered",Array<{topic:string;description:string;status:string}>>; mockExams:Array<{subject:string;score:number|null;correctCount:number|null;questionCount:number;percentage:number|null;submittedAt:string|null}> }
export interface DashboardResponse {
  stats: {
    totalAttempts: number;
    activeMisconceptions: number;
    reinforcingMisconceptions: number;
    masteredMisconceptions: number;
  };
  misconceptions: Array<{
    id: string;
    topic: string;
    misconceptionKey: string;
    description: string;
    originalDescription: string;
    status: "ACTIVE" | "REINFORCING" | "MASTERED";
    correctTargetedStreak: number;
    lastSeenAt: string;
    masteredAt: string | null;
    currentAttemptId: string | null;
  }>;
  attempts: Array<{
    id: string;
    topic: string;
    questionText: string;
    originalQuestionText: string;
    studentAnswer: string;
    originalStudentAnswer: string;
    studentReasoning: string;
    originalStudentReasoning: string;
    isCorrect: boolean;
    reasoningValid: boolean;
    aiFeedback: string;
    originalAiFeedback: string;
    isTargeted: boolean;
    confidence: AttemptConfidence | null;
    generatedQuestionId: string | null;
    targetMisconceptionId: string | null;
    geniffySourceId: string | null;
    geniffyMemoryId: number | null;
    geniffySyncStatus: string;
    geniffySyncError: string | null;
    createdAt: string;
  }>;
  timeline: Array<{
    id: string;
    type: "INCORRECT_ATTEMPT" | "CORRECT_TARGETED" | "MASTERY_TRANSITION" | "RELAPSE";
    occurredAt: string;
    attemptId: string | null;
    masteryEventId: string | null;
    correctionId: string | null;
    misconceptionKey: string | null;
    status: string | null;
  }>;
  translation?: {
    status: "not_needed" | "complete" | "partial" | "unavailable";
    failedKeys: string[];
  };
}

export interface MemoryInspectResponse {
  memoryStatus?: "ok" | "empty" | "unavailable";
  context: string;
  originalContext: string;
  memories: Array<{
    id: number;
    text: string;
    originalText: string;
    kind: string;
    status: string;
    said_at?: string | null;
    learned_at?: string | null;
    provenance: {
      attemptId: string | null;
      generatedQuestionId: string | null;
      misconceptionRecordId: string | null;
      masteryEventId: string | null;
      correctionId: string | null;
      linked: boolean;
    };
  }>;
  currentLearningStatus: DashboardResponse["misconceptions"];
  learningTimeline: DashboardResponse["timeline"];
  translation?: {
    status: "not_needed" | "complete" | "partial" | "unavailable";
    failedKeys: string[];
  };
}

export interface SubjectProgress {
  attempts: number;
  correctAttempts: number;
  percent: number | null;
  lastStudiedAt: string | null;
  studiedTopics: number;
}

export interface Subject {
  id: string;
  name: string;
  description?: string | null;
  academicLevel?: string | null;
  learningGoal?: string | null;
  preferredLang: "en" | "bn";
  archivedAt?: string | null;
  createdAt: string;
  updatedAt: string;
  progress?: SubjectProgress;
  _count?: { topics: number };
  topics?: Topic[];
}

export interface Topic {
  id: string;
  subjectId: string;
  parentTopicId?: string | null;
  title: string;
  description?: string | null;
  status: "NOT_STARTED" | "IN_PROGRESS" | "NEEDS_REVISION" | "COMPLETED" | "MASTERED";
  difficulty?: string | null;
  learningOrder: number;
  estimatedMinutes?: number | null;
  progress?: Array<{ status?: string; masteryLevel?: number; lastStudiedAt?: string | null }>;
  children?: Topic[];
}

export interface StudySession {
  id: string;
  sessionDate: string;
  title: string;
  topic: string;
  objectives: string;
  durationMinutes: number;
  sessionType: "LEARNING" | "PRACTICE" | "REVISION" | "MOCK_PREPARATION" | "FINAL_REVISION";
  instructions?: string | null;
  activities?: string | null;
  status: "PENDING" | "COMPLETED" | "MISSED";
  completedAt?: string | null;
}
export interface StudyPlan {
  id: string;
  name: string;
  examDate?: string | null;
  topicsText?: string | null;
  dailyHours?: number | null;
  notes?: string | null;
  subject: Subject;
  sessions: StudySession[];
}

export class ApiError extends Error {
  status: number;
  code: string | null;
  email: string | null;
  data: Record<string, unknown>;
  constructor(message: string, status: number, code: string | null = null, email: string | null = null, data: Record<string, unknown> = {}) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.email = email;
    this.data = data;
  }
}

export interface Batch { id: string; name: string; code: string; createdAt: string; studentCount: number; unreadCount?: number; lastMessageAt?: string | null }
export interface BatchStudent { id: string; name: string; email: string; joinedAt: string; displayName?: string | null; avatarColor?: string | null }
export interface CommonMisconception { misconceptionKey: string; topic: string; description: string; totalStudents: number; activeCount: number; reinforcingCount: number; masteredCount: number }
export type BatchMaterialKind = "SYLLABUS" | "NOTE" | "LINK";
export interface BatchMaterial { id: string; filename: string; content: string | null; kind: BatchMaterialKind; uploadedById: string | null; geniffySourceId: string | null; uploadedAt: string }
export interface BatchMessage {
  id: string; batchId: string; body: string; createdAt: string; readAt: string | null;
  sender: { id: string; name: string; role: string };
  recipient: { id: string; name: string; role: string } | null;
}
export interface MyBatch { id: string; name: string; code: string; teacher: { id: string; name: string; displayName?: string | null; avatarColor?: string | null }; joinedAt: string; unreadCount?: number; lastMessageAt?: string | null }
export interface BatchMate { id: string; name: string; joinedAt: string; isYou: boolean; displayName?: string | null; avatarColor?: string | null }
export interface Peer { id: string; name: string; batchId: string; batchName: string; publicKey: string | null; unread: number; displayName?: string | null; avatarColor?: string | null }
export type AvatarColor = "sage" | "gold" | "clay" | "sky" | "plum" | "teal" | "rose" | "slate";
export interface UserProfile {
  userId: string; name: string; role: "STUDENT" | "TEACHER";
  displayName: string | null; bio: string | null; school: string | null;
  classLevel: string | null; interests: string[];
  avatarColor: AvatarColor | null; visibility: "BATCH" | "PRIVATE";
  isPrivate: boolean; isComplete: boolean; profileCompletedAt: string | null;
}
export interface ProfilePatch {
  displayName?: string | null; bio?: string | null; school?: string | null;
  classLevel?: string | null; interests?: string[];
  avatarColor?: AvatarColor | null; visibility?: "BATCH" | "PRIVATE";
}
export interface PeerMessage { id: string; batchId: string; senderId: string; recipientId: string; ciphertext: string; iv: string; createdAt: string; readAt: string | null }

export interface AuthResponse { token: string; user: AuthUser }
export type RegisterResponse = AuthResponse | { requiresVerification: true; email: string };
export type OtpPurpose = "VERIFY" | "RESET";

// Silent bounded retry for transient failures (no countdown UI):
// first retry immediate, then backoff+jitter, max 9 attempts / ~2.5 min.
async function apiFetch<T>(path: string, init: RequestInit = {}, retryTransient = false, timeoutMs?: number): Promise<T> {
  const started = Date.now();
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await apiFetchOnce<T>(path, init, timeoutMs);
    } catch (error) {
      const status = error instanceof ApiError ? error.status : null;
      const transient = status === null || status === 408 || status === 409 || status === 425 || status === 429 || status >= 500;
      if (!retryTransient || !transient || attempt >= 9) throw error;
      const delay = attempt === 1 ? 0 : Math.min(15_000, 500 * 2 ** (attempt - 2)) * (0.5 + Math.random() * 0.5);
      if (Date.now() - started + delay > 150_000) throw error;
      if (delay > 0) await new Promise((r) => setTimeout(r, delay));
    }
  }
}

async function apiFetchOnce<T>(path: string, init: RequestInit = {}, timeoutMs?: number): Promise<T> {
  const token = getStoredToken();
  const headers = new Headers(init.headers);
  if (!headers.has("Content-Type") && init.body) {
    headers.set("Content-Type", "application/json");
  }
  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }

  // Optional hard timeout so a cold/sleeping API can never hang the UI
  // forever (used for session checks; long AI calls pass no timeout).
  const controller = timeoutMs ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
  let res: Response;
  try {
    res = await fetch(`${API_BASE}${path}`, {
      cache: "no-store",
      ...init,
      headers,
      signal: controller?.signal ?? init.signal,
    });
  } finally {
    if (timer) clearTimeout(timer);
  }

  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && token &&
      !/^\/api\/auth\/(login|register|judge-demo|verify-email|resend-otp|forgot-password|reset-password)/.test(path)) {
    window.dispatchEvent(new CustomEvent("mindtrack:session-expired"));
  }
  if (!res.ok) {
    throw new ApiError(
      typeof data.error === "string" ? data.error : `Request failed (${res.status})`,
      res.status,
      typeof data.code === "string" ? data.code : null,
      typeof data.email === "string" ? data.email : null,
      data && typeof data === "object" ? data as Record<string, unknown> : {},
    );
  }
  return data as T;
}

export interface VideoSuggestion {
  videoId: string;
  title: string;
  channel: string;
  duration: string | null;
  thumbnailUrl: string;
  url: string;
}

/**
 * CP24: live batch messages over SSE (fetch streaming so the tab-scoped
 * Authorization header is sent; EventSource cannot set headers).
 * Reconnects with backoff until unsubscribed. Polling remains as fallback.
 */
export function subscribeBatchEvents(
  path: string,
  onMessage: (message: BatchMessage) => void,
  onLive?: () => void,
): () => void {
  const controller = new AbortController();
  let stopped = false;
  void (async () => {
    let delay = 1000;
    while (!stopped) {
      try {
        const token = getStoredToken();
        const res = await fetch(`${API_BASE}${path}`, {
          cache: "no-store",
          headers: token ? { Authorization: `Bearer ${token}` } : {},
          signal: controller.signal,
        });
        if (!res.ok || !res.body) throw new Error(`events ${res.status}`);
        onLive?.();
        delay = 1000;
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          let idx;
          while ((idx = buffer.indexOf("\n\n")) >= 0) {
            const chunk = buffer.slice(0, idx);
            buffer = buffer.slice(idx + 2);
            for (const line of chunk.split("\n")) {
              if (!line.startsWith("data:")) continue;
              try {
                const parsed = JSON.parse(line.slice(5).trim()) as { message?: BatchMessage };
                if (parsed.message) onMessage(parsed.message);
              } catch { /* heartbeat / partial */ }
            }
          }
        }
      } catch {
        if (stopped) return;
      }
      if (!stopped) {
        await new Promise((r) => setTimeout(r, delay));
        delay = Math.min(delay * 2, 10_000);
      }
    }
  })();
  return () => { stopped = true; controller.abort(); };
}

export const api = {
  boardProfile(){return apiFetch<{board:string;classLevel:string}>("/api/board-ai/profile-board");},
  saveBoardProfile(board:string,classLevel:string){return apiFetch("/api/board-ai/profile-board",{method:"POST",body:JSON.stringify({board,classLevel})});},
  generateBoardPaper(payload:any){return apiFetch<any>("/api/board-ai/generate",{method:"POST",body:JSON.stringify(payload)},false,30000);},
  trainBoardAI(){return apiFetch<any>("/api/board-ai/train",{method:"POST",body:"{}"},false,60000);},
  addSubjectFromMaterial(payload:any){return apiFetch<any>("/api/board-ai/add-subject-from-material",{method:"POST",body:JSON.stringify(payload)},false,60000);},`n  addBoardCorpus(payload:any){return apiFetch<any>("/api/board-ai/corpus",{method:"POST",body:JSON.stringify(payload)},false,60000);},
  suggestVideos(q: string) {
    return apiFetch<{ videos: VideoSuggestion[] }>(`/api/videos/suggest?q=${encodeURIComponent(q)}`);
  },
  login(email: string, password: string) {
    return apiFetch<AuthResponse>("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    });
  },
  judgeDemo() {
    return apiFetch<AuthResponse>("/api/auth/judge-demo", { method: "POST" });
  },
  register(payload: {
    email: string;
    name: string;
    password: string;
    preferredLang: "en" | "bn";
    role?: "STUDENT" | "TEACHER";
    batchCode?: string;
  }) {
    return apiFetch<RegisterResponse>("/api/auth/register", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },
  verifyEmail(email: string, code: string) {
    return apiFetch<AuthResponse>("/api/auth/verify-email", {
      method: "POST",
      body: JSON.stringify({ email, code }),
    });
  },
  resendOtp(email: string, purpose: OtpPurpose) {
    return apiFetch<{ ok: boolean }>("/api/auth/resend-otp", {
      method: "POST",
      body: JSON.stringify({ email, purpose }),
    });
  },
  forgotPassword(email: string) {
    return apiFetch<{ ok: boolean }>("/api/auth/forgot-password", {
      method: "POST",
      body: JSON.stringify({ email }),
    });
  },
  resetPassword(email: string, code: string, newPassword: string) {
    return apiFetch<{ ok: boolean }>("/api/auth/reset-password", {
      method: "POST",
      body: JSON.stringify({ email, code, newPassword }),
    });
  },
  joinBatch(batchCode: string) {
    return apiFetch<{ batch: { id: string; name: string; code: string }; alreadyJoined: boolean }>("/api/auth/join-batch", {
      method: "POST", body: JSON.stringify({ batchCode }),
    });
  },
  myBatches() {
    return apiFetch<{ batches: MyBatch[] }>("/api/auth/my-batches", {}, false, 10_000);
  },
  batchMates(batchId: string) {
    return apiFetch<{ mates: BatchMate[] }>(`/api/auth/my-batches/${batchId}/mates`, {}, false, 5000);
  },
  batchMaterials(batchId: string) {
    return apiFetch<{ materials: BatchMaterial[] }>(`/api/auth/my-batches/${batchId}/materials`, {}, false, 5000);
  },
  batchMessages(batchId: string) {
    return apiFetch<{ messages: BatchMessage[] }>(`/api/auth/my-batches/${batchId}/messages`, {}, false, 5000);
  },
  sendBatchMessage(batchId: string, body: string) {
    return apiFetch<{ message: BatchMessage }>(`/api/auth/my-batches/${batchId}/messages`, {
      method: "POST", body: JSON.stringify({ body }),
    });
  },
  markBatchMessageRead(batchId: string, messageId: string) {
    return apiFetch<{ ok: boolean }>(`/api/auth/my-batches/${batchId}/messages/${messageId}/read`, { method: "PATCH" });
  },
  publishPeerKey(publicKey: string) { return apiFetch<{ ok: boolean }>("/api/peer-chat/key", { method: "POST", body: JSON.stringify({ publicKey }) }); },
  peers() { return apiFetch<{ batches: Array<{id:string;name:string}>; peers: Peer[] }>("/api/peer-chat/peers"); },
  peerMessages(batchId: string, peerId: string) { return apiFetch<{ messages: PeerMessage[] }>(`/api/peer-chat/messages/${batchId}/${peerId}`); },
  sendPeerMessage(batchId: string, peerId: string, ciphertext: string, iv: string) { return apiFetch<{ message: PeerMessage }>(`/api/peer-chat/messages/${batchId}/${peerId}`, { method: "POST", body: JSON.stringify({ ciphertext, iv }) }); },
  markPeerRead(messageId: string) { return apiFetch<{ ok: boolean }>(`/api/peer-chat/messages/${messageId}/read`, { method: "PATCH" }); },
  teacherBatches() {
    return apiFetch<{ batches: Batch[] }>("/api/teacher/batches", {}, false, 10_000);
  },
  createBatch(name: string) {
    return apiFetch<{ batch: Batch }>("/api/teacher/batches", { method: "POST", body: JSON.stringify({ name }) });
  },
  mergeDuplicateBatch(primaryId: string, duplicateId: string) {
    return apiFetch<{ ok: boolean; batch: Batch; mergedDuplicate: { id: string; name: string; code: string }; moved: Record<string, number> }>(
      `/api/teacher/batches/${primaryId}/merge`,
      { method: "POST", body: JSON.stringify({ duplicateId }) },
    );
  },
  teacherStudents(batchId: string) {
    return apiFetch<{ students: BatchStudent[] }>(`/api/teacher/batches/${batchId}/students`, {}, false, 5000);
  },
  addBatchStudent(batchId: string, email: string) {
    return apiFetch<{ student: BatchStudent }>(`/api/teacher/batches/${batchId}/students`, {
      method: "POST", body: JSON.stringify({ email }),
    });
  },
  removeBatchStudent(batchId: string, studentId: string) {
    return apiFetch<{ ok: boolean }>(`/api/teacher/batches/${batchId}/students/${studentId}`, { method: "DELETE" });
  },
  teacherMaterials(batchId: string) {
    return apiFetch<{ materials: BatchMaterial[] }>(`/api/teacher/batches/${batchId}/materials`, {}, false, 5000);
  },
  addBatchMaterial(batchId: string, title: string, content: string, kind: BatchMaterialKind = "SYLLABUS") {
    return apiFetch<{ material: BatchMaterial; geniffyStatus: "synced" | "unavailable" | "not_applicable" }>(`/api/teacher/batches/${batchId}/materials`, {
      method: "POST", body: JSON.stringify({ title, content, kind }),
    });
  },
  teacherMessages(batchId: string) {
    return apiFetch<{ messages: BatchMessage[] }>(`/api/teacher/batches/${batchId}/messages`, {}, false, 5000);
  },
  postAnnouncement(batchId: string, body: string) {
    return apiFetch<{ message: BatchMessage }>(`/api/teacher/batches/${batchId}/announcements`, {
      method: "POST", body: JSON.stringify({ body }),
    });
  },
  sendStudentMessage(batchId: string, studentId: string, body: string) {
    return apiFetch<{ message: BatchMessage }>(`/api/teacher/batches/${batchId}/students/${studentId}/messages`, {
      method: "POST", body: JSON.stringify({ body }),
    });
  },
  markTeacherMessageRead(batchId: string, messageId: string) {
    return apiFetch<{ ok: boolean; updated: number }>(`/api/teacher/batches/${batchId}/messages/${messageId}/read`, { method: "PATCH" });
  },
  deleteBatchMaterial(batchId: string, materialId: string) {
    return apiFetch<{ ok: boolean }>(`/api/teacher/batches/${batchId}/materials/${materialId}`, { method: "DELETE" });
  },
  teacherMisconceptions(batchId: string) {
    return apiFetch<{ misconceptions: CommonMisconception[] }>(`/api/teacher/batches/${batchId}/misconceptions`, {}, false, 5000);
  },
  myProfile() {
    return apiFetch<{ profile: UserProfile }>("/api/profile/me", {}, false, 10_000);
  },
  updateMyProfile(payload: ProfilePatch) {
    return apiFetch<{ profile: UserProfile }>("/api/profile/me", {
      method: "PATCH", body: JSON.stringify(payload),
    });
  },
  userProfile(userId: string) {
    return apiFetch<{ profile: UserProfile }>(`/api/profile/${encodeURIComponent(userId)}`, {}, false, 10_000);
  },
  me(timeoutMs = 15_000) {
    return apiFetchOnce<{ user: AuthUser }>("/api/auth/me", {}, timeoutMs);
  },
  getDashboard(language: "en" | "bn" = "en") {
    return apiFetch<DashboardResponse>(`/api/tutor/dashboard?language=${language}`);
  },
  getNextQuestion(input: { subjectId: string; topicId: string; language: "en" | "bn" }) {
    const params = new URLSearchParams({ subjectId: input.subjectId, topicId: input.topicId, language: input.language });
    return apiFetch<NextQuestionResponse>(`/api/tutor/next-question?${params}`);
  },
  getProgressReport() { return apiFetch<ProgressReportResponse>("/api/tutor/progress-report"); },
  getRevisionQueue() { return apiFetch<RevisionQueueResponse>("/api/tutor/revision-queue"); },
  extractPhotoQuestion(payload:{subjectId:string;topicId:string;mimeType:string;imageBase64:string;language:"en"|"bn"}){return apiFetch<NextQuestionResponse>("/api/tutor/extract-question",{method:"POST",body:JSON.stringify(payload)});},
  getMistakeReplay() {
    return apiFetch<MistakeReplayResponse>("/api/tutor/replay");
  },
  submitAttempt(payload: {
    questionId: string;
    studentAnswer: string;
    studentReasoning: string;
    confidence?: AttemptConfidence;
    language: "en" | "bn";
  }) {
    return apiFetch<SubmitAttemptResponse>("/api/tutor/submit", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },
  teachBack(payload: { misconceptionId: string; explanation: string; language: "en" | "bn" }) {
    return apiFetch<TeachBackResponse>("/api/tutor/teach-back", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },
  inspectMemory(q: string, language: "en" | "bn" = "en") {
    const params = new URLSearchParams({ q });
    params.set("language", language);
    return apiFetch<MemoryInspectResponse>(`/api/memory?${params}`, {}, true);
  },
  deleteMemory(id: number) {
    return apiFetch<{ deleted: boolean; memoryId: number }>(`/api/memory/${id}`, {
      method: "DELETE",
    });
  },
  deleteAccount(password: string) {
    return apiFetch<{ deleted: boolean; geniffyErased: boolean }>("/api/account", {
      method: "DELETE",
      body: JSON.stringify({ password, confirm: "DELETE" }),
    });
  },
  forgetMe() {
    return apiFetch<{ studentId: string; geniffyErased: boolean; sqliteDeleted: boolean }>(
      "/api/memory/forget-me",
      { method: "DELETE" }
    );
  },
  syncAttemptMemory(attemptId: string) {
    return apiFetch<{ attemptId: string; geniffySourceId: string | null; geniffyMemoryId: number | null; status: string }>(`/api/memory/sync/${attemptId}`, { method: "POST" });
  },
  listSubjects() {
    return apiFetch<Subject[]>("/api/subjects");
  },
  listStudyPlans() {
    return apiFetch<StudyPlan[]>("/api/study-plans");
  },
  generateStudyPlan(payload: { subjectId: string; examDate: string; topics: string[]; dailyHours: number; notes?: string }) {
    return apiFetch<StudyPlan>("/api/study-plans/generate", { method: "POST", body: JSON.stringify(payload) });
  },
  updateStudySession(planId: string, sessionId: string, payload: { status?: StudySession["status"]; sessionDate?: string }) {
    return apiFetch<StudySession>(`/api/study-plans/${planId}/sessions/${sessionId}`, { method: "PATCH", body: JSON.stringify(payload) });
  },
  regenerateStudyPlan(planId: string) {
    return apiFetch<StudyPlan>(`/api/study-plans/${planId}/regenerate`, { method: "POST" });
  },
  createSubject(payload: { name: string; description?: string; academicLevel?: string; learningGoal?: string; preferredLang?: "en" | "bn"; topics?: Array<{ title: string; learningOrder?: number }> }) {
    return apiFetch<Subject>("/api/subjects", { method: "POST", body: JSON.stringify(payload) });
  },
  analyzeSyllabus(text: string, language: "en" | "bn") {
    return apiFetch<{ proposal: { subject: { name: string; description: string; learningGoal?: string }; topics: Array<{ title: string; description?: string; keyConcepts: string[]; prerequisites: string[]; learningObjectives: string[]; learningOrder: number; subtopics: Array<{ title: string }> }> }; requiresConfirmation: boolean }>("/api/subjects/analyze", { method: "POST", body: JSON.stringify({ text, language }) });
  },
  confirmCurriculum(payload: unknown) {
    return apiFetch<Subject>("/api/subjects/confirm", { method: "POST", body: JSON.stringify(payload) });
  },
  getSubject(id: string) {
    return apiFetch<Subject>(`/api/subjects/${id}`);
  },
  updatePreferences(payload: { preferredLang?: "en" | "bn" }) {
    return apiFetch<{ user: AuthUser }>("/api/auth/preferences", { method: "PATCH", body: JSON.stringify(payload) });
  },
  getTopics(subjectId: string) {
    return apiFetch<Topic[]>(`/api/subjects/${subjectId}/topics`);
  },
  createTopic(subjectId: string, payload: { title: string; description?: string; difficulty?: string; learningOrder?: number }) {
    return apiFetch<Topic>(`/api/subjects/${subjectId}/topics`, { method: "POST", body: JSON.stringify(payload) });
  },
  updateTopic(subjectId: string, topicId: string, payload: Partial<Pick<Topic, "title" | "description" | "status" | "difficulty" | "learningOrder">>) {
    return apiFetch<Topic>(`/api/subjects/${subjectId}/topics/${topicId}`, { method: "PATCH", body: JSON.stringify(payload) });
  },
  archiveSubject(id: string) {
    return apiFetch<Subject>(`/api/subjects/${id}/archive`, { method: "POST" });
  },
  deleteSubject(id: string) {
    return apiFetch<{ success: boolean }>(`/api/subjects/${id}`, { method: "DELETE" });
  },
  deleteTopic(subjectId: string, topicId: string) {
    return apiFetch<{ success: boolean }>(`/api/subjects/${subjectId}/topics/${topicId}`, { method: "DELETE" });
  },
  listMockExams() {
    return apiFetch<MockExamSummary[]>("/api/mock-exams");
  },
  createMockExam(payload: MockExamConfig) {
    return apiFetch<MockExamActive>("/api/mock-exams", { method: "POST", body: JSON.stringify(payload) });
  },
  getMockExam(id: string) {
    return apiFetch<MockExamActive | MockExamResult>(`/api/mock-exams/${id}`);
  },
  saveMockExamAnswer(id: string, questionId: string, payload: { selectedAnswer?: string; markedForReview?: boolean }) {
    return apiFetch<{ questionId: string; selectedAnswer: string | null; markedForReview: boolean }>(`/api/mock-exams/${id}/questions/${questionId}`, { method: "PATCH", body: JSON.stringify(payload) });
  },
  submitMockExam(id: string) {
    return apiFetch<MockExamResult>(`/api/mock-exams/${id}/submit`, { method: "POST" });
  },
  createNote(payload: { title: string; text?: string; mimeType?: string; imageBase64?: string; language: "en" | "bn" }) {
    return apiFetch<{ note: StudyNote; cached: boolean }>("/api/notes", { method: "POST", body: JSON.stringify(payload) });
  },
  listNotes() { return apiFetch<{ notes: StudyNote[] }>("/api/notes"); },
  renameNote(id: string, title: string) {
    return apiFetch<{ note: StudyNote }>(`/api/notes/${id}`, { method: "PATCH", body: JSON.stringify({ title }) });
  },
  deleteNote(id: string) {
    return apiFetch<{ ok: boolean }>(`/api/notes/${id}`, { method: "DELETE" });
  },
  noteFlashcards(id: string, language: "en" | "bn") {
    return apiFetch<{ flashcards: Flashcard[]; cached: boolean }>(`/api/notes/${id}/flashcards`, { method: "POST", body: JSON.stringify({ language }) });
  },
  listFlashcards() { return apiFetch<{ flashcards: Flashcard[] }>("/api/notes/flashcards/list"); },
  generateFlashcards(payload: { source: "topic" | "misconceptions"; topic?: string; language: "en" | "bn" }) {
    return apiFetch<{ flashcards: Flashcard[] }>("/api/notes/flashcards/generate", { method: "POST", body: JSON.stringify(payload) });
  },
  reviewFlashcard(id: string, result: "know" | "learning") {
    return apiFetch<{ flashcard: Flashcard }>(`/api/notes/flashcards/${id}/review`, { method: "PATCH", body: JSON.stringify({ result }) });
  },
  retryMockExamMemory(id: string) {
    return apiFetch<{ status: string; geniffySyncStatus?: string }>(
      `/api/mock-exams/${id}/memory/retry`,
      { method: "POST" },
    );
  },
};

export type MockExamConfig = {
  subjectId: string;
  topicIds: string[];
  questionCount: 5 | 10 | 15 | 20;
  durationMinutes: 15 | 30 | 45 | 60;
  difficulty: "EASY" | "MEDIUM" | "HARD";
};
export type MockExamQuestion = { id: string; position: number; topic: string; questionText: string; options: string[]; difficulty: string };
export type MockExamSummary = { id: string; subject: { name: string }; status: "IN_PROGRESS" | "SUBMITTED"; score: number | null; percentage?: number | null; timeTakenSeconds?: number | null; geniffySyncStatus?: string; topicPerformance?: Record<string, { total: number; correct: number }>; recommendations?: Array<{ topic: string; questionText: string; reason: string }>; correctCount: number | null; incorrectCount: number | null; createdAt: string };
export type MockExamActive = { id: string; subject: string; status: "IN_PROGRESS"; questionCount: number; durationMinutes: number; startedAt: string; questions: MockExamQuestion[]; responses: Array<{ questionId: string; selectedAnswer: string | null; markedForReview: boolean }> };
export type MockExamResult = {
  id: string;
  subject?: string;
  status: "SUBMITTED";
  score: number | null;
  percentage?: number | null;
  timeTakenSeconds?: number | null;
  correctCount: number | null;
  incorrectCount: number | null;
  geniffySyncStatus?: string;
  topicPerformance?: Record<string, { total: number; correct: number }>;
  recommendations?: Array<{ topic: string; questionText: string; reason: string }>;
  review?: Array<{
    topic: string;
    questionText: string;
    options?: string[];
    correctAnswer: string;
    explanation: string;
    response?: string | null;
  }>;
};

export interface StudyNote { id: string; ownerId: string; batchId: string | null; title: string; sourceType: string; contentText: string; summary: string; keyConcepts: string[]; commonTraps: string[]; practiceQuestions: string[]; extractedQuestion: string | null; hint: string | null; solutionSteps: string[]; geniffyStatus: string; createdAt: string }
export interface Flashcard { id: string; front: string; back: string; topic: string; source: string; intervalDays: number; dueAt: string; reviews: number }

