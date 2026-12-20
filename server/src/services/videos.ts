export interface VideoSuggestion {
  videoId: string;
  title: string;
  channel: string;
  duration: string | null;
  thumbnailUrl: string;
  url: string;
}

const CACHE_TTL_MS = 60 * 60 * 1000;
const CACHE_MAX = 100;
const FETCH_TIMEOUT_MS = 5000;
const cache = new Map<string, { at: number; videos: VideoSuggestion[] }>();

type FetchFn = typeof fetch;
let fetchFn: FetchFn = (...args) => fetch(...args);
export function _setVideoFetchForTest(fn: FetchFn | null) {
  fetchFn = fn ?? ((...args) => fetch(...args));
  cache.clear();
}

function textOf(node: unknown): string {
  if (!node || typeof node !== "object") return "";
  const n = node as { simpleText?: string; runs?: Array<{ text?: string }> };
  if (typeof n.simpleText === "string") return n.simpleText;
  if (Array.isArray(n.runs)) return n.runs.map((r) => r.text ?? "").join("");
  return "";
}

function collectRenderers(node: unknown, out: Record<string, unknown>[]): void {
  if (out.length >= 24 || !node || typeof node !== "object") return;
  if (Array.isArray(node)) {
    for (const item of node) collectRenderers(item, out);
    return;
  }
  const obj = node as Record<string, unknown>;
  if (obj.videoRenderer && typeof obj.videoRenderer === "object") {
    out.push(obj.videoRenderer as Record<string, unknown>);
  }
  for (const value of Object.values(obj)) collectRenderers(value, out);
}

/** Parse ytInitialData from a YouTube search results page. Pure + testable. */
export function parseYouTubeSearchHtml(html: string, limit = 4): VideoSuggestion[] {
  const match = html.match(/var ytInitialData = (\{.*?\});<\/script>/s)
    ?? html.match(/ytInitialData\s*=\s*(\{.*?\});/s);
  if (!match) return [];
  let data: unknown;
  try { data = JSON.parse(match[1]); } catch { return []; }
  const renderers: Record<string, unknown>[] = [];
  collectRenderers(data, renderers);
  const seen = new Set<string>();
  const videos: VideoSuggestion[] = [];
  for (const r of renderers) {
    const videoId = typeof r.videoId === "string" ? r.videoId : "";
    if (!/^[A-Za-z0-9_-]{6,20}$/.test(videoId) || seen.has(videoId)) continue;
    const title = textOf(r.title).trim();
    if (!title) continue;
    seen.add(videoId);
    videos.push({
      videoId,
      title,
      channel: textOf(r.ownerText ?? r.longBylineText).trim(),
      duration: textOf(r.lengthText).trim() || null,
      thumbnailUrl: `https://i.ytimg.com/vi/${videoId}/mqdefault.jpg`,
      url: `https://www.youtube.com/watch?v=${videoId}`,
    });
    if (videos.length >= limit) break;
  }
  return videos;
}

export async function suggestVideos(query: string): Promise<VideoSuggestion[]> {
  const key = query.trim().toLowerCase().replace(/\s+/g, " ");
  if (!key) return [];
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.videos;
  let videos: VideoSuggestion[] = [];
  try {
    const res = await fetchFn(
      `https://www.youtube.com/results?search_query=${encodeURIComponent(key)}`,
      {
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
        headers: {
          "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36",
          "Accept-Language": "en-US,en;q=0.9",
        },
      },
    );
    if (res.ok) videos = parseYouTubeSearchHtml(await res.text());
  } catch {
    videos = [];
  }
  if (cache.size >= CACHE_MAX) {
    const oldest = cache.keys().next().value;
    if (oldest) cache.delete(oldest);
  }
  cache.set(key, { at: Date.now(), videos });
  return videos;
}
