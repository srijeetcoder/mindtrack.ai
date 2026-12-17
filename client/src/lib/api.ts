const API_BASE = import.meta.env.VITE_API_URL ?? "http://localhost:3001";
const TOKEN_KEY = "mindtrack_token";

export function getStoredToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function setStoredToken(token: string | null): void {
  if (token) {
    localStorage.setItem(TOKEN_KEY, token);
  } else {
    localStorage.removeItem(TOKEN_KEY);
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
}

export interface SubmitAttemptResponse {
  attemptId: string;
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
    status: "ACTIVE" | "REINFORCING" | "MASTERED";
    correctTargetedStreak: number;
    lastSeenAt: string;
    masteredAt: string | null;
  }>;
  attempts: Array<{
    id: string;
    topic: string;
    questionText: string;
    studentAnswer: string;
    studentReasoning: string;
    isCorrect: boolean;
    reasoningValid: boolean;
    aiFeedback: string;
    isTargeted: boolean;
    createdAt: string;
  }>;
}

export interface MemoryInspectResponse {
  context: string;
  memories: Array<{
    id: number;
    text: string;
    kind: string;
    status: string;
    said_at?: string | null;
    learned_at?: string | null;
  }>;
}

async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = getStoredToken();
  const headers = new Headers(init.headers);
  if (!headers.has("Content-Type") && init.body) {
    headers.set("Content-Type", "application/json");
  }
  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }

  const res = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error ?? `Request failed (${res.status})`);
  }
  return data as T;
}

export const api = {
  login(email: string, password: string) {
    return apiFetch<{ token: string; user: AuthUser }>("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    });
  },
  register(payload: {
    email: string;
    name: string;
    password: string;
    preferredLang: "en" | "bn";
    batchCode?: string;
  }) {
    return apiFetch<{ token: string; user: AuthUser }>("/api/auth/register", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },
  me() {
    return apiFetch<{ user: AuthUser }>("/api/auth/me");
  },
  getDashboard() {
    return apiFetch<DashboardResponse>("/api/tutor/dashboard");
  },
  getNextQuestion(topic: string, language: "en" | "bn") {
    const params = new URLSearchParams({ topic, language });
    return apiFetch<NextQuestionResponse>(`/api/tutor/next-question?${params}`);
  },
  submitAttempt(payload: {
    questionId: string;
    studentAnswer: string;
    studentReasoning: string;
    language: "en" | "bn";
  }) {
    return apiFetch<SubmitAttemptResponse>("/api/tutor/submit", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },
  inspectMemory(q: string) {
    const params = new URLSearchParams({ q });
    return apiFetch<MemoryInspectResponse>(`/api/memory?${params}`);
  },
  deleteMemory(id: number) {
    return apiFetch<{ deleted: boolean; memoryId: number }>(`/api/memory/${id}`, {
      method: "DELETE",
    });
  },
  forgetMe() {
    return apiFetch<{ studentId: string; geniffyErased: boolean; sqliteDeleted: boolean }>(
      "/api/memory/forget-me",
      { method: "DELETE" }
    );
  },
};
