import { describe, expect, it } from "vitest";
// Client poller is framework-free; test the exact shipped scheduler.
// @ts-ignore cross-package test import (outside server rootDir)
import { createPoller } from "../../../client/src/lib/polling.js";

function harness() {
  let now = 0;
  const timers = new Map<number, { fn: () => void; at: number }>();
  let nextId = 1;
  return {
    now: () => now,
    setTimer: (fn: () => void, ms: number) => {
      const id = nextId++;
      timers.set(id, { fn, at: now + ms });
      return id;
    },
    clearTimer: (id: number) => { timers.delete(id); },
    async advance(ms: number) {
      const target = now + ms;
      for (;;) {
        const due = [...timers.entries()].filter(([, t]) => t.at <= target)
          .sort((a, b) => a[1].at - b[1].at)[0];
        if (!due) break;
        timers.delete(due[0]);
        now = due[1].at;
        due[1].fn();
        await Promise.resolve();
        await Promise.resolve();
      }
      now = target;
      await Promise.resolve();
    },
  };
}

describe("CP23 live message poller", () => {
  it("tick fetches and applies a newly arrived message both directions", async () => {
    const h = harness();
    const inbox: string[] = [];
    let serverMessages = ["old"];
    const poller = createPoller(async () => {
      inbox.splice(0, inbox.length, ...serverMessages);
    }, { intervalMs: 1500, isHidden: () => false, ...h });
    poller.start();
    await h.advance(1500);
    expect(inbox).toEqual(["old"]);
    serverMessages = ["old", "sd"]; // teacher -> student arrives
    await h.advance(1500);
    expect(inbox).toEqual(["old", "sd"]);
    serverMessages = ["old", "sd", "fd"]; // student -> teacher arrives
    await h.advance(1500);
    expect(inbox).toEqual(["old", "sd", "fd"]);
    poller.stop();
  });

  it("a wedged run does not block later polls forever", async () => {
    const h = harness();
    let calls = 0;
    const poller = createPoller(async () => {
      calls += 1;
      if (calls === 1) await new Promise(() => undefined); // hung request
    }, { intervalMs: 1500, staleMs: 4500, isHidden: () => false, ...h });
    poller.start();
    await h.advance(1500);
    expect(calls).toBe(1);
    await h.advance(3000); // fresh overlap skipped
    expect(calls).toBe(1);
    await h.advance(3000); // stale: fresh run starts despite hung first
    expect(calls).toBeGreaterThanOrEqual(2);
    poller.stop();
  });

  it("trigger refreshes immediately on focus; hidden tab defers", async () => {
    const h = harness();
    let calls = 0;
    let hidden = false;
    const poller = createPoller(async () => { calls += 1; },
      { intervalMs: 1500, isHidden: () => hidden, ...h });
    poller.start();
    poller.trigger();
    await Promise.resolve();
    expect(calls).toBe(1);
    hidden = true;
    await h.advance(5000);
    expect(calls).toBe(1);
    hidden = false;
    poller.trigger();
    await Promise.resolve();
    expect(calls).toBe(2);
    poller.stop();
  });
});
