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
 * Retrieves a filtered briefing that cross-references Geniffy memories
 * against SQLite misconception status. Marks MASTERED misconceptions as historical.
 */
export async function recallFilteredBriefing(
  studentId: string,
  topic: string,
  activeMisconceptionKeys: Set<string>
): Promise<string> {
  const mem = space_for(studentId);
  const rawBriefing = await mem.briefing({ cue: topic });

  if (!rawBriefing) {
    return rawBriefing;
  }

  // Extract potential misconception keys from briefing
  // Keys follow pattern: word_word_suffix (underscore-separated, may end with number)
  // Use a more specific pattern to match full keys like "algebra_sign_errors_123"
  const keyPattern = /\b([a-z]+(?:_[a-z]+)+(?:_[0-9]+)?)\b/g;
  const foundKeys: string[] = [];
  let match;
  while ((match = keyPattern.exec(rawBriefing)) !== null) {
    foundKeys.push(match[1]);
  }

  // Mark MASTERED keys (not in active set) as historical
  let filtered = rawBriefing;
  for (const key of new Set(foundKeys)) {
    if (!activeMisconceptionKeys.has(key)) {
      const escapedKey = key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const regex = new RegExp(`\\b(${escapedKey})\\b`, "gi");
      filtered = filtered.replace(regex, "[HISTORICAL] $1");
    }
  }
  return filtered;
}

export interface RememberPayload {
  text: string;
  attemptDate: Date;
  existingMemoryId?: number | null;
  isMasteredCorrection?: boolean;
  attemptId?: string;
}

export interface RememberResult {
  geniffySourceId: string;
  geniffyMemoryId: number | null;
  isDuplicate?: boolean;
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

  // Deduplication: check if we already have a memory for this attempt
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
    return {
      geniffySourceId: correctionResult.source.id,
      geniffyMemoryId: updatedMemoryId ?? correctionResult.id,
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
