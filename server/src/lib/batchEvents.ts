// CP24: server push for live batch messaging. Polling alone proved fragile
// in real side-by-side windows (timer throttling / wedged requests meant
// messages only appeared after a manual refresh). SSE delivers instantly;
// the client keeps polling as a fallback if the stream drops.
export interface BatchMessageEvent {
  id: string;
  batchId: string;
  body: string;
  createdAt: Date | string;
  readAt: Date | string | null;
  sender: { id: string; name: string; role: string };
  recipient: { id: string; name: string; role: string } | null;
}

interface Subscriber {
  userId: string;
  role: string;
  send: (message: BatchMessageEvent) => void;
}

const subscribers = new Map<string, Set<Subscriber>>();

export function subscribeBatchEvents(
  batchId: string,
  userId: string,
  role: string,
  send: Subscriber["send"],
): () => void {
  const sub: Subscriber = { userId, role, send };
  const set = subscribers.get(batchId) ?? new Set();
  set.add(sub);
  subscribers.set(batchId, set);
  return () => {
    set.delete(sub);
    if (set.size === 0) subscribers.delete(batchId);
  };
}

/** Students only receive announcements + their own thread; teacher all. */
export function canReceiveBatchMessage(
  sub: { userId: string; role: string },
  message: BatchMessageEvent,
): boolean {
  if (sub.role === "TEACHER") return true;
  return (
    message.recipient === null ||
    message.sender.id === sub.userId ||
    message.recipient.id === sub.userId
  );
}

export function publishBatchMessage(message: BatchMessageEvent): void {
  const set = subscribers.get(message.batchId);
  if (!set) return;
  for (const sub of set) {
    if (!canReceiveBatchMessage(sub, message)) continue;
    try {
      sub.send(message);
    } catch {
      // Dead socket; its close handler unsubscribes.
    }
  }
}

import type { Request, Response } from "express";

/** Stream batch message events as Server-Sent Events until disconnect. */
export function streamBatchEvents(req: Request, res: Response, batchId: string): void {
  res.writeHead(200, {
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-cache, no-transform",
    Connection: "keep-alive",
    "X-Accel-Buffering": "no",
  });
  res.write(": connected\n\n");
  const unsubscribe = subscribeBatchEvents(batchId, req.user!.id, req.user!.role, (message) => {
    res.write(`event: message\ndata: ${JSON.stringify({ message })}\n\n`);
  });
  const heartbeat = setInterval(() => res.write(": ping\n\n"), 20_000);
  req.on("close", () => {
    clearInterval(heartbeat);
    unsubscribe();
  });
}
