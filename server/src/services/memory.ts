import { Geniffy, type Memory } from "geniffy";

let geniffyClient: Geniffy | null = null;

function getClient(): Geniffy {
  if (!geniffyClient) {
    geniffyClient = new Geniffy();
  }
  return geniffyClient;
}

/**
 * Allows injecting a mock Geniffy client in unit tests.
 * @internal
 */
export function _setGeniffyClientForTest(client: Geniffy | null): void {
  geniffyClient = client;
}

/**
 * Derives an isolated Geniffy space for an authenticated student.
 * Never accepts a client-supplied space name.
 */
export function space_for(studentId: string): Geniffy {
  if (!studentId.trim()) {
    throw new Error("studentId is required to bind a Geniffy student space");
  }
  return getClient().space(`student_${studentId}`);
}

/**
 * Derives the shared Geniffy space for a batch (syllabus & notes).
 */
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

/**
 * Retrieves student memories before generating a lesson/question ("briefing")
 * or for the "What do you remember?" inspector ("inspect").
 */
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

export interface RememberPayload {
  text: string;
  attemptDate: Date;
  existingMemoryId?: number | null;
  isMasteredCorrection?: boolean;
}

export interface RememberResult {
  geniffySourceId: string;
  geniffyMemoryId: number | null;
}

/**
 * Resolves the extracted integer Memory.id for a given Source.id
 * by iterating through the space's memories.
 */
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

/**
 * Saves an attempt/misconception into the student's Geniffy space with `saidAt`,
 * or marks an existing misconception memory as corrected once mastered.
 */
export async function remember(
  studentId: string,
  payload: RememberPayload
): Promise<RememberResult> {
  const mem = space_for(studentId);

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

/**
 * Deletes a single memory by integer ID, or erases the student's entire
 * Geniffy space ("Forget me") when no memoryId is provided.
 */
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

/**
 * Uploads syllabus/notes once into the shared batch Geniffy space.
 */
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

/**
 * Retrieves curriculum context from the shared batch Geniffy space.
 */
export async function recall_batch_context(
  batchId: string,
  questionOrTopic: string
): Promise<string> {
  const batchMem = batch_space_for(batchId);
  return batchMem.context(questionOrTopic);
}
