import "dotenv/config";
import { PrismaClient } from "@prisma/client";
import { hashPassword } from "../src/lib/auth.js";

const prisma = new PrismaClient();

async function main() {
  const demoPasswordHash = await hashPassword("DemoPass123!");

  // 1. Synthetic Teacher
  const teacher = await prisma.user.upsert({
    where: { email: "teacher@mindtrack.test" },
    update: {},
    create: {
      email: "teacher@mindtrack.test",
      name: "Prof. Ananya Sen",
      passwordHash: demoPasswordHash,
      role: "TEACHER",
      preferredLang: "en",
    },
  });

  // 2. Shared Batch (PS-03 Demo Batch)
  const batch = await prisma.batch.upsert({
    where: { code: "PS03-2026" },
    update: {},
    create: {
      name: "PS-03 Adaptive Tutoring Demo Batch",
      code: "PS03-2026",
      geniffySpace: "batch_ps03_demo",
      teacherId: teacher.id,
    },
  });

  // 3. Synthetic Students
  const aarav = await prisma.user.upsert({
    where: { email: "aarav@mindtrack.test" },
    update: {},
    create: {
      email: "aarav@mindtrack.test",
      name: "Aarav Sharma",
      passwordHash: demoPasswordHash,
      role: "STUDENT",
      preferredLang: "en",
    },
  });

  const riya = await prisma.user.upsert({
    where: { email: "riya@mindtrack.test" },
    update: {},
    create: {
      email: "riya@mindtrack.test",
      name: "Riya Das",
      passwordHash: demoPasswordHash,
      role: "STUDENT",
      preferredLang: "bn",
    },
  });

  // Demo-only owned subject for Aarav; idempotent and contains no fabricated attempts.
  const demoPhysics = await prisma.subject.upsert({ where: { id: "demo-physics-aarav" }, update: {}, create: { id: "demo-physics-aarav", studentId: aarav.id, name: "Physics (Demo)", description: "Demo-only subject for exploring Study Planner and Mock Exams.", preferredLang: "en", visibility: "PRIVATE" } });
  for (const title of ["Force", "Motion", "Newton's Laws"]) { (await prisma.topic.findFirst({ where: { subjectId: demoPhysics.id, title } })) ?? await prisma.topic.create({ data: { subjectId: demoPhysics.id, title, description: "Demo-only physics topic." } }); }

  // 4. Enroll both students in PS-03 Demo Batch
  for (const student of [aarav, riya]) {
    await prisma.enrollment.upsert({
      where: {
        studentId_batchId: { studentId: student.id, batchId: batch.id },
      },
      update: {},
      create: { studentId: student.id, batchId: batch.id },
    });
  }

  // 5. Synthetic peer misconception record for Riya (teacher dashboard baseline)
  const peerMisconception = await prisma.misconceptionRecord.upsert({
    where: {
      studentId_batchId_misconceptionKey: {
        studentId: riya.id,
        batchId: batch.id,
        misconceptionKey: "fractions_add_denominators",
      },
    },
    update: {},
    create: {
      studentId: riya.id,
      batchId: batch.id,
      topic: "Fractions",
      misconceptionKey: "fractions_add_denominators",
      description:
        "Adds numerators and denominators directly (e.g. 1/2 + 1/3 = 2/5) instead of finding a common denominator.",
      status: "ACTIVE",
      correctTargetedStreak: 0,
    },
  });

  const existingPeerAttempt = await prisma.attempt.findFirst({
    where: { studentId: riya.id, batchId: batch.id },
  });

  if (!existingPeerAttempt) {
    await prisma.attempt.create({
      data: {
        studentId: riya.id,
        batchId: batch.id,
        topic: "Fractions",
        questionText: "What is 1/3 + 1/4?",
        studentAnswer: "2/7",
        studentReasoning: "I added 1+1=2 on top and 3+4=7 on the bottom.",
        isCorrect: false,
        reasoningValid: false,
        aiFeedback:
          "You cannot add denominators directly. Find a common denominator (12) first: 4/12 + 3/12 = 7/12.",
        isTargeted: false,
        targetMisconceptionId: peerMisconception.id,
        language: "en",
      },
    });
  }

  console.log("Seeded MindTrack AI synthetic test data:", {
    teacher: teacher.email,
    batch: batch.code,
    students: [aarav.email, riya.email],
  });
}

main()
  .catch((err) => {
    console.error("Seed failed:", err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
