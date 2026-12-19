ALTER TABLE "StudyPlan" ADD COLUMN "examDate" TIMESTAMP(3), ADD COLUMN "preparationStartDate" TIMESTAMP(3), ADD COLUMN "topicsText" TEXT, ADD COLUMN "dailyHours" DOUBLE PRECISION, ADD COLUMN "notes" TEXT;

CREATE TYPE "StudySessionType" AS ENUM ('LEARNING', 'PRACTICE', 'REVISION', 'MOCK_PREPARATION', 'FINAL_REVISION');
CREATE TYPE "StudySessionStatus" AS ENUM ('PENDING', 'COMPLETED', 'MISSED');

CREATE TABLE "StudySession" (
  "id" TEXT NOT NULL,
  "studyPlanId" TEXT NOT NULL,
  "sessionDate" TIMESTAMP(3) NOT NULL,
  "title" TEXT NOT NULL,
  "topic" TEXT NOT NULL,
  "objectives" TEXT NOT NULL,
  "durationMinutes" INTEGER NOT NULL,
  "sessionType" "StudySessionType" NOT NULL,
  "instructions" TEXT,
  "activities" TEXT,
  "status" "StudySessionStatus" NOT NULL DEFAULT 'PENDING',
  "completedAt" TIMESTAMP(3),
  "rescheduledFrom" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "StudySession_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "StudySession_studyPlanId_sessionDate_idx" ON "StudySession"("studyPlanId", "sessionDate");
CREATE INDEX "StudySession_studyPlanId_status_idx" ON "StudySession"("studyPlanId", "status");
ALTER TABLE "StudySession" ADD CONSTRAINT "StudySession_studyPlanId_fkey" FOREIGN KEY ("studyPlanId") REFERENCES "StudyPlan"("id") ON DELETE CASCADE ON UPDATE CASCADE;
