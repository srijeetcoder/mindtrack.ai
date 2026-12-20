import { afterEach, describe, expect, it, vi } from "vitest";
import { _setVideoFetchForTest, parseYouTubeSearchHtml, suggestVideos } from "./videos.js";

const fixture = `<html><script>var ytInitialData = ${JSON.stringify({
  contents: { items: [
    { videoRenderer: { videoId: "abc123XYZ_-", title: { runs: [{ text: "Adding Fractions" }] },
      ownerText: { runs: [{ text: "Math Channel" }] }, lengthText: { simpleText: "7:40" } } },
    { videoRenderer: { videoId: "abc123XYZ_-", title: { runs: [{ text: "Duplicate" }] } } },
    { videoRenderer: { videoId: "bad id!", title: { runs: [{ text: "Nope" }] } } },
    { videoRenderer: { videoId: "def456UVW_1", title: { simpleText: "Fractions 101" },
      longBylineText: { runs: [{ text: "Khan" }] } } },
  ] },
})};</script></html>`;

afterEach(() => _setVideoFetchForTest(null));

describe("video suggestions", () => {
  it("parses ytInitialData, dedupes, builds thumbnails", () => {
    const videos = parseYouTubeSearchHtml(fixture);
    expect(videos).toHaveLength(2);
    expect(videos[0]).toMatchObject({ videoId: "abc123XYZ_-", title: "Adding Fractions",
      channel: "Math Channel", duration: "7:40",
      thumbnailUrl: "https://i.ytimg.com/vi/abc123XYZ_-/mqdefault.jpg" });
    expect(videos[1].duration).toBeNull();
  });
  it("returns [] on garbage/blocked pages", () => {
    expect(parseYouTubeSearchHtml("<html>consent</html>")).toEqual([]);
    expect(parseYouTubeSearchHtml("var ytInitialData = {broken};</script>")).toEqual([]);
  });
  it("fetches once and caches per query", async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, text: async () => fixture });
    _setVideoFetchForTest(fetchMock as unknown as typeof fetch);
    expect(await suggestVideos("Fractions denominators")).toHaveLength(2);
    expect(await suggestVideos("fractions  denominators")).toHaveLength(2);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
  it("falls back to [] on network failure / non-200", async () => {
    _setVideoFetchForTest(vi.fn().mockRejectedValue(new Error("blocked")) as unknown as typeof fetch);
    expect(await suggestVideos("anything")).toEqual([]);
    _setVideoFetchForTest(vi.fn().mockResolvedValue({ ok: false, text: async () => "" }) as unknown as typeof fetch);
    expect(await suggestVideos("other")).toEqual([]);
  });
});
