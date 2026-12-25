import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GeminiProvider, _resetAIProviderHealthForTest, aiProviderOrder, configuredExternalProviders } from "./ai.js";
import { dateOnly, generateStudyPlan } from "./studyPlan.js";

const ENV_KEYS = [
  "GEMINI_API_KEY", "GEMINI_LITE_MODEL", "LLM_PROVIDER", "LLM_MODEL",
  "STUDY_PLAN_GEMINI_API_KEY", "STUDY_PLAN_LLM_MODEL",
  "AI_ROUTER_ENABLED", "AI_CORE_FALLBACK_ENABLED", "AI_PROVIDER_COOLDOWN_MS",
  "AI_TUTOR_PROVIDER", "AI_FLASHCARD_PROVIDER", "AI_NOTES_PROVIDER", "AI_TRANSLATION_PROVIDER",
  "AI_MOCK_PROVIDER", "AI_SYLLABUS_PROVIDER", "AI_STUDY_PLAN_PROVIDER", "AI_VISION_PROVIDER",
  "GROQ_API_KEY", "GROQ_MODEL", "GROQ_VISION_MODEL",
  "CEREBRAS_API_KEY", "CEREBRAS_MODEL",
  "OPENROUTER_API_KEY", "OPENROUTER_MODEL", "OPENROUTER_VISION_MODEL",
  "MISTRAL_API_KEY", "MISTRAL_MODEL", "MISTRAL_VISION_MODEL",
  "CLOUDFLARE_API_TOKEN", "CLOUDFLARE_ACCOUNT_ID", "CLOUDFLARE_MODEL",
  "GITHUB_MODELS_TOKEN", "GITHUB_MODELS_MODEL",
] as const;

const originalEnv = new Map(ENV_KEYS.map((key) => [key, process.env[key]]));
const originalFetch = globalThis.fetch;

function clearEnv(): void {
  for (const key of ENV_KEYS) delete process.env[key];
}

function setEnv(values: Record<string, string>): void {
  Object.assign(process.env, values);
}

function jsonResponse(content: unknown, status = 200): Response {
  return new Response(JSON.stringify({
    choices: [{ message: { content: typeof content === "string" ? content : JSON.stringify(content) } }],
  }), { status, headers: { "Content-Type": "application/json" } });
}

function textResponse(text: string, status: number): Response {
  return new Response(text, { status, headers: { "Content-Type": "text/plain" } });
}

function fetchBody(call: unknown[]): Record<string, unknown> {
  return JSON.parse(String((call[1] as RequestInit).body)) as Record<string, unknown>;
}

