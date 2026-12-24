export interface PollerOptions {
  intervalMs: number;
  /** A run older than this is treated as wedged; a fresh run may start. */
  staleMs?: number;
  isHidden?: () => boolean;
  now?: () => number;
  setTimer?: (fn: () => void, ms: number) => number;
  clearTimer?: (id: number) => void;
  onError?: (err: unknown) => void;
}

/**
 * CP23: schedule the next tick when a run *starts*, not when it finishes.
 * The old scheduler awaited the whole refresh (Promise.allSettled over
 * 4-5 calls, several without timeouts) before scheduling again, so one
 * hung request wedged live messaging forever with no error shown.
 * Overlapping runs are skipped while fresh, but a wedged run older than
 * staleMs no longer blocks polling; callers guard application order with
 * a generation counter so a late stale response cannot overwrite newer data.
 */
export function createPoller(fn: () => Promise<void>, opts: PollerOptions) {
  const staleMs = opts.staleMs ?? Math.max(opts.intervalMs * 3, 8000);
  const isHidden = opts.isHidden ?? (() => typeof document !== "undefined" && document.hidden);
  const now = opts.now ?? (() => Date.now());
  const setTimer = opts.setTimer ?? ((f, ms) => window.setTimeout(f, ms));
  const clearTimer = opts.clearTimer ?? ((id) => window.clearTimeout(id));
  let stopped = true;
  let timer: number | undefined;
  let runningSince: number | null = null;
  let generation = 0;

  const schedule = (ms: number) => {
    if (stopped) return;
    if (timer !== undefined) clearTimer(timer);
    timer = setTimer(() => void tick(), ms);
  };

  const tick = async (): Promise<void> => {
    if (stopped) return;
    if (isHidden()) { schedule(1000); return; }
    if (runningSince !== null && now() - runningSince < staleMs) {
      schedule(opts.intervalMs);
      return;
    }
    const gen = ++generation;
    runningSince = now();
    schedule(opts.intervalMs);
    try {
      await fn();
    } catch (err) {
      opts.onError?.(err);
    } finally {
      if (gen === generation) runningSince = null;
    }
  };

  return {
    start() {
      if (!stopped) return;
      stopped = false;
      schedule(opts.intervalMs);
    },
    stop() {
      stopped = true;
      if (timer !== undefined) clearTimer(timer);
      timer = undefined;
    },
    /** Immediate refresh (focus/visibility return, after sending). */
    trigger() {
      if (stopped || isHidden()) return;
      if (runningSince !== null && now() - runningSince < staleMs) return;
      if (timer !== undefined) clearTimer(timer);
      void tick();
    },
    get generation() { return generation; },
  };
}
