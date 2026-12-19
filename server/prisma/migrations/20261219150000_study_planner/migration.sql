-- DropIndex

-- DropIndex

-- AlterTable
ALTER TABLE "StudyPlan" ADD COLUMN "dailyHours" REAL;
ALTER TABLE "StudyPlan" ADD COLUMN "examDate" DATETIME;
ALTER TABLE "StudyPlan" ADD COLUMN "notes" TEXT;
ALTER TABLE "StudyPlan" ADD COLUMN "preparationStartDate" DATETIME;
ALTER TABLE "StudyPlan" ADD COLUMN "topicsText" TEXT;

-- CreateTable
CREATE TABLE "StudySession" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "studyPlanId" TEXT NOT NULL,
    "sessionDate" DATETIME NOT NULL,
    "title" TEXT NOT NULL,
    "topic" TEXT NOT NULL,
    "objectives" TEXT NOT NULL,
    "durationMinutes" INTEGER NOT NULL,
    "sessionType" TEXT NOT NULL,
    "instructions" TEXT,
    "activities" TEXT,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "completedAt" DATETIME,
    "rescheduledFrom" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "StudySession_studyPlanId_fkey" FOREIGN KEY ("studyPlanId") REFERENCES "StudyPlan" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "StudySession_studyPlanId_sessionDate_idx" ON "StudySession"("studyPlanId", "sessionDate");

-- CreateIndex
CREATE INDEX "StudySession_studyPlanId_status_idx" ON "StudySession"("studyPlanId", "status");

