import { Geniffy, type Memory } from "geniffy";

let geniffyClient: Geniffy | null = null;

function getClient(): Geniffy {
  if (!geniffyClient) {
    geniffyClient = new Geniffy();
  }
  return geniffyClient;
}

export function _setGeniffyClientForTest(client: Geniffy | null): void {
  geniffyClient = client;
}

export function space_for(studentId: string): Geniffy {
  if (!studentId.trim()) {
    throw new Error("studentId is required to bind a Geniffy student space");
  }
  return getClient().space(`student_${studentId}`);
}

export function batch_space_for(batchId: string): Geniffy {
  if (!batchId.trim()) {
    throw new Error("batchId is required to bind a Geniffy batch space");
  }
  return getClient().space(`batch_${batchId}`);
}

export interface RecallInspectResult {
  context: string;
  memories: Memory[];
}

export interface MemoryProvenance {
  attemptId: string | null;
  generatedQuestionId: string | null;
  misconceptionRecordId: string | null;
  masteryEventId: string | null;
  correctionId: string | null;
  linked: boolean;
}

export function parseMemoryProvenance(text: string): MemoryProvenance {
  const value = (label: string): string | null => {
    const match = text.match(new RegExp(`${label}:\\s*([^|\\n]+)`));
    return match?.[1]?.trim() || null;
  };
  const attemptId = value("AttemptId");
  const generatedQuestionId = value("GeneratedQuestionId");
  const misconceptionRecordId = value("MisconceptionRecordId");
  const masteryEventId = value("MasteryEventId");
  const correctionId = value("CorrectionId");
  return {
    attemptId,
    generatedQuestionId,
    misconceptionRecordId,
    masteryEventId,
    correctionId,
    linked: Boolean(attemptId || masteryEventId),
  };
}

export async function recall(
  studentId: string,
  topicOrQuestion: string,
  mode: "briefing"
): Promise<string>;
export async function recall(
  studentId: string,
  topicOrQuestion: string,
  mode: "inspect"
): Promise<RecallInspectResult>;
export async function recall(
  studentId: string,
  topicOrQuestion: string,
  mode: "briefing" | "inspect" = "briefing"
): Promise<string | RecallInspectResult> {
  const mem = space_for(studentId);

  if (mode === "briefing") {
    return mem.briefing({ cue: topicOrQuestion });
  }

  const context = await mem.context(topicOrQuestion);
  const memories: Memory[] = [];
  for await (const memory of mem.memories.iterate()) {
    memories.push(memory);
  }
  return { context, memories };
}

/**
 * Retrieves the student briefing and returns it with a clear label
 * indicating it is historical context. The authoritative active misconceptions
 * are passed separately as a structured list to the AI.
 */
const HISTORICAL_BRIEFING_HEADER = "[HISTORICAL CONTEXT - This briefing may contain mastered misconceptions. Do not treat as evidence of current active misconceptions. Use activeMisconceptions parameter for authoritative targets.]";

export function stripBriefingPromptHeader(briefing: string): string {
  if (!briefing.startsWith(HISTORICAL_BRIEFING_HEADER)) return briefing;
  return briefing.slice(HISTORICAL_BRIEFING_HEADER.length).replace(/^\r?\n/, "");
}

export async function recallBriefingAsContext(
  studentId: string,
  topic: string
): Promise<string> {
  const mem = space_for(studentId);
  const rawBriefing = await mem.briefing({ cue: topic });

  if (!rawBriefing) {
    return rawBriefing;
  }

  // Label the briefing as historical context so the AI doesn't treat
  // it as evidence of currently active misconceptions.
  // The authoritative list of active misconceptions comes from SQLite
  // and is passed separately via activeMisconceptions parameter.
  return `${HISTORICAL_BRIEFING_HEADER}\n${rawBriefing}`;
}

export interface RememberPayload {
  text: string;
  attemptDate: Date;
  existingMemoryId?: number | null;
  isMasteredCorrection?: boolean;
  attemptId?: string; // For deduplication of ordinary memories
  correctionId?: string; // For deduplication of mastery corrections
}

export interface RememberResult {
  geniffySourceId: string;
  geniffyMemoryId: number | null;
  isDuplicate?: boolean;
  correctionId?: string; // The correctionId that was used (or null if new)
}