describe("CP31 shared-memory AI model mesh", () => {
  beforeEach(() => {
    clearEnv();
    _resetAIProviderHealthForTest();
    vi.restoreAllMocks();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    _resetAIProviderHealthForTest();
  });

  afterAll(() => {
    clearEnv();
    for (const [key, value] of originalEnv) {
      if (value !== undefined) process.env[key] = value;
    }
    globalThis.fetch = originalFetch;
  });

  it("uses task-specific provider order with env overrides and safe disable switches", () => {
    expect(aiProviderOrder("tutor_question")[0]).toBe("gemini");
    expect(aiProviderOrder("flashcards")[0]).toBe("groq");
    expect(aiProviderOrder("notes_text")[0]).toBe("cerebras");
    expect(aiProviderOrder("translation")[0]).toBe("openrouter");

    setEnv({ AI_FLASHCARD_PROVIDER: "cerebras" });
    expect(aiProviderOrder("flashcards")[0]).toBe("cerebras");

    setEnv({ AI_CORE_FALLBACK_ENABLED: "false" });
    expect(aiProviderOrder("tutor_evaluate")).toEqual(["gemini"]);

    setEnv({ AI_ROUTER_ENABLED: "false" });
    expect(aiProviderOrder("translation")).toEqual(["gemini"]);
    expect(aiProviderOrder("flashcards")[0]).toBe("gemini");
  });

  it("uses Groq first for flashcards and passes shared Geniffy context", async () => {
    setEnv({
      GEMINI_API_KEY: "test-gemini-key",
      GROQ_API_KEY: "test-groq-key",
      GROQ_MODEL: "openai/gpt-oss-20b",
    });
    const fetchMock = vi.fn(async (_url: string | URL | Request, _init?: RequestInit) => jsonResponse({
      cards: [
        { front: "What denominator is needed for 1/2 + 1/3?", back: "A common denominator, 6.", topic: "Fractions" },
        { front: "Why not add denominators?", back: "Denominators name equal part sizes.", topic: "Fractions" },
      ],
    }));
    globalThis.fetch = fetchMock as typeof fetch;

    const provider = new GeminiProvider();
    const cards = await provider.generateFlashcards!({
      sourceText: "Adding fractions needs a common denominator.",
      topic: "Fractions",
      count: 2,
      language: "en",
      memoryContext: "Student briefing: previously added denominators directly.",
    });

    expect(cards).toHaveLength(2);
    expect(cards[0]).toMatchObject({ aiProvider: "groq", aiModel: "openai/gpt-oss-20b" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0][0])).toContain("api.groq.com");
    expect(JSON.stringify(fetchBody(fetchMock.mock.calls[0]))).toContain("previously added denominators");
    expect(fetchBody(fetchMock.mock.calls[0])).toMatchObject({
      reasoning_effort: "low",
      include_reasoning: false,
      max_completion_tokens: 3000,
    });
    expect(fetchBody(fetchMock.mock.calls[0])).not.toHaveProperty("max_tokens");
  });

  it("uses Cerebras first for text notes and OpenRouter first for translation", async () => {
    setEnv({
      GEMINI_API_KEY: "test-gemini-key",
      CEREBRAS_API_KEY: "test-cerebras-key",
      CEREBRAS_MODEL: "cerebras-test-model",
      OPENROUTER_API_KEY: "test-openrouter-key",
      OPENROUTER_MODEL: "openrouter-test-model",
    });
    const fetchMock = vi.fn(async (url: string | URL | Request) => {
      const href = String(url);
      if (href.includes("cerebras")) {
        return jsonResponse({
          summary: "Use a common denominator.",
          keyConcepts: ["LCM"],
          commonTraps: ["Adding denominators"],
          practiceQuestions: ["What is 1/2 + 1/3?"],
          extractedText: "Fractions",
          extractedQuestion: null,
          hint: null,
          solutionSteps: [],
        });
      }
      return jsonResponse({ translations: [{ key: "abc", text: "ভুলটি সংশোধন করুন।" }] });
    });
    globalThis.fetch = fetchMock as typeof fetch;

    const provider = new GeminiProvider();
    const notes = await provider.analyzeNotes!({
      text: "Adding fractions needs a common denominator and equivalent fractions.",
      language: "en",
      memoryContext: "Student briefing: denominator misconception is active.",
    });
    const translations = await provider.translateContent!({
      language: "bn",
      items: [{ key: "abc", text: "Correct the mistake." }],
    });

    expect(notes).toMatchObject({ aiProvider: "cerebras", aiModel: "cerebras-test-model" });
    expect(translations[0]).toMatchObject({ aiProvider: "openrouter", aiModel: "openrouter-test-model" });
    expect(fetchMock.mock.calls.map((call) => String(call[0]))).toEqual([
      expect.stringContaining("api.cerebras.ai"),
      expect.stringContaining("openrouter.ai"),
    ]);
  });

  it("keeps Gemini first for tutoring and falls back to Groq on quota failure", async () => {
    setEnv({
      GEMINI_API_KEY: "test-gemini-key",
      GROQ_API_KEY: "test-groq-key",
      GROQ_MODEL: "groq-test-model",
    });
    const fetchMock = vi.fn(async () => jsonResponse({
      questionText: "What is 1/2 + 1/3?",
      topic: "Fractions",
      hints: ["Use a common denominator."],
      targetedMisconceptionKey: "fractions_add_denominators",
    }));
    globalThis.fetch = fetchMock as typeof fetch;

    const provider = new GeminiProvider();
    const createMock = vi.fn().mockRejectedValue(Object.assign(new Error("429 Resource Exhausted"), { status: 429 }));
    (provider as unknown as { client: { interactions: { create: typeof createMock } } })
      .client.interactions.create = createMock;

    const result = await provider.generateQuestion({
      topic: "Fractions",
      language: "en",
      studentBriefing: "Student added denominators previously.",
      batchContext: "Use LCD.",
      activeMisconceptions: [{
        misconceptionKey: "fractions_add_denominators",
        description: "Adds denominators directly",
        status: "ACTIVE",
        correctTargetedStreak: 0,
      }],
      targetMisconception: {
        misconceptionKey: "fractions_add_denominators",
        description: "Adds denominators directly",
        status: "ACTIVE",
        correctTargetedStreak: 0,
      },
    });

    expect(createMock).toHaveBeenCalled();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(fetchBody(fetchMock.mock.calls[0]))).toContain("selected topic is a hard boundary");
    expect(JSON.stringify(fetchBody(fetchMock.mock.calls[0]))).toContain("question must be self-contained");
    expect(result).toMatchObject({ aiProvider: "groq", aiModel: "groq-test-model" });
  });

  it("falls back to Gemini when Groq flashcard output fails schema validation", async () => {
    setEnv({
      GEMINI_API_KEY: "test-gemini-key",
      GROQ_API_KEY: "test-groq-key",
      GROQ_MODEL: "groq-test-model",
    });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    globalThis.fetch = vi.fn(async () => jsonResponse({
      cards: [{ front: "Only one", back: "Wrong count", topic: "Fractions" }],
    })) as typeof fetch;

    const provider = new GeminiProvider();
    const generateContent = vi.fn().mockResolvedValue({
      text: JSON.stringify({
        cards: [
          { front: "Q1", back: "A1", topic: "Fractions" },
          { front: "Q2", back: "A2", topic: "Fractions" },
        ],
      }),
    });
    (provider as unknown as { client: { models: { generateContent: typeof generateContent } } })
      .client.models.generateContent = generateContent;

    const cards = await provider.generateFlashcards!({
      sourceText: "Fractions source",
      topic: "Fractions",
      count: 2,
      language: "en",
    });

    expect(generateContent).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("[ai-router] flashcards provider=groq failed:"));
    expect(cards[0]).toMatchObject({ aiProvider: "gemini" });
  });

  it("cools down a rate-limited provider instead of repeatedly hitting it", async () => {
    setEnv({
      GEMINI_API_KEY: "test-gemini-key",
      GROQ_API_KEY: "test-groq-key",
      GROQ_MODEL: "groq-test-model",
      AI_PROVIDER_COOLDOWN_MS: "60000",
    });
    const fetchMock = vi.fn(async () => textResponse("429 rate limit", 429));
    globalThis.fetch = fetchMock as typeof fetch;

    const provider = new GeminiProvider();
    const generateContent = vi.fn().mockResolvedValue({
      text: JSON.stringify({ cards: [{ front: "Q1", back: "A1", topic: "Fractions" }] }),
    });
    (provider as unknown as { client: { models: { generateContent: typeof generateContent } } })
      .client.models.generateContent = generateContent;

    const input = { sourceText: "Fractions source", topic: "Fractions", count: 1, language: "en" as const };
    await provider.generateFlashcards!(input);
    await provider.generateFlashcards!(input);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(generateContent).toHaveBeenCalledTimes(2);
  });

  it("retries an external provider without JSON mode when it rejects response_format", async () => {
    setEnv({
      GROQ_API_KEY: "test-groq-key",
      GROQ_MODEL: "groq-test-model",
    });
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(textResponse("response_format json_object is not supported", 400))
      .mockResolvedValueOnce(jsonResponse({ cards: [{ front: "Q1", back: "A1", topic: "Fractions" }] }));
    globalThis.fetch = fetchMock as typeof fetch;

    const provider = new GeminiProvider();
    const cards = await provider.generateFlashcards!({
      sourceText: "Fractions source",
      topic: "Fractions",
      count: 1,
      language: "en",
    });

    expect(cards[0]).toMatchObject({ aiProvider: "groq" });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchBody(fetchMock.mock.calls[0])).toHaveProperty("response_format");
    expect(fetchBody(fetchMock.mock.calls[1])).not.toHaveProperty("response_format");
  });

  it("does not use a vision-only provider for text tasks", () => {
    setEnv({
      OPENROUTER_API_KEY: "test-openrouter-key",
      OPENROUTER_VISION_MODEL: "vision-only-model",
    });

    expect(configuredExternalProviders()).toEqual([
      expect.objectContaining({ name: "openrouter", model: "", visionModel: "vision-only-model" }),
    ]);
  });

  it("routes study-plan generation through Cerebras when Gemini is not configured", async () => {
    setEnv({
      CEREBRAS_API_KEY: "test-cerebras-key",
      CEREBRAS_MODEL: "cerebras-test-model",
    });

    const start = dateOnly(new Date());
    const addDays = (days: number) => {
      const date = new Date(`${start}T12:00:00.000Z`);
      date.setUTCDate(date.getUTCDate() + days);
      return date.toISOString().slice(0, 10);
    };
    const examDate = new Date(`${addDays(3)}T12:00:00.000Z`);
    const fetchMock = vi.fn(async (_url: string | URL | Request, _init?: RequestInit) => jsonResponse({
      title: "Fractions plan",
      preparationStartDate: start,
      examDate: addDays(3),
      sessions: [
        {
          date: start,
          title: "Common denominators",
          topic: "Fractions",
          objectives: ["Add unlike fractions"],
          durationMinutes: 60,
          sessionType: "LEARNING",
          instructions: "Practise LCD",
          activities: ["Worked examples"],
        },
        {
          date: addDays(1),
          title: "Fractions revision",
          topic: "Fractions",
          objectives: ["Avoid adding denominators"],
          durationMinutes: 60,
          sessionType: "REVISION",
          instructions: "Mixed practice",
          activities: ["Timed questions"],
        },
      ],
    }));
    globalThis.fetch = fetchMock as typeof fetch;

    const plan = await generateStudyPlan({
      subjectName: "Mathematics",
      examDate,
      topics: ["Fractions"],
      dailyHours: 2,
      memoryContext: "Student briefing: adds denominators directly.",
    });

    expect(plan).toMatchObject({ aiProvider: "cerebras", aiModel: "cerebras-test-model" });
    expect(JSON.stringify(fetchBody(fetchMock.mock.calls[0]))).toContain("adds denominators directly");
  });
});
