import "dotenv/config";
import { describe, expect, it } from "vitest";
import { forget, recall, remember } from "./memory.js";

const hasLiveKey = Boolean(process.env.GENIFFY_API_KEY?.trim());

describe.skipIf(!hasLiveKey)("live Geniffy integration (disposable student space)", () => {
  it(
    "saves fractions misconception, waits, retrieves, corrects, verifies, and erases space",
    async () => {
      const disposableStudentId = `live_test_${Date.now()}`;
      const attemptDate = new Date();

      try {
        // 1. Save a fractions misconception & wait for ingestion
        const saved = await remember(disposableStudentId, {
          text:
            "Topic: Fractions. Question: 1/2 + 1/3. Student answered 2/5. " +
            "Reasoning: Added numerators 1+1=2 and denominators 2+3=5. " +
            "Misconception: fractions_add_denominators.",
          attemptDate,
        });

        expect(saved.geniffySourceId).toBeTruthy();
        expect(typeof saved.geniffyMemoryId).toBe("number");

        // 2. Retrieve the memory
        const inspected = await recall(
          disposableStudentId,
          "What do you remember about fractions?",
          "inspect"
        );
        expect(inspected.context).toBeTruthy();
        expect(inspected.memories.some((m) => m.id === saved.geniffyMemoryId)).toBe(true);

        // 3. Correct the memory
        const corrected = await remember(disposableStudentId, {
          text:
            "Mastered: Student no longer adds denominators directly and correctly " +
            "finds a common denominator when adding fractions.",
          attemptDate: new Date(),
          isMasteredCorrection: true,
          existingMemoryId: saved.geniffyMemoryId,
        });

        expect(corrected.geniffySourceId).toBeTruthy();

        // 4. Verify the correction appears in briefing/inspection
        // Geniffy may need some time to propagate the correction, so retry a few times
        let afterBriefing = "";
        for (let i = 0; i < 10; i++) {
          afterBriefing = await recall(disposableStudentId, "Fractions", "briefing");
          if (afterBriefing.toLowerCase().includes("common denominator")) break;
          await new Promise(r => setTimeout(r, 3000));
        }
        expect(afterBriefing.toLowerCase()).toContain("common denominator");
      } finally {
        // 5. Always erase the disposable test space
        await forget(disposableStudentId);
      }
    },
    120_000
  );
});
