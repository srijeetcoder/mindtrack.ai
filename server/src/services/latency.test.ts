import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * CP25 latency proofs with mocked upstreams.
 *
 * getNextQuestion mocked-delay model (ms): misconceptions 50, briefing 120,
 * batch context 120, generate 100, briefing translation 100.
 *   Before: 50 + max(120,120) + targetQuery + 100 + 100  ~= 370+
 *   After:  max(50,120,120) + max(100,100)               ~= 220
 * The timing test asserts the after-bound and that phases actually overlap.
 */

const delay = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const stamps: Record<string, { start: number; end: number }> = {};
function timed<T>(name: string, ms: number, value: T): Promise<T> {
  stamps[name] = { start: performance.now(), end: 0 };
  return delay(ms).then(() => {
    stamps[name].end = performance.now();
    return value;
  });
}

const briefingMock = vi.fn();
const batchContextMock = vi.fn();
const translateMock = vi.fn();

vi.mock("./memory.js", () => ({
  collectMemories: vi.fn(async () => []),
  recall: vi.fn(async () => ""),
  recall_batch_context: (...args: unknown[]) => batchContextMock(...args),
  remember: vi.fn(async () => ({ geniffySourceId: "src", geniffyMemoryId: 1 })),
  recallBriefingAsContext: (...args: unknown[]) => briefingMock(...args),
  stripBriefingPromptHeader: (s: string) => s,
  space_for: vi.fn(() => ({})),
}));

vi.mock("./translation.js", () => ({
  translateTextsWithStatus: (...args: unknown[]) => translateMock(...args),
}));

vi.mock("../db.js", () => ({
  prisma: {
    topic: {
      findFirst: vi.fn(async () => ({
        id: "topic1", title: "Fractions", subjectId: "subj1",
        subject: { batchId: "batch1" },
      })),
    },
    misconceptionRecord: {
      findMany: vi.fn(() => timed("misconceptions", 50, [
        {
          id: "mis1", misconceptionKey: "fractions_add_denominators",
          description: "Adds denominators", status: "ACTIVE",
          correctTargetedStreak: 0, lastSeenAt: new Date(),
        },
      ])),
      findFirst: vi.fn(async () => null),
    },
    generatedQuestion: {
      findMany: vi.fn(async () => []),
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({ id: "q1", ...data })),
    },
    enrollment: { findMany: vi.fn(async () => []), findFirst: vi.fn(async () => null) },
    batchMaterial: { findFirst: vi.fn(async () => null) },
  },
}));

import { GeminiProvider, _setAIProviderForTest, generationTuning, trimContext } from "./ai.js";
import { withDeadline } from "../lib/retry.js";
import { _clearBatchContextCacheForTest, getNextQuestion } from "./tutor.js";

describe("CP25 latency helpers", () => {
  afterEach(() => {
    _setAIProviderForTest(null);
    delete process.env.MINDTRACK_THINKING_LEVEL;
    delete process.env.MINDTRACK_RECALL_DEADLINE_MS;
    _clearBatchContextCacheForTest();
    vi.clearAllMocks();
  });

  it("trimContext caps long context head+tail and leaves short text untouched", () => {
    expect(trimContext("short", 100)).toBe("short");
    const long = "A".repeat(4000) + "B".repeat(4000);
    const trimmed = trimContext(long, 1000);
    expect(trimmed.length).toBeLessThan(1100);
    expect(trimmed.startsWith("A")).toBe(true);
    expect(trimmed.endsWith("B")).toBe(true);
    expect(trimmed).toContain("[...context trimmed...]");
  });

  it("generationTuning is accuracy-first for grading, capped everywhere, env-overridable", () => {
    expect(generationTuning("evaluate")).toEqual({ temperature: 0.1, maxOutputTokens: 600, thinkingLevel: "low" });
    expect(generationTuning("question").temperature).toBeGreaterThan(generationTuning("evaluate").temperature);
    process.env.MINDTRACK_THINKING_LEVEL = "high";
    expect(generationTuning("evaluate").thinkingLevel).toBe("high");
  });

  it("withDeadline falls back on a hanging upstream and passes fast results through", async () => {
    await expect(withDeadline(delay(200).then(() => "late"), 30, "fallback")).resolves.toBe("fallback");
    await expect(withDeadline(Promise.resolve("fast"), 1000, "fallback")).resolves.toBe("fast");
    await expect(withDeadline(Promise.reject(new Error("down")), 1000, "fallback")).resolves.toBe("fallback");
  });

  it("Gemini calls carry generation_config + timeout, and a 400 retries without config", async () => {
    const provider = new GeminiProvider("test-key", "gemini-4-hydrogen");
    const ok = { outputs: [{ type: "text", text: JSON.stringify({
      questionText: "What is 1/2 + 1/3?", topic: "Fractions",
      hints: ["h1", "h2", "h3"], targetedMisconceptionKey: null,
    }) }] };
    const createMock = vi.fn()
      .mockRejectedValueOnce(Object.assign(new Error("400 generation_config thinking_level unsupported"), { status: 400 }))
      .mockResolvedValue(ok);
    (provider as unknown as { client: { interactions: { create: typeof createMock } } })
      .client.interactions.create = createMock;

    const result = await provider.generateQuestion({
      topic: "Fractions", language: "en",
      studentBriefing: "x".repeat(9000), batchContext: "y".repeat(9000),
      activeMisconceptions: [], targetMisconception: null,
    });
    expect(result.hints).toEqual(["h1", "h2"]); // clamped to 2
    expect(createMock).toHaveBeenCalledTimes(2);
    const [firstParams, firstOptions] = createMock.mock.calls[0];
    expect(firstParams.generation_config).toEqual({ temperature: 0.7, max_output_tokens: 700, thinking_level: "low" });
    expect(firstOptions).toEqual({ timeout_ms: 45000 });
    expect(firstParams.input.length).toBeLessThan(10000); // briefing+batch trimmed
    expect(createMock.mock.calls[1][0].generation_config).toBeUndefined();
  });
});

