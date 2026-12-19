import { PlayCircle, Search } from "lucide-react";
import { useTranslation } from "react-i18next";

/** Turn a misconception code / phrase into plain search words. */
export function toSearchWords(value: string): string {
  return value.replace(/[_-]+/g, " ").replace(/\s+/g, " ").trim();
}

interface VideoSuggestionsProps {
  /** Raw parts (subject, topic, concept…) joined into one search query. */
  queryParts: Array<string | undefined | null>;
  className?: string;
}

/**
 * Honest video-lesson suggestions: we have no video API key, so instead of
 * inventing titles/thumbnails we link to search results for the exact idea.
 */
export function VideoSuggestions({ queryParts, className = "" }: VideoSuggestionsProps) {
  const { t } = useTranslation();
  const query = toSearchWords(queryParts.filter(Boolean).join(" "));
  if (!query) return null;

  const youtubeUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(`${query} explained`)}`;
  const khanUrl = `https://www.khanacademy.org/search?page_search_query=${encodeURIComponent(query)}`;

  return (
    <div className={`rounded-2xl border border-[#EAD9AD] bg-[#FFF8E6]/80 px-4 py-3.5 ${className}`}>
      <div className="flex items-start gap-3">
        <PlayCircle className="mt-0.5 h-5 w-5 shrink-0 text-[#C28A28]" strokeWidth={1.9} aria-hidden="true" />
        <div className="min-w-0">
          <p className="text-sm font-semibold text-[#252B29]">{t("video.title")}</p>
          <p className="mt-0.5 text-xs leading-relaxed text-[#747C76]">
            {t("video.copy")} <span className="font-medium text-[#4E5B55]">“{query}”</span>
          </p>
          <div className="mt-2.5 flex flex-wrap gap-2">
            <a
              href={youtubeUrl}
              target="_blank"
              rel="noreferrer"
              className="btn-secondary min-h-10 px-3.5 text-xs"
            >
              <Search className="h-3.5 w-3.5" strokeWidth={1.9} aria-hidden="true" />
              {t("video.youtube")}
            </a>
            <a
              href={khanUrl}
              target="_blank"
              rel="noreferrer"
              className="btn-secondary min-h-10 px-3.5 text-xs"
            >
              <Search className="h-3.5 w-3.5" strokeWidth={1.9} aria-hidden="true" />
              {t("video.khan")}
            </a>
          </div>
        </div>
      </div>
    </div>
  );
}
