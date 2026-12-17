import "dotenv/config";
import { describe, expect, it } from "vitest";
import { GeminiProvider, attemptEvaluationSchema, generatedQuestionSchema } from "./ai.js";

const hasGeminiKey = Boolean(process.env.GEMINI_API_KEY?.trim());

describe.skipIf(!hasGeminiKey)("live Gemini Developer API (v1beta) smoke test", () => {
  it(
    "generates a Fractions question and evaluates an incorrect answer with structured JSON",
    async () => {
      const provider = new GeminiProvider();

      const question = await provider.generateQuestion({
        topic: "Fractions",
        language: "en",
        studentBriefing: "",
        batchContext: "Adding fractions with unlike denominators.",
        activeMisconceptions: [],
        targetMisconception: null,
      });

      expect(() => generatedQuestionSchema.parse(question)).not.toThrow();
      expect(question.questionText.length).toBeGreaterThan(5);

      const evaluation = await provider.evaluateAttempt({
        topic: "Fractions",
        questionText: "What is 1/2 + 1/3?",
        studentAnswer: "2/5",
        studentReasoning: "I added 1+1=2 on top and 2+3=5 on the bottom.",
        language: "en",
      });

      expect(() => attemptEvaluationSchema.parse(evaluation)).not.toThrow();
      expect(evaluation.isCorrect).toBe(false);
      expect(evaluation.reasoningValid).toBe(false);
      expect(evaluation.misconceptionKey).toBe("fractions_add_denominators");
    },
    30_000
  );
});
