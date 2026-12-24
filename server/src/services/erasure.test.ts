import { afterEach, describe, expect, it, vi } from "vitest";
import type { PrismaClient } from "@prisma/client";
import type { Geniffy } from "geniffy";
import { _setGeniffyClientForTest } from "./memory.js";
import { executeForgetMe, recoverPendingDeletions } from "./erasure.js";

function createMockPrisma() {
  const userUpdate = vi.fn().mockResolvedValue({ id: "stu_1", isDeleting: true });
  const generatedQuestionDeleteMany = vi.fn().mockResolvedValue({ count: 2 });
  const attemptDeleteMany = vi.fn().mockResolvedValue({ count: 2 });
  const misconceptionDeleteMany = vi.fn().mockResolvedValue({ count: 1 });
  const enrollmentDeleteMany = vi.fn().mockResolvedValue({ count: 1 });
  const genericDeleteMany = () => vi.fn().mockResolvedValue({ count: 0 });
  const userDelete = vi.fn().mockResolvedValue({ id: "stu_1" });
  const $transaction = vi.fn().mockImplementation(async (ops: Promise<unknown>[]) => {
    return Promise.all(ops);
  });

  const prisma = {
    user: { update: userUpdate, delete: userDelete, findUnique: vi.fn().mockResolvedValue({ email: "stu@test" }) },
    generatedQuestion: { deleteMany: generatedQuestionDeleteMany },
    attempt: { deleteMany: attemptDeleteMany },
    misconceptionRecord: { deleteMany: misconceptionDeleteMany },
    enrollment: { deleteMany: enrollmentDeleteMany },
    mockExam: { deleteMany: genericDeleteMany() },
    studyPlan: { deleteMany: genericDeleteMany() },
    topicProgress: { deleteMany: genericDeleteMany() },
    subject: { deleteMany: genericDeleteMany() },
    batch: { deleteMany: genericDeleteMany() },
    batchMessage: { deleteMany: genericDeleteMany() },
    peerMessage: { deleteMany: genericDeleteMany() },
    userKey: { deleteMany: genericDeleteMany() },
    profile: { deleteMany: genericDeleteMany() },
    authOtp: { deleteMany: genericDeleteMany() },
    authState: { deleteMany: genericDeleteMany() },
    $transaction,
  } as unknown as PrismaClient;

  return {
    prisma,
    userUpdate,
    generatedQuestionDeleteMany,
    attemptDeleteMany,
    misconceptionDeleteMany,
    enrollmentDeleteMany,
    userDelete,
    $transaction,
  };
}

describe("executeForgetMe (complete deletion strategy)", () => {
  afterEach(() => {
    _setGeniffyClientForTest(null);
  });

  it("locks user, erases Geniffy space, and deletes all SQLite records in a transaction", async () => {
    const mocks = createMockPrisma();
    const forgetSpaceMock = vi.fn().mockResolvedValue(undefined);
    _setGeniffyClientForTest({ forgetSpace: forgetSpaceMock } as unknown as Geniffy);

    const result = await executeForgetMe(mocks.prisma, "stu_1");

    expect(mocks.userUpdate).toHaveBeenCalledWith({
      where: { id: "stu_1" },
      data: { isDeleting: true },
    });
    expect(forgetSpaceMock).toHaveBeenCalledWith("student_stu_1");
    expect(mocks.attemptDeleteMany).toHaveBeenCalledWith({ where: { studentId: "stu_1" } });
    expect(mocks.misconceptionDeleteMany).toHaveBeenCalledWith({ where: { studentId: "stu_1" } });
    expect(mocks.enrollmentDeleteMany).toHaveBeenCalledWith({ where: { studentId: "stu_1" } });
    expect(mocks.userDelete).toHaveBeenCalledWith({ where: { id: "stu_1" } });
    expect(mocks.$transaction).toHaveBeenCalledTimes(1);
    expect(result).toEqual({
      studentId: "stu_1",
      geniffyErased: true,
      sqliteDeleted: true,
    });
  });

  it("aborts and preserves SQLite records if Geniffy forgetSpace() fails", async () => {
    const mocks = createMockPrisma();
    const forgetSpaceMock = vi.fn().mockRejectedValue(new Error("Geniffy unavailable"));
    _setGeniffyClientForTest({ forgetSpace: forgetSpaceMock } as unknown as Geniffy);

    await expect(executeForgetMe(mocks.prisma, "stu_1")).rejects.toThrow(
      "Geniffy unavailable"
    );

    expect(mocks.userUpdate).toHaveBeenCalledWith({
      where: { id: "stu_1" },
      data: { isDeleting: true },
    });
    expect(mocks.$transaction).not.toHaveBeenCalled();
    expect(mocks.userDelete).not.toHaveBeenCalled();
  });

  it("recoverPendingDeletions() retries interrupted deletions safely", async () => {
    const mocks = createMockPrisma();
    (mocks.prisma.user as unknown as { findMany: ReturnType<typeof vi.fn> }).findMany =
      vi.fn().mockResolvedValue([{ id: "stu_retry_1" }, { id: "stu_retry_2" }]);

    const forgetSpaceMock = vi.fn(async (space: string) => {
      if (space === "student_stu_retry_2") throw new Error("Temporary network error");
    });
    _setGeniffyClientForTest({ forgetSpace: forgetSpaceMock } as unknown as Geniffy);

    const summary = await recoverPendingDeletions(mocks.prisma);
    expect(summary).toEqual({
      recovered: ["stu_retry_1"],
      failed: ["stu_retry_2"],
    });
  });
});
