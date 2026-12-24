import { describe, expect, it } from "vitest";
import { publishBatchMessage, subscribeBatchEvents, type BatchMessageEvent } from "./batchEvents.js";

const msg = (over: Partial<BatchMessageEvent> = {}): BatchMessageEvent => ({
  id: "m1", batchId: "b1", body: "hi", createdAt: new Date(), readAt: null,
  sender: { id: "teacher1", name: "T", role: "TEACHER" },
  recipient: { id: "student1", name: "S", role: "STUDENT" },
  ...over,
});

describe("batchEvents (CP24 SSE push)", () => {
  it("delivers to teacher and recipient student, not other students", () => {
    const got: string[] = [];
    const offs = [
      subscribeBatchEvents("b1", "teacher1", "TEACHER", (m) => got.push(`teacher:${m.id}`)),
      subscribeBatchEvents("b1", "student1", "STUDENT", (m) => got.push(`s1:${m.id}`)),
      subscribeBatchEvents("b1", "student2", "STUDENT", (m) => got.push(`s2:${m.id}`)),
      subscribeBatchEvents("b2", "student1", "STUDENT", (m) => got.push(`other-batch:${m.id}`)),
    ];
    publishBatchMessage(msg());
    publishBatchMessage(msg({ id: "m2", recipient: null })); // announcement: all in batch
    offs.forEach((off) => off());
    publishBatchMessage(msg({ id: "m3" })); // after unsubscribe: nobody
    expect(got).toEqual(["teacher:m1", "s1:m1", "teacher:m2", "s1:m2", "s2:m2"]);
  });
});
