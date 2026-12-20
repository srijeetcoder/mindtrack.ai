import { useEffect, useState } from "react";
import { Play, PlayCircle, Search } from "lucide-react";
import { useTranslation } from "react-i18next";
import { api, type VideoSuggestion } from "../lib/api";

/** Turn a misconception code / phrase into plain search words. */
export function toSearchWords(value: string): string {
  return value.replace(/[_-]+/g, " ").replace(/\s+/g, " ").trim();
}

interface VideoSuggestionsProps {
  queryParts: Array<string | undefined | null>;
  className?: string;
  /** "rail" = compact rows for the right-hand up-next column on desktop. */
  variant?: "inline" | "rail";
}

/**
 * Real video lessons with YouTube thumbnails, fetched via our server.
 * Falls back to honest search links if no results come back.
 */
export function VideoSuggestions({ queryParts, className = "", variant = "inline" }: VideoSuggestionsProps) {
  const rail = variant === "rail";
  const { t } = useTranslation();
  const query = toSearchWords(queryParts.filter(Boolean).join(" "));
  const [videos, setVideos] = useState<VideoSuggestion[] | null>(null);

  useEffect(() => {
    if (!query) return;
    let cancelled = false;
    setVideos(null);
    api.suggestVideos(query)
      .then((res) => { if (!cancelled) setVideos(res.videos ?? []); })
      .catch(() => { if (!cancelled) setVideos([]); });
    return () => { cancelled = true; };
  }, [query]);

  if (!query) return null;
  const youtubeUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(`${query} explained`)}`;
  const khanUrl = `https://www.khanacademy.org/search?page_search_query=${encodeURIComponent(query)}`;

  return (
    <div className={`glass-card px-4 py-3.5 ${className}`}>
      <div className="flex items-start gap-3">
        <PlayCircle className="mt-0.5 h-5 w-5 shrink-0 text-[#C28A28]" strokeWidth={1.9} aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-[#2a2d24]">{t("video.title")}</p>
          <p className="mt-0.5 text-xs leading-relaxed text-[#65685c]">
            {t("video.copy")} <span className="font-medium text-[#4c5044]">“{query}”</span>
          </p>

          {videos === null && (
            <div className="mt-3 space-y-2.5" role="status" aria-label={t("video.loading")}>
              {[0, 1, 2].map((i) => (
                <div key={i} className="video-skeleton flex gap-3" style={{ animationDelay: `${i * 120}ms` }}>
                  <div className={`aspect-video shrink-0 rounded-lg bg-[#EFE3C2] ${rail ? "w-24" : "w-28 sm:w-36"}`} />
                  <div className="flex-1 space-y-2 py-1">
                    <div className="h-3 w-11/12 rounded bg-[#EFE3C2]" />
                    <div className="h-3 w-2/3 rounded bg-[#EFE3C2]" />
                    <div className="h-2.5 w-1/3 rounded bg-[#EFE3C2]" />
                  </div>
                </div>
              ))}
            </div>
          )}

          {videos !== null && videos.length > 0 && (
            <ul className="mt-3 space-y-2.5">
              {videos.map((video, i) => (
                <li key={video.videoId} className="video-row" style={{ animationDelay: `${i * 90}ms` }}>
                  <a href={video.url} target="_blank" rel="noreferrer"
                    className="group flex gap-3 rounded-xl p-1.5 -m-1.5 transition-colors hover:bg-white/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3c4f3a]">
                    <span className={`relative block aspect-video shrink-0 overflow-hidden rounded-lg bg-[#EFE3C2] ${rail ? "w-24" : "w-24 sm:w-32"}`}>
                      <img src={video.thumbnailUrl} alt="" width={320} height={180} loading="lazy" decoding="async" fetchPriority="low" referrerPolicy="no-referrer"
                        className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105" />
                      <span className="absolute inset-0 flex items-center justify-center bg-black/0 transition-colors group-hover:bg-black/25">
                        <Play className="h-7 w-7 text-white opacity-0 drop-shadow transition-opacity group-hover:opacity-100" fill="currentColor" aria-hidden="true" />
                      </span>
                      {video.duration && (
                        <span className="absolute bottom-1 right-1 rounded bg-black/75 px-1 py-px text-[10px] font-semibold text-white">{video.duration}</span>
                      )}
                    </span>
                    <span className="min-w-0 py-0.5">
                      <span className={`line-clamp-2 font-medium leading-snug text-[#2a2d24] group-hover:text-[#3c4f3a] ${rail ? "text-[13px]" : "text-sm"}`}>{video.title}</span>
                      {video.channel && <span className="mt-1 block truncate text-xs text-[#65685c]">{video.channel} · YouTube</span>}
                    </span>
                  </a>
                </li>
              ))}
            </ul>
          )}

          <div className="mt-3 flex flex-wrap gap-2">
            <a href={youtubeUrl} target="_blank" rel="noreferrer" className="btn-secondary min-h-10 px-3.5 text-xs">
              <Search className="h-3.5 w-3.5" strokeWidth={1.9} aria-hidden="true" />
              {videos && videos.length > 0 ? t("video.more") : t("video.youtube")}
            </a>
            <a href={khanUrl} target="_blank" rel="noreferrer" className="btn-secondary min-h-10 px-3.5 text-xs">
              <Search className="h-3.5 w-3.5" strokeWidth={1.9} aria-hidden="true" />
              {t("video.khan")}
            </a>
          </div>
        </div>
      </div>
    </div>
  );
}
