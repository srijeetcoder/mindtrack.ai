import type { PrismaClient } from "@prisma/client";
import { forget } from "./memory.js";

export interface ForgetMeResult {
  studentId: string;
  geniffyErased: boolean;
  sqliteDeleted: boolean;
}

/**
 * Executes a fail-safe "Forget me" erasure for a student:
 * 1. Marks User.isDeleting = true so auth/middleware blocks further access during deletion.
 * 2. Erases the student's Geniffy space first. If this fails, aborts before deleting
 *    SQLite records and never reports deletion success.
 * 3. Atomically deletes Attempts, MisconceptionRecords, Enrollments, and the User row.
 */
export async function executeForgetMe(
  prisma: PrismaClient,
  studentId: string
): Promise<ForgetMeResult> {
  // Step 1: Lock account immediately to prevent concurrent access during erasure.
  await prisma.user.update({
    where: { id: studentId },
    data: { isDeleting: true },
  });

  // Step 2: Erase Geniffy space. Propagate any error without deleting SQLite rows.
  await forget(studentId);

  // Step 3: Atomically purge all student records from SQLite.
  await prisma.$transaction([
    prisma.attempt.deleteMany({ where: { studentId } }),
    prisma.misconceptionRecord.deleteMany({ where: { studentId } }),
    prisma.enrollment.deleteMany({ where: { studentId } }),
    prisma.user.delete({ where: { id: studentId } }),
  ]);

  return {
    studentId,
    geniffyErased: true,
    sqliteDeleted: true,
  };
}