describe("CP25 getNextQuestion parallelism (mocked delays)", () => {
  beforeEach(() => {
    for (const k of Object.keys(stamps)) delete stamps[k];
    briefingMock.mockImplementation(() => timed("briefing", 120, "briefing text"));
    batchContextMock.mockImplementation(() => timed("batch", 120, "batch context"));
    translateMock.mockImplementation(() => timed("translate", 100, {
      texts: new Map([["briefingUsed", "অনুবাদ"]]),
      translatedKeys: new Set(["briefingUsed"]),
      failedKeys: new Set<string>(),
      status: "complete",
    }));
    _setAIProviderForTest({
      generateQuestion: vi.fn(() => timed("generate", 100, {
        questionText: "What is 1/2 + 1/3?", topic: "Model Echo Topic",
        hints: ["hint"], targetedMisconceptionKey: "fractions_add_denominators",
      })),
      evaluateAttempt: vi.fn(),
    });
  });
  afterEach(() => {
    _setAIProviderForTest(null);
    _clearBatchContextCacheForTest();
    vi.clearAllMocks();
  });

  it("overlaps misconceptions+recalls and generate+translation; topic is authoritative", async () => {
    const t0 = performance.now();
    const result = await getNextQuestion("student1", { subjectId: "subj1", topicId: "topic1", language: "bn" });
    const elapsed = performance.now() - t0;

    // Sequential model ~=370ms; parallel ~=220ms. Generous bound for CI load.
    expect(elapsed).toBeLessThan(320);
    // Phases genuinely overlap, not just fast mocks:
    expect(stamps.briefing.start).toBeLessThan(stamps.misconceptions.end);
    expect(stamps.translate.start).toBeLessThan(stamps.generate.end);
    expect(result.isTargeted).toBe(true);
    expect(result.targetMisconceptionKey).toBe("fractions_add_denominators");
    expect(result.topic).toBe("Fractions"); // not the model's echo
    expect(result.briefingUsed).toBe("অনুবাদ");
  });

  it("caches batch context across questions but never the student briefing", async () => {
    await getNextQuestion("student1", { subjectId: "subj1", topicId: "topic1", language: "en" });
    await getNextQuestion("student1", { subjectId: "subj1", topicId: "topic1", language: "en" });
    expect(batchContextMock).toHaveBeenCalledTimes(1);
    expect(briefingMock).toHaveBeenCalledTimes(2);
  });

  it("proceeds without briefing when recall exceeds the soft deadline", async () => {
    process.env.MINDTRACK_RECALL_DEADLINE_MS = "40";
    briefingMock.mockImplementation(() => delay(300).then(() => "too late"));
    const t0 = performance.now();
    const result = await getNextQuestion("student1", { subjectId: "subj1", topicId: "topic1", language: "en" });
    expect(performance.now() - t0).toBeLessThan(280);
    expect(result.questionText).toContain("1/2 + 1/3");
    expect(result.originalBriefingUsed).toBe("");
    delete process.env.MINDTRACK_RECALL_DEADLINE_MS;
  });
});
