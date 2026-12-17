import { afterEach, describe, expect, it, vi } from "vitest";
import type { PrismaClient } from "@prisma/client";
import type { Geniffy } from "geniffy";
import { _setGeniffyClientForTest } from "./memory.js";
import { executeForgetMe } from "./erasure.js";

function createMockPrisma() {
  const userUpdate = vi.fn().mockResolvedValue({ id: "stu_1", isDeleting: true });
  const attemptDeleteMany = vi.fn().mockResolvedValue({ count: 2 });
  const misconceptionDeleteMany = vi.fn().mockResolvedValue({ count: 1 });
  const enrollmentDeleteMany = vi.fn().mockResolvedValue({ count: 1 });
  const userDelete = vi.fn().mockResolvedValue({ id: "stu_1" });
  const $transaction = vi.fn().mockImplementation(async (ops: Promise<unknown>[]) => {
    return Promise.all(ops);
  });

  const prisma = {
    user: { update: userUpdate, delete: userDelete },
    attempt: { deleteMany: attemptDeleteMany },
    misconceptionRecord: { deleteMany: misconceptionDeleteMany },
    enrollment: { deleteMany: enrollmentDeleteMany },
    $transaction,
  } as unknown as PrismaClient;

  return {
    prisma,
    userUpdate,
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
});
