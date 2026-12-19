import { describe, expect, it } from "vitest";
import { calendarDateKey, calendarDateToUtc, dailySessionMinutes, dateOnly, validateRescheduleDate, validateStudyPlanSchedule, type StudyPlanOutput } from "./studyPlan.js";

const output = (sessions: StudyPlanOutput["sessions"]): StudyPlanOutput => ({
  title: "Plan", preparationStartDate: "2027-01-01", examDate: "2027-01-10", sessions,
});
const session = (date: string, topic = "Fractions", durationMinutes = 60) => ({
  date, title: `${topic} session`, topic, objectives: ["Understand"], durationMinutes,
  sessionType: "LEARNING" as const, instructions: "", activities: [],
});

describe("study planner schedule constraints", () => {
  it("groups daily duration by calendar date", () => {
    expect(dailySessionMinutes([{ sessionDate: "2027-01-02", durationMinutes: 60 }, { sessionDate: "2027-01-02", durationMinutes: 30 }]).get("2027-01-02")).toBe(90);
  });
  it("rejects invalid dates, missing topics, and over-capacity days", () => {
    expect(() => validateStudyPlanSchedule(output([session("2027-01-02", "Fractions", 90), session("2027-01-02", "Algebra", 60)]), new Date("2027-01-10T00:00:00Z"), ["Fractions", "Algebra"], 2, new Date("2027-01-01T00:00:00Z"))).toThrow();
    expect(() => validateStudyPlanSchedule(output([session("2027-02-31")]), new Date("2027-01-10T00:00:00Z"), ["Fractions"], 2, new Date("2027-01-01T00:00:00Z"))).toThrow();
  });
  it("rejects rescheduling before today or on/after the exam", () => {
    expect(() => validateRescheduleDate(new Date("2027-01-01T00:00:00Z"), new Date("2027-01-02T00:00:00Z"), new Date("2027-01-10T00:00:00Z"))).toThrow();
    expect(() => validateRescheduleDate(new Date("2027-01-10T00:00:00Z"), new Date("2027-01-02T00:00:00Z"), new Date("2027-01-10T00:00:00Z"))).toThrow();
  });
  it("keeps an Asia/Kolkata local midnight on the same calendar date", () => {
    expect(dateOnly(new Date("2027-01-15T00:00:00+05:30"))).toBe("2027-01-15");
    expect(calendarDateKey(new Date("2027-01-15T12:00:00Z"))).toBe("2027-01-15");
  });
  it("uses the next Indian calendar day during early UTC hours", () => {
    const simulatedUtc = new Date("2027-01-14T19:00:00.000Z");
    expect(dateOnly(simulatedUtc)).toBe("2027-01-15");
    expect(dateOnly(calendarDateToUtc(dateOnly(simulatedUtc)))).toBe("2027-01-15");
  });
  it("normalizes a selected reschedule calendar date at noon UTC", () => {
    const selected = new Date("2027-01-15T00:00:00Z");
    const stored = calendarDateToUtc(dateOnly(selected));
    expect(stored.toISOString()).toBe("2027-01-15T12:00:00.000Z");
    expect(dateOnly(stored)).toBe("2027-01-15");
    expect(() => validateRescheduleDate(stored, new Date("2027-01-14T00:00:00Z"), new Date("2027-01-20T00:00:00Z"))).not.toThrow();
  });
});
