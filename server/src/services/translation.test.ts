import { afterEach, describe, expect, it, vi } from "vitest";
import { _setAIProviderForTest, type AIProvider } from "./ai.js";
import { prisma } from "../db.js";
import { translateText, translateTexts } from "./translation.js";

const suffix = Date.now();

afterEach(() => {
  _setAIProviderForTest(null);
  vi.clearAllMocks();
});

describe("translation cache and fallback", () => {
  it("returns the original text when the provider has no translation support", async () => {
    _setAIProviderForTest({
      generateQuestion: vi.fn(),
      evaluateAttempt: vi.fn(),
    } as unknown as AIProvider);

    const text = `Provider fallback source ${suffix}`;
    await expect(translateText(text, "bn")).resolves.toBe(text);
    const failedCached = await prisma.contentTranslation.findMany({ where: { sourceText: text } });
    expect(failedCached).toHaveLength(0);
  });

  it("returns the original text when the provider throws", async () => {
    const translateContent = vi.fn().mockRejectedValue(new Error("Gemini unavailable"));
    _setAIProviderForTest({
      generateQuestion: vi.fn(),
      evaluateAttempt: vi.fn(),
      translateContent,
    } as unknown as AIProvider);

    const text = `Provider error source ${suffix}`;
    await expect(translateText(text, "bn")).resolves.toBe(text);
  });

  it("caches Gemini translations by record identity, language, and content version", async () => {
    const translateContent = vi.fn().mockImplementation(async ({ items }: { items: Array<{ key: string; text: string }> }) => (
      items.map((item) => ({ key: item.key, text: `অনুবাদ: ${item.text}` }))
    ));
    _setAIProviderForTest({
      generateQuestion: vi.fn(),
      evaluateAttempt: vi.fn(),
      translateContent,
    } as unknown as AIProvider);

    const text = `Cached historical feedback ${suffix}`;
    const first = await translateTexts([{ key: "feedback", text }], "bn");
    const second = await translateTexts([{ key: "feedback", text }], "bn");
    const otherRecord = await translateTexts([{ key: "feedback", recordKey: "attempt:other:feedback", text }], "bn");

    expect(first.get("feedback")).toBe(`অনুবাদ: ${text}`);
    expect(second.get("feedback")).toBe(`অনুবাদ: ${text}`);
    expect(otherRecord.get("feedback")).toBe(`অনুবাদ: ${text}`);
    expect(translateContent).toHaveBeenCalledTimes(2);

    const changedVersion = `Cached historical feedback changed ${suffix}`;
    await translateTexts([{ key: "feedback", text: changedVersion }], "bn");
    expect(translateContent).toHaveBeenCalledTimes(3);

    await prisma.contentTranslation.deleteMany({ where: { sourceText: { contains: String(suffix) } } });
  });

  it("does not cache an unchanged English result as a Bengali translation", async () => {
    const translateContent = vi.fn().mockImplementation(async ({ items }: { items: Array<{ key: string; text: string }> }) => (
      items.map((item) => ({ key: item.key, text: item.text }))
    ));
    _setAIProviderForTest({
      generateQuestion: vi.fn(),
      evaluateAttempt: vi.fn(),
      translateContent,
    } as unknown as AIProvider);

    const text = `Untranslated sentence ${suffix}`;
    const first = await translateTexts([{ key: "feedback", text }], "bn");
    expect(first.get("feedback")).toBe(text);
    const cached = await prisma.contentTranslation.findMany({ where: { sourceText: text } });
    expect(cached).toHaveLength(0);

    // A second call retries instead of reusing a poisoned cache row.
    await translateTexts([{ key: "feedback", text }], "bn");
    expect(translateContent).toHaveBeenCalledTimes(2);
  });

  it("leaves English content untouched and never calls the provider", async () => {
    const translateContent = vi.fn();
    _setAIProviderForTest({
      generateQuestion: vi.fn(),
      evaluateAttempt: vi.fn(),
      translateContent,
    } as unknown as AIProvider);

    const text = `English source ${suffix}`;
    await expect(translateText(text, "en")).resolves.toBe(text);
    expect(translateContent).not.toHaveBeenCalled();
  });

  it("splits long historical text into cache-safe chunks", async () => {
    const translateContent = vi.fn().mockImplementation(async ({ items }) => (
      items.map((item: { key: string; text: string }) => ({ key: item.key, text: `অনুবাদ: ${item.text.slice(0, 12)}` }))
    ));
    _setAIProviderForTest({
      generateQuestion: vi.fn(),
      evaluateAttempt: vi.fn(),
      translateContent,
    } as unknown as AIProvider);

    const line = `Historical timeline line ${suffix} `.repeat(40);
    const text = Array.from({ length: 5 }, (_, index) => `${index}: ${line}`).join("\n");
    const translated = await translateText(text, "bn");

    expect(translated.split("\n")).toHaveLength(5);
    expect(translated).toContain("অনুবাদ:");
    expect(translateContent.mock.calls.length).toBeGreaterThan(1);

    await prisma.contentTranslation.deleteMany({ where: { sourceText: { contains: `Historical timeline line ${suffix}` } } });
  });
});
