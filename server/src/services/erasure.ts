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
  const account = await prisma.user.findUnique({
    where: { id: studentId },
    select: { email: true },
  });

  // Step 1: Lock account immediately to prevent concurrent access during erasure.
  await prisma.user.update({
    where: { id: studentId },
    data: { isDeleting: true },
  });

  // Step 2: Erase Geniffy space. On failure roll the lock back so the
  // account is not bricked until a server restart; data stays intact and
  // the user can retry. (Crash mid-erasure still leaves isDeleting for
  // recoverPendingDeletions on boot.)
  try {
    await forget(studentId);
  } catch (err) {
    await prisma.user.update({ where: { id: studentId }, data: { isDeleting: false } }).catch(() => undefined);
    throw err;
  }

  // Step 3: Atomically purge every record owned by this account. Explicit
  // deleteMany calls (not just FK cascades) so behaviour is identical on
  // SQLite and PostgreSQL and auditable in tests. Teacher-owned batches
  // are removed too (their materials/enrollments cascade from Batch).
  await prisma.$transaction([
    prisma.mockExam.deleteMany({ where: { studentId } }),
    prisma.studyPlan.deleteMany({ where: { studentId } }),
    prisma.generatedQuestion.deleteMany({ where: { studentId } }),
    prisma.attempt.deleteMany({ where: { studentId } }),
    prisma.misconceptionRecord.deleteMany({ where: { studentId } }),
    prisma.topicProgress.deleteMany({ where: { studentId } }),
    prisma.subject.deleteMany({ where: { studentId } }),
    prisma.enrollment.deleteMany({ where: { studentId } }),
    prisma.peerMessage.deleteMany({ where: { OR: [{ senderId: studentId }, { recipientId: studentId }] } }),
    prisma.userKey.deleteMany({ where: { userId: studentId } }),
    prisma.profile.deleteMany({ where: { userId: studentId } }),
    prisma.flashcard.deleteMany({ where: { ownerId: studentId } }),
    prisma.note.deleteMany({ where: { ownerId: studentId } }),
    prisma.batchMessage.deleteMany({ where: { OR: [{ senderId: studentId }, { recipientId: studentId }] } }),
    prisma.batch.deleteMany({ where: { teacherId: studentId } }),
    prisma.user.delete({ where: { id: studentId } }),
  ]);

  // Auth OTP/session state is relation-free and auto-provisioned; clean it
  // up best-effort so a pre-migration database cannot fail the deletion.
  try {
    if (account) await prisma.authOtp.deleteMany({ where: { email: account.email } });
    await prisma.authState.deleteMany({ where: { userId: studentId } });
  } catch {
    // Tables may not exist yet on an unmigrated deploy; orphaned rows are
    // keyed by a now-deleted user id and grant no access.
  }

  return {
    studentId,
    geniffyErased: true,
    sqliteDeleted: true,
  };
}

/**
 * Safely retries and completes any interrupted "Forget me" deletions where
 * User.isDeleting was left true after a partial failure or crash.
 */
export async function recoverPendingDeletions(
  prisma: PrismaClient
): Promise<{ recovered: string[]; failed: string[] }> {
  const pendingUsers = await prisma.user.findMany({
    where: { isDeleting: true },
    select: { id: true },
  });

  const recovered: string[] = [];
  const failed: string[] = [];

  for (const user of pendingUsers) {
    try {
      await executeForgetMe(prisma, user.id);
      recovered.push(user.id);
    } catch {
      failed.push(user.id);
    }
  }

  return { recovered, failed };
}

/** Delete Account is the same complete erasure, password-confirmed at the route. */
export const executeDeleteAccount = executeForgetMe;
