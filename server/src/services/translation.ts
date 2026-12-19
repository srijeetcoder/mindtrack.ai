import { createHash } from "node:crypto";
import { prisma } from "../db.js";
import { getAIProvider } from "./ai.js";

function sourceHash(sourceText: string): string {
  return createHash("sha256").update(sourceText).digest("hex");
}

export interface TranslationItem {
  key: string;
  text: string;
}

/**
 * Translates display content without changing the authoritative stored text.
 * Cached values are keyed by the exact source text and target language.
 * If Gemini is unavailable, the original text is returned so history remains
 * visible and traceable rather than being hidden or corrupted.
 */
export async function translateTexts(
  items: TranslationItem[],
  language: "en" | "bn"
): Promise<Map<string, string>> {
  const result = new Map<string, string>();
  const unique = new Map<string, TranslationItem>();

  for (const item of items) {
    if (!item.text.trim()) {
      result.set(item.key, item.text);
    } else if (language === "en") {
      result.set(item.key, item.text);
    } else {
      unique.set(item.text, item);
    }
  }

  if (unique.size === 0) return result;

  const sourceTexts = [...unique.keys()];
  const hashes = sourceTexts.map(sourceHash);
  const cached = await prisma.contentTranslation.findMany({
    where: {
      language,
      sourceHash: { in: hashes },
    },
  });
  const cachedByHash = new Map(cached.map((entry) => [entry.sourceHash, entry]));
  const missing = sourceTexts.filter((text) => !cachedByHash.has(sourceHash(text)));

  for (const text of sourceTexts) {
    const entry = cachedByHash.get(sourceHash(text));
    if (entry) result.set(unique.get(text)!.key, entry.translatedText);
  }

  if (missing.length > 0) {
    let translated: Array<{ key: string; text: string }> = [];
    try {
      const provider = getAIProvider();
      translated = provider.translateContent
        ? await provider.translateContent({
            language: "bn",
            items: missing.map((text) => ({ key: sourceHash(text), text })),
          })
        : [];
    } catch {
      translated = [];
    }

    const byKey = new Map(
      translated
        .filter((item) => typeof item.key === "string" && typeof item.text === "string")
        .map((item) => [item.key, item.text])
    );

    for (const text of missing) {
      const hash = sourceHash(text);
      const translatedText = byKey.get(hash)?.trim() || text;
      try {
        await prisma.contentTranslation.upsert({
          where: { sourceHash_language: { sourceHash: hash, language } },
          create: {
            sourceHash: hash,
            sourceText: text,
            language,
            translatedText,
          },
          update: { translatedText, sourceText: text },
        });
      } catch {
        // A failed cache write must not make the learning history disappear.
      }
      result.set(unique.get(text)!.key, translatedText);
    }
  }

  return result;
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