async function resolveMemoryIdForSource(
  mem: Geniffy,
  sourceId: string
): Promise<number | null> {
  for await (const memory of mem.memories.iterate()) {
    if (memory.source?.id === sourceId) {
      return memory.id;
    }
  }
  return null;
}

async function findExistingAttemptMemory(
  mem: Geniffy,
  attemptId: string
): Promise<{ sourceId: string; memoryId: number } | null> {
  for await (const memory of mem.memories.iterate()) {
    if (memory.text?.includes(`AttemptId: ${attemptId}`)) {
      return {
        sourceId: memory.source?.id ?? "",
        memoryId: memory.id,
      };
    }
  }
  return null;
}

export async function remember(
  studentId: string,
  payload: RememberPayload
): Promise<RememberResult> {
  const mem = space_for(studentId);

  // Deduplication for ordinary memories by attemptId
  if (payload.attemptId) {
    const existing = await findExistingAttemptMemory(mem, payload.attemptId);
    if (existing) {
      return {
        geniffySourceId: existing.sourceId,
        geniffyMemoryId: existing.memoryId,
        isDuplicate: true,
      };
    }
  }

  // Deduplication for mastery corrections by correctionId
  if (payload.isMasteredCorrection && payload.correctionId) {
    // Check if a correction with this ID already exists by looking for
    // a memory whose text contains the correctionId marker
    const existing = await findExistingCorrectionMemory(mem, payload.correctionId);
    if (existing) {
      return {
        geniffySourceId: existing.sourceId,
        geniffyMemoryId: existing.memoryId,
        correctionId: existing.correctionId,
      };
    }
  }

  if (payload.isMasteredCorrection) {
    if (payload.existingMemoryId == null) {
      throw new Error(
        "existingMemoryId (integer) is required to call memories.correct()"
      );
    }
    const correctionResult = await mem.memories.correct(
      payload.existingMemoryId,
      payload.text
    );
    await mem.sources.wait(correctionResult.source.id);
    const updatedMemoryId = await resolveMemoryIdForSource(
      mem,
      correctionResult.source.id
    );
    // Return the correctionId for idempotency tracking
    return {
      geniffySourceId: correctionResult.source.id,
      geniffyMemoryId: updatedMemoryId ?? correctionResult.id,
      correctionId: payload.correctionId,
    };
  }

  const source = await mem.memories.add({
    text: payload.text,
    saidAt: payload.attemptDate.toISOString(),
  });
  await mem.sources.wait(source.id);
  const geniffyMemoryId = await resolveMemoryIdForSource(mem, source.id);

  return {
    geniffySourceId: source.id,
    geniffyMemoryId,
  };
}

/**
 * Finds an existing correction memory by its correctionId marker.
 * Correction memories have text containing "CorrectionId: <id>"
 */
async function findExistingCorrectionMemory(
  mem: Geniffy,
  correctionId: string
): Promise<{ sourceId: string; memoryId: number; correctionId: string } | null> {
  for await (const memory of mem.memories.iterate()) {
    if (memory.text?.includes(`CorrectionId: ${correctionId}`)) {
      return {
        sourceId: memory.source?.id ?? "",
        memoryId: memory.id,
        correctionId,
      };
    }
  }
  return null;
}

export async function forget(
  studentId: string,
  options?: { memoryId?: number }
): Promise<void> {
  if (options?.memoryId !== undefined) {
    const mem = space_for(studentId);
    await mem.memories.delete(options.memoryId);
    return;
  }

  await getClient().forgetSpace(`student_${studentId}`);
}

export async function upload_batch_material(
  batchId: string,
  fileBytes: Uint8Array,
  filename: string
): Promise<{ geniffySourceId: string }> {
  const batchMem = batch_space_for(batchId);
  const source = await batchMem.memories.addFile(fileBytes, { filename });
  await batchMem.sources.wait(source.id);
  return { geniffySourceId: source.id };
}

export async function recall_batch_context(
  batchId: string,
  questionOrTopic: string
): Promise<string> {
  const batchMem = batch_space_for(batchId);
  return batchMem.context(questionOrTopic);
}
