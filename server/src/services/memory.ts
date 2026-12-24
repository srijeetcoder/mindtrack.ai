import { Geniffy, type Memory } from "geniffy";
import { withDeadline, withRetry } from "../lib/retry.js";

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

export async function collectMemories(mem: Geniffy): Promise<Memory[]> {
  return withRetry(async () => {
    const out: Memory[] = [];
    for await (const memory of mem.memories.iterate()) out.push(memory);
    return out;
  }, { label: "geniffy-iterate" });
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
    return withRetry(() => mem.briefing({ cue: topicOrQuestion }), { label: "geniffy-briefing" });
  }
  const context = await withRetry(() => mem.context(topicOrQuestion), { label: "geniffy-context" });
  const memories = await collectMemories(mem);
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
  const rawBriefing = await withRetry(() => mem.briefing({ cue: topic }), { label: "geniffy-briefing" });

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
  /**
   * CP25: caller guarantees this attemptId was just created and cannot
   * already exist in Geniffy, so the first try may skip the full
   * memories-iterate dedup scan (O(all memories) on every submit).
   * Retries still dedup-check, preserving lost-response idempotency.
   */
  knownNew?: boolean;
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
  for (const memory of await collectMemories(mem)) {
    if (memory.source?.id === sourceId) return memory.id;
  }
  return null;
}

async function findExistingAttemptMemory(
  mem: Geniffy,
  attemptId: string
): Promise<{ sourceId: string; memoryId: number } | null> {
  for (const memory of await collectMemories(mem)) {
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
  // Retry only when a dedup marker exists, so a lost response after a
  // successful add/correct is recovered by the marker search on the next
  // attempt instead of creating a duplicate memory.
  const dedupable = Boolean(payload.attemptId || payload.correctionId || payload.isMasteredCorrection);
  if (!dedupable) return rememberOnce(studentId, payload);
  return withRetry(
    (attempt) => rememberOnce(studentId, payload, attempt === 1 && Boolean(payload.knownNew)),
    { label: "geniffy-remember" },
  );
}

async function rememberOnce(
  studentId: string,
  payload: RememberPayload,
  skipDedupScan = false
): Promise<RememberResult> {
  const mem = space_for(studentId);

  // Deduplication for ordinary memories by attemptId
  if (payload.attemptId && !skipDedupScan) {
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
    await withRetry(() => mem.sources.wait(correctionResult.source.id), { label: "geniffy-wait" });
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
  await withRetry(() => mem.sources.wait(source.id), { label: "geniffy-wait" });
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
  for (const memory of await collectMemories(mem)) {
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
    await withRetry(() => mem.memories.delete(options.memoryId!), { label: "geniffy-delete" });
    return;
  }

  await withRetry(() => getClient().forgetSpace(`student_${studentId}`), { label: "geniffy-forget" });
}

export async function upload_batch_material(
  batchId: string,
  fileBytes: Uint8Array,
  filename: string
): Promise<{ geniffySourceId: string }> {
  const batchMem = batch_space_for(batchId);
  const source = await batchMem.memories.addFile(fileBytes, { filename });
  await withRetry(() => batchMem.sources.wait(source.id), { label: "geniffy-wait" });
  return { geniffySourceId: source.id };
}

export async function add_batch_material_text(
  batchId: string,
  title: string,
  content: string
): Promise<{ geniffySourceId: string }> {
  const batchMem = batch_space_for(batchId);
  const source = await batchMem.memories.add({
    text: `Batch syllabus material: ${title}\n\n${content}`,
    title,
    labels: { channel: "batch-syllabus" },
  });
  await withRetry(() => batchMem.sources.wait(source.id), { label: "geniffy-wait" });
  return { geniffySourceId: source.id };
}

export async function delete_batch_material_source(
  batchId: string,
  geniffySourceId: string
): Promise<void> {
  const batchMem = batch_space_for(batchId);
  await withRetry(() => batchMem.sources.delete(geniffySourceId), { label: "geniffy-delete" });
}

export async function recall_batch_context(
  batchId: string,
  questionOrTopic: string
): Promise<string> {
  const batchMem = batch_space_for(batchId);
  return withRetry(() => batchMem.context(questionOrTopic), { label: "geniffy-context" });
}

export interface AIMemoryMetadata {
  task?: string;
  provider?: string;
  model?: string;
  channel?: string;
}

/**
 * CP31 shared-memory recall for model workers. Student briefing and batch
 * curriculum context are fetched in parallel with a short deadline; a slow
 * or unavailable Geniffy call returns empty context instead of blocking the
 * AI task. The database remains authoritative for current mastery state.
 */
export async function recall_ai_context(
  ownerId: string,
  batchId: string | null,
  cue: string,
): Promise<string> {
  const configured = Number(process.env.AI_MEMORY_RECALL_DEADLINE_MS ?? 2500);
  const deadline = Number.isFinite(configured) && configured > 0 ? configured : 2500;
  const [studentBriefing, batchContext] = await Promise.all([
    withDeadline(recallBriefingAsContext(ownerId, cue).catch(() => ""), deadline, ""),
    batchId ? withDeadline(recall_batch_context(batchId, cue).catch(() => ""), deadline, "") : Promise.resolve(""),
  ]);
  return [
    studentBriefing.trim() ? `Student briefing:\n${studentBriefing.trim()}` : "",
    batchContext.trim() ? `Batch context:\n${batchContext.trim()}` : "",
  ].filter(Boolean).join("\n\n");
}

/** Write a validated AI-worker outcome back to the shared Geniffy space. */
export async function add_ai_memory(
  ownerId: string,
  batchId: string | null,
  title: string,
  text: string,
  metadata: AIMemoryMetadata = {},
): Promise<void> {
  const mem = batchId ? batch_space_for(batchId) : space_for(ownerId);
  const provenance = [
    metadata.task ? `AITask: ${metadata.task}` : "",
    metadata.provider ? `AIProvider: ${metadata.provider}` : "",
    metadata.model ? `AIModel: ${metadata.model}` : "",
  ].filter(Boolean).join(" | ");
  const source = await mem.memories.add({
    text: `${title}\n\n${text}${provenance ? `\n\n${provenance}` : ""}`,
    title,
    labels: {
      channel: metadata.channel ?? "ai-worker",
      ...(metadata.task ? { task: metadata.task } : {}),
      ...(metadata.provider ? { provider: metadata.provider } : {}),
      ...(metadata.model ? { model: metadata.model } : {}),
    },
  });
  await withRetry(() => mem.sources.wait(source.id), { label: "geniffy-wait" });
}

export async function add_note_memory(
  ownerId: string,
  batchId: string | null,
  title: string,
  text: string,
  metadata: AIMemoryMetadata = {},
): Promise<void> {
  await add_ai_memory(ownerId, batchId, `Study notes analysis: ${title}`, text, {
    channel: "notes-analysis",
    task: metadata.task ?? "notes_text",
    provider: metadata.provider,
    model: metadata.model,
  });
}
