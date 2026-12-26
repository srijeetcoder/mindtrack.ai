import { describe,it,expect } from "vitest";
import { generateBoardPaper, rankCorpus } from "./boardAi.js";
describe("BoardAI",()=>{
 it("generates board paper without Gemini and targets misconception",()=>{
  const p=generateBoardPaper({board:"CBSE",classLevel:"10",subject:"Mathematics",chapter:"Real Numbers",totalMarks:20},[{topic:"Real Numbers",description:"adds denominators directly",status:"ACTIVE"}], [{title:"NCERT",text:"Real Numbers Euclid division lemma HCF LCM",source:"book"}]);
  expect(p.engine).toContain("No Gemini");
  expect(p.questions.length).toBeGreaterThan(4);
  expect(p.personalisation.join(" ")).toContain("adds denominators");
 });
 it("ranks corpus by chapter terms",()=>{
  expect(rankCorpus("fractions denominator",[{title:"a",text:"plants sunlight",source:"x"},{title:"b",text:"fractions denominator numerator",source:"y"}])[0].source).toBe("y");
 });
});
