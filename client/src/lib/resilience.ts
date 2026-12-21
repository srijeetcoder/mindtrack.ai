// Guards against the "blank gradient" page after a tab sits inactive:
// a deploy replaces hashed lazy chunks, so a long-lived tab that later
// navigates can request a chunk that no longer exists. Reloading once
// fetches the fresh index.html + chunks. The sessionStorage timestamp
// prevents a reload loop if the new build is genuinely broken.

const RELOAD_GUARD_KEY = "mindtrack_chunk_reload_at";
const RELOAD_GUARD_WINDOW_MS = 60_000;

export function isChunkLoadError(error: unknown): boolean {
  const message = error instanceof Error ? `${error.name} ${error.message}` : String(error ?? "");
  return /ChunkLoadError|Loading chunk|Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module/i.test(
    message,
  );
}

/** Reload once (per guard window) if this looks like a stale-chunk failure. */
export function reloadOnceForChunkError(error: unknown): boolean {
  if (!isChunkLoadError(error) || typeof window === "undefined") return false;
  try {
    const last = Number(window.sessionStorage.getItem(RELOAD_GUARD_KEY) ?? 0);
    if (Date.now() - last < RELOAD_GUARD_WINDOW_MS) return false;
    window.sessionStorage.setItem(RELOAD_GUARD_KEY, String(Date.now()));
  } catch {
    // Storage unavailable: still reload — a stale chunk never recovers alone.
  }
  window.location.reload();
  return true;
}

/** Catch chunk failures that escape React (preload links, stray imports). */
export function installChunkReloadGuard(): void {
  if (typeof window === "undefined") return;
  window.addEventListener("error", (event) => {
    reloadOnceForChunkError(event.error ?? event.message);
  });
  window.addEventListener("unhandledrejection", (event) => {
    reloadOnceForChunkError(event.reason);
  });
  // Vite emits this when a preloaded chunk 404s after a deploy.
  window.addEventListener("vite:preloadError", (event) => {
    event.preventDefault();
    reloadOnceForChunkError(new Error("Failed to fetch dynamically imported module"));
  });
}
