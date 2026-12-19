-- DropIndex
DROP INDEX "Subject_studentId_idx";

-- DropIndex
DROP INDEX "Topic_subjectId_idx";

-- AlterTable
ALTER TABLE "Subject" ADD COLUMN "archivedAt" DATETIME;

-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_StudyPlan" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "studentId" TEXT NOT NULL,
    "subjectId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "learningGoal" TEXT,
    "targetDate" DATETIME,
    "difficulty" TEXT,
    "weeklyHours" REAL,
    "preferredLang" TEXT NOT NULL DEFAULT 'en',
    "status" TEXT NOT NULL DEFAULT 'NOT_STARTED',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "StudyPlan_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "StudyPlan_subjectId_fkey" FOREIGN KEY ("subjectId") REFERENCES "Subject" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_StudyPlan" ("createdAt", "description", "difficulty", "id", "learningGoal", "name", "preferredLang", "studentId", "subjectId", "targetDate", "updatedAt", "weeklyHours") SELECT "createdAt", "description", "difficulty", "id", "learningGoal", "name", "preferredLang", "studentId", "subjectId", "targetDate", "updatedAt", "weeklyHours" FROM "StudyPlan";
DROP TABLE "StudyPlan";
ALTER TABLE "new_StudyPlan" RENAME TO "StudyPlan";
CREATE INDEX "StudyPlan_studentId_idx" ON "StudyPlan"("studentId");
CREATE INDEX "StudyPlan_subjectId_idx" ON "StudyPlan"("subjectId");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;

-- CreateIndex
CREATE INDEX "Subject_studentId_archivedAt_idx" ON "Subject"("studentId", "archivedAt");

-- CreateIndex
CREATE INDEX "Topic_subjectId_learningOrder_idx" ON "Topic"("subjectId", "learningOrder");
