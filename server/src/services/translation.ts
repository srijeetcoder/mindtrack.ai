import { createHash } from "node:crypto";
import { prisma } from "../db.js";
import { getAIProvider } from "./ai.js";

/**
 * Cache/version hash. The cache key is derived from:
 *  - the record identity (recordKey, falling back to the caller key),
 *  - the original content version (sha256 of the source text),
 * while the `language` column isolates target languages.
 * This guarantees a changed source text never reuses an old translation and
 * identical historical records do not trigger repeated Gemini calls.
 */
const CACHE_POLICY_VERSION = "display-v2";

function sourceHash(recordIdentity: string, sourceText: string): string {
  const version = createHash("sha256").update(sourceText).digest("hex");
  return createHash("sha256").update(`${CACHE_POLICY_VERSION}\u0000${recordIdentity}\u0000${version}`).digest("hex");
}

export interface TranslationItem {
  key: string;
  text: string;
  /** Stable record identity; defaults to key. Content version is hashed from text. */
  recordKey?: string;
}

export type TranslationStatus = "not_needed" | "complete" | "partial" | "unavailable";

export interface TranslationOutcome {
  texts: Map<string, string>;
  translatedKeys: Set<string>;
  failedKeys: Set<string>;
  status: TranslationStatus;
}

function looksUntranslated(original: string, translated: string): boolean {
  const target = translated.trim();
  if (!target) return true;
  const source = original.trim();
  if (target === source && /[A-Za-z]{2,}/.test(source)) return true;
  return false;
}

/**
 * Translates display content without changing the authoritative stored text.
 * Only successful, non-English translations are cached. If Gemini is
 * unavailable for some or all items, the original text is returned and the
 * affected keys are reported in `failedKeys` so the UI can show a localized
 * "translation unavailable" state with explicit original-text access instead
 * of silently mixing untranslated English into Bengali screens.
 */
export async function translateTextsWithStatus(
  items: TranslationItem[],
  language: "en" | "bn"
): Promise<TranslationOutcome> {
  const texts = new Map<string, string>();
  const translatedKeys = new Set<string>();
  const failedKeys = new Set<string>();

  if (language === "en") {
    for (const item of items) texts.set(item.key, item.text);
    return { texts, translatedKeys, failedKeys, status: "not_needed" };
  }

  const pending: Array<{ item: TranslationItem; hash: string }> = [];
  for (const item of items) {
    if (!item.text.trim()) {
      texts.set(item.key, item.text);
      continue;
    }
    pending.push({
      item,
      hash: sourceHash(item.recordKey ?? item.key, item.text),
    });
  }

  if (pending.length === 0) {
    return { texts, translatedKeys, failedKeys, status: "complete" };
  }

  const hashes = [...new Set(pending.map((entry) => entry.hash))];
  const cached = await prisma.contentTranslation.findMany({
    where: { language, sourceHash: { in: hashes } },
  });
  const cachedByHash = new Map(cached.map((entry) => [entry.sourceHash, entry]));

  const missingByHash = new Map<string, TranslationItem>();
  for (const { item, hash } of pending) {
    const entry = cachedByHash.get(hash);
    if (entry) {
      texts.set(item.key, entry.translatedText);
      translatedKeys.add(item.key);
    } else if (!missingByHash.has(hash)) {
      missingByHash.set(hash, item);
    }
  }

  const missing = [...missingByHash.entries()];
  if (missing.length > 0) {
    let translated: Array<{ key: string; text: string }> = [];
    try {
      const provider = getAIProvider();
      if (provider.translateContent) {
        translated = await provider.translateContent({
          language: "bn",
          items: missing.map(([hash, item]) => ({ key: hash, text: item.text })),
        });
      }
    } catch {
      translated = [];
    }

    const byKey = new Map(
      translated
        .filter((item) => typeof item.key === "string" && typeof item.text === "string")
        .map((item) => [item.key, item.text])
    );

    for (const [hash, representative] of missing) {
      const translatedText = byKey.get(hash)?.trim() ?? "";
      const ok = translatedText.length > 0 && !looksUntranslated(representative.text, translatedText);
      if (ok) {
        try {
          await prisma.contentTranslation.upsert({
            where: { sourceHash_language: { sourceHash: hash, language } },
            create: {
              sourceHash: hash,
              sourceText: representative.text,
              language,
              translatedText,
            },
            update: { translatedText, sourceText: representative.text },
          });
        } catch {
          // A failed cache write must not make the learning history disappear.
        }
      }

      for (const { item, hash: itemHash } of pending) {
        if (itemHash !== hash) continue;
        if (ok) {
          texts.set(item.key, translatedText);
          translatedKeys.add(item.key);
        } else {
          texts.set(item.key, item.text);
          failedKeys.add(item.key);
        }
      }
    }
  }

  const status: TranslationStatus = failedKeys.size === 0
    ? "complete"
    : translatedKeys.size === 0
      ? "unavailable"
      : "partial";

  return { texts, translatedKeys, failedKeys, status };
}

export async function translateTexts(
  items: TranslationItem[],
  language: "en" | "bn"
): Promise<Map<string, string>> {
  return (await translateTextsWithStatus(items, language)).texts;
}

export async function translateText(
  text: string,
  language: "en" | "bn"
): Promise<string> {
  if (language === "en" || text.length <= 2400) {
    return (await translateTexts([{ key: "value", text }], language)).get("value") ?? text;
  }

  const chunks: string[] = [];
  let current = "";
  for (const line of text.split(/\n+/)) {
    const next = current ? `${current}\n${line}` : line;
    if (next.length > 2400 && current) {
      chunks.push(current);
      current = line;
    } else {
      current = next;
    }
  }
  if (current) chunks.push(current);

  const translatedChunks = await Promise.all(chunks.map(async (chunk, index) => (
    (await translateTexts([{ key: `chunk:${index}`, text: chunk }], language)).get(`chunk:${index}`) ?? chunk
  )));
  return translatedChunks.join("\n");
}
