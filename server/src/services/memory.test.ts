import { afterEach, describe, expect, it, vi } from "vitest";
import type { Geniffy, Memory } from "geniffy";
import {
  _setGeniffyClientForTest,
  add_ai_memory,
  batch_space_for,
  forget,
  recall,
  recall_ai_context,
  recall_batch_context,
  remember,
  parseMemoryProvenance,
  space_for,
  stripBriefingPromptHeader,
  upload_batch_material,
} from "./memory.js";

function makeAsyncGenerator(items: Memory[]) {
  return async function* () {
    for (const item of items) {
      yield item;
    }
  };
}

describe("memory service (Geniffy wrapper)", () => {
  afterEach(() => {
    _setGeniffyClientForTest(null);
  });

  it("derives isolated student and batch spaces", () => {
    const spaceSpy = vi.fn().mockReturnValue({});
    _setGeniffyClientForTest({ space: spaceSpy } as unknown as Geniffy);

    space_for("aarav_1");
    batch_space_for("ps03_demo");

    expect(spaceSpy).toHaveBeenNthCalledWith(1, "student_aarav_1");
    expect(spaceSpy).toHaveBeenNthCalledWith(2, "batch_ps03_demo");
  });

  it("parses explicit attempt and mastery provenance without inventing links", () => {
    expect(parseMemoryProvenance(
      "AttemptId: att_1 | GeneratedQuestionId: q_1 | MisconceptionRecordId: mis_1 | MasteryEventId: event_1 | CorrectionId: corr_1"
    )).toEqual({
      attemptId: "att_1",
      generatedQuestionId: "q_1",
      misconceptionRecordId: "mis_1",
      masteryEventId: "event_1",
      correctionId: "corr_1",
      linked: true,
    });
    expect(parseMemoryProvenance("Historical note without identifiers").linked).toBe(false);
  });

  it("strips the English prompt-only briefing header before display translation", () => {
    const briefing = `${"[HISTORICAL CONTEXT - This briefing may contain mastered misconceptions. Do not treat as evidence of current active misconceptions. Use activeMisconceptions parameter for authoritative targets.]"}\nStatus: fractions_add_denominators`;
    expect(stripBriefingPromptHeader(briefing)).toBe("Status: fractions_add_denominators");
    expect(stripBriefingPromptHeader("Status: plain briefing")).toBe("Status: plain briefing");
  });

  it("remember() sends { text, saidAt }, waits for source, and resolves integer memory.id via iterate()", async () => {
    const attemptDate = new Date("2026-12-17T06:30:00.000Z");
    const addMock = vi.fn().mockResolvedValue({ id: "src_abc" });
    const waitMock = vi.fn().mockResolvedValue({ id: "src_abc", status: "learned" });
    const iterateMock = vi.fn().mockImplementation(
      makeAsyncGenerator([
        {
          id: 101,
          text: "Unrelated memory",
          kind: "detail",
          status: "current",
          source: { id: "src_other", kind: "note", title: "Other" },
        },
        {
          id: 42,
          text: "Adds denominators directly on 1/2 + 1/3",
          kind: "detail",
          status: "current",
          source: { id: "src_abc", kind: "note", title: "Attempt" },
        },
      ])
    );

    const boundSpace = {
      memories: { add: addMock, iterate: iterateMock },
      sources: { wait: waitMock },
    };
    _setGeniffyClientForTest({
      space: vi.fn().mockReturnValue(boundSpace),
    } as unknown as Geniffy);

    const result = await remember("aarav_1", {
      text: "Student answered 1/2 + 1/3 = 2/5",
      attemptDate,
    });

    expect(addMock).toHaveBeenCalledWith({
      text: "Student answered 1/2 + 1/3 = 2/5",
      saidAt: "2026-12-17T06:30:00.000Z",
    });
    expect(waitMock).toHaveBeenCalledWith("src_abc");
    expect(result).toEqual({
      geniffySourceId: "src_abc",
      geniffyMemoryId: 42,
    });
  });

  it("remember() calls memories.correct() with integer memoryId when mastered", async () => {
    const correctMock = vi.fn().mockResolvedValue({
      id: 42,
      corrected: true,
      source: { id: "src_corr_1" },
    });
    const waitMock = vi.fn().mockResolvedValue({ id: "src_corr_1", status: "learned" });
    const iterateMock = vi.fn().mockImplementation(
      makeAsyncGenerator([
        {
          id: 99,
          text: "Mastered: finds common denominator",
          kind: "detail",
          status: "current",
          source: { id: "src_corr_1", kind: "note", title: "Correction" },
        },
      ])
    );

    const boundSpace = {
      memories: { correct: correctMock, iterate: iterateMock },
      sources: { wait: waitMock },
    };
    _setGeniffyClientForTest({
      space: vi.fn().mockReturnValue(boundSpace),
    } as unknown as Geniffy);

    const result = await remember("aarav_1", {
      text: "Mastered: Student correctly finds common denominators.",
      attemptDate: new Date(),
      isMasteredCorrection: true,
      existingMemoryId: 42,
    });

    expect(correctMock).toHaveBeenCalledWith(
      42,
      "Mastered: Student correctly finds common denominators."
    );
    expect(result).toEqual({
      geniffySourceId: "src_corr_1",
      geniffyMemoryId: 99,
    });
  });

  it("recall() calls briefing() in briefing mode and context() + iterate() in inspect mode", async () => {
    const briefingMock = vi.fn().mockResolvedValue("Briefing: adds denominators");
    const contextMock = vi.fn().mockResolvedValue("Context: adds denominators");
    const iterateMock = vi.fn().mockImplementation(
      makeAsyncGenerator([
        {
          id: 42,
          text: "Adds denominators",
          kind: "detail",
          status: "current",
          source: { id: "src_abc", kind: "note", title: "Attempt" },
        },
      ])
    );

    const boundSpace = {
      briefing: briefingMock,
      context: contextMock,
      memories: { iterate: iterateMock },
    };
    _setGeniffyClientForTest({
      space: vi.fn().mockReturnValue(boundSpace),
    } as unknown as Geniffy);

    const brief = await recall("aarav_1", "Fractions", "briefing");
    expect(briefingMock).toHaveBeenCalledWith({ cue: "Fractions" });
    expect(brief).toBe("Briefing: adds denominators");

    const inspected = await recall("aarav_1", "What do you remember?", "inspect");
    expect(contextMock).toHaveBeenCalledWith("What do you remember?");
    expect(inspected.context).toBe("Context: adds denominators");
    expect(inspected.memories).toHaveLength(1);
    expect(inspected.memories[0].id).toBe(42);
  });

  it("recalls student + batch shared context and writes AI provenance back", async () => {
    const studentSpace = {
      briefing: vi.fn().mockResolvedValue("Adds denominators directly."),
      memories: { add: vi.fn().mockResolvedValue({ id: "src_ai_1" }) },
      sources: { wait: vi.fn().mockResolvedValue({ id: "src_ai_1", status: "learned" }) },
    };
    const batchSpace = {
      context: vi.fn().mockResolvedValue("Class syllabus: use LCD."),
      memories: { add: vi.fn().mockResolvedValue({ id: "src_ai_batch" }) },
      sources: { wait: vi.fn().mockResolvedValue({ id: "src_ai_batch", status: "learned" }) },
    };
    const spaceSpy = vi.fn((name: string) => name.startsWith("batch_") ? batchSpace : studentSpace);
    _setGeniffyClientForTest({ space: spaceSpy } as unknown as Geniffy);

    const context = await recall_ai_context("aarav_1", "batch_1", "Fractions");
    expect(context).toContain("Student briefing:");
    expect(context).toContain("Adds denominators directly.");
    expect(context).toContain("Batch context:");
    expect(context).toContain("Class syllabus: use LCD.");
    expect(studentSpace.briefing).toHaveBeenCalledWith({ cue: "Fractions" });
    expect(batchSpace.context).toHaveBeenCalledWith("Fractions");

    await add_ai_memory("aarav_1", null, "Flashcards generated: Fractions", "Cards: Q1", {
      channel: "flashcards",
      task: "flashcards",
      provider: "groq",
      model: "groq-test-model",
    });
    expect(studentSpace.memories.add).toHaveBeenCalledWith(expect.objectContaining({
      title: "Flashcards generated: Fractions",
      text: expect.stringContaining("AITask: flashcards | AIProvider: groq | AIModel: groq-test-model"),
      labels: expect.objectContaining({ channel: "flashcards", task: "flashcards", provider: "groq", model: "groq-test-model" }),
    }));
    expect(studentSpace.sources.wait).toHaveBeenCalledWith("src_ai_1");
  });

  it("shared AI recall is fail-soft when Geniffy is unavailable", async () => {
    _setGeniffyClientForTest({
      space: vi.fn().mockReturnValue({
        briefing: vi.fn().mockRejectedValue(new Error("Geniffy unavailable")),
        context: vi.fn().mockRejectedValue(new Error("Geniffy unavailable")),
      }),
    } as unknown as Geniffy);

    await expect(recall_ai_context("aarav_1", "batch_1", "Fractions")).resolves.toBe("");
  });

  it("forget() deletes single integer memoryId or calls forgetSpace() for Forget me", async () => {
    const deleteMock = vi.fn().mockResolvedValue(undefined);
    const forgetSpaceMock = vi.fn().mockResolvedValue(undefined);

    _setGeniffyClientForTest({
      space: vi.fn().mockReturnValue({ memories: { delete: deleteMock } }),
      forgetSpace: forgetSpaceMock,
    } as unknown as Geniffy);

    await forget("aarav_1", { memoryId: 42 });
    expect(deleteMock).toHaveBeenCalledWith(42);

    await forget("aarav_1");
    expect(forgetSpaceMock).toHaveBeenCalledWith("student_aarav_1");
  });

  it("batch helpers upload material via addFile() and recall context", async () => {
    const addFileMock = vi.fn().mockResolvedValue({ id: "src_batch_1" });
    const waitMock = vi.fn().mockResolvedValue({ id: "src_batch_1", status: "learned" });
    const contextMock = vi.fn().mockResolvedValue("Use LCD to add fractions.");

    _setGeniffyClientForTest({
      space: vi.fn().mockReturnValue({
        memories: { addFile: addFileMock },
        sources: { wait: waitMock },
        context: contextMock,
      }),
    } as unknown as Geniffy);

    const bytes = new Uint8Array([1, 2, 3]);
    const uploaded = await upload_batch_material("ps03_demo", bytes, "fractions.pdf");
    expect(addFileMock).toHaveBeenCalledWith(bytes, { filename: "fractions.pdf" });
    expect(waitMock).toHaveBeenCalledWith("src_batch_1");
    expect(uploaded).toEqual({ geniffySourceId: "src_batch_1" });

    const ctx = await recall_batch_context("ps03_demo", "How to add fractions?");
    expect(contextMock).toHaveBeenCalledWith("How to add fractions?");
    expect(ctx).toBe("Use LCD to add fractions.");
  });

  it("remember(knownNew) skips the dedup iterate scan on the first try only", async () => {
    const addMock = vi.fn().mockResolvedValue({ id: "src_new" });
    const waitMock = vi.fn().mockResolvedValue({ id: "src_new", status: "learned" });
    const iterateMock = vi.fn().mockImplementation(
      makeAsyncGenerator([
        { id: 42, text: "AttemptId: att_new", kind: "detail", status: "current", source: { id: "src_new", kind: "note", title: "Attempt" } },
      ])
    );
    _setGeniffyClientForTest({
      space: vi.fn().mockReturnValue({ memories: { add: addMock, iterate: iterateMock }, sources: { wait: waitMock } }),
    } as unknown as Geniffy);

    const result = await remember("aarav_1", {
      text: "AttemptId: att_new", attemptDate: new Date(), attemptId: "att_new", knownNew: true,
    });
    expect(result.geniffyMemoryId).toBe(42);
    // Only the post-write resolve scan; no pre-write dedup scan.
    expect(iterateMock).toHaveBeenCalledTimes(1);

    iterateMock.mockClear();
    await remember("aarav_1", {
      text: "AttemptId: att_new", attemptDate: new Date(), attemptId: "att_new",
    });
    // Without knownNew the dedup scan finds the existing memory and the
    // duplicate add is avoided entirely.
    expect(iterateMock).toHaveBeenCalledTimes(1);
    expect(addMock).toHaveBeenCalledTimes(1);
  });
});
