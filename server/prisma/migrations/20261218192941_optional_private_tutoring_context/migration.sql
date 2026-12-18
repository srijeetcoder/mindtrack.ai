-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_Attempt" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "studentId" TEXT NOT NULL,
    "batchId" TEXT,
    "topic" TEXT NOT NULL,
    "questionText" TEXT NOT NULL,
    "studentAnswer" TEXT NOT NULL,
    "studentReasoning" TEXT NOT NULL,
    "isCorrect" BOOLEAN NOT NULL,
    "reasoningValid" BOOLEAN NOT NULL,
    "aiFeedback" TEXT NOT NULL,
    "isTargeted" BOOLEAN NOT NULL DEFAULT false,
    "targetMisconceptionId" TEXT,
    "language" TEXT NOT NULL DEFAULT 'en',
    "geniffySourceId" TEXT,
    "geniffyMemoryId" INTEGER,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Attempt_targetMisconceptionId_fkey" FOREIGN KEY ("targetMisconceptionId") REFERENCES "MisconceptionRecord" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Attempt_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "Attempt_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "Batch" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_Attempt" ("aiFeedback", "batchId", "createdAt", "geniffyMemoryId", "geniffySourceId", "id", "isCorrect", "isTargeted", "language", "questionText", "reasoningValid", "studentAnswer", "studentId", "studentReasoning", "targetMisconceptionId", "topic") SELECT "aiFeedback", "batchId", "createdAt", "geniffyMemoryId", "geniffySourceId", "id", "isCorrect", "isTargeted", "language", "questionText", "reasoningValid", "studentAnswer", "studentId", "studentReasoning", "targetMisconceptionId", "topic" FROM "Attempt";
DROP TABLE "Attempt";
ALTER TABLE "new_Attempt" RENAME TO "Attempt";
CREATE TABLE "new_GeneratedQuestion" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "studentId" TEXT NOT NULL,
    "batchId" TEXT,
    "topic" TEXT NOT NULL,
    "questionText" TEXT NOT NULL,
    "isTargeted" BOOLEAN NOT NULL DEFAULT false,
    "targetMisconceptionId" TEXT,
    "usedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "GeneratedQuestion_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "GeneratedQuestion_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "Batch" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "GeneratedQuestion_targetMisconceptionId_fkey" FOREIGN KEY ("targetMisconceptionId") REFERENCES "MisconceptionRecord" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
INSERT INTO "new_GeneratedQuestion" ("batchId", "createdAt", "id", "isTargeted", "questionText", "studentId", "targetMisconceptionId", "topic", "usedAt") SELECT "batchId", "createdAt", "id", "isTargeted", "questionText", "studentId", "targetMisconceptionId", "topic", "usedAt" FROM "GeneratedQuestion";
DROP TABLE "GeneratedQuestion";
ALTER TABLE "new_GeneratedQuestion" RENAME TO "GeneratedQuestion";
CREATE INDEX "GeneratedQuestion_studentId_usedAt_idx" ON "GeneratedQuestion"("studentId", "usedAt");
CREATE TABLE "new_MisconceptionRecord" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "studentId" TEXT NOT NULL,
    "batchId" TEXT,
    "topic" TEXT NOT NULL,
    "misconceptionKey" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "geniffySourceId" TEXT,
    "geniffyMemoryId" INTEGER,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "correctTargetedStreak" INTEGER NOT NULL DEFAULT 0,
    "lastSeenAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "masteredAt" DATETIME,
    "masteryEventId" TEXT,
    CONSTRAINT "MisconceptionRecord_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "MisconceptionRecord_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "Batch" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_MisconceptionRecord" ("batchId", "correctTargetedStreak", "description", "geniffyMemoryId", "geniffySourceId", "id", "lastSeenAt", "masteredAt", "masteryEventId", "misconceptionKey", "status", "studentId", "topic") SELECT "batchId", "correctTargetedStreak", "description", "geniffyMemoryId", "geniffySourceId", "id", "lastSeenAt", "masteredAt", "masteryEventId", "misconceptionKey", "status", "studentId", "topic" FROM "MisconceptionRecord";
DROP TABLE "MisconceptionRecord";
ALTER TABLE "new_MisconceptionRecord" RENAME TO "MisconceptionRecord";
CREATE INDEX "MisconceptionRecord_batchId_misconceptionKey_idx" ON "MisconceptionRecord"("batchId", "misconceptionKey");
CREATE INDEX "MisconceptionRecord_studentId_status_idx" ON "MisconceptionRecord"("studentId", "status");
CREATE UNIQUE INDEX "MisconceptionRecord_studentId_batchId_misconceptionKey_key" ON "MisconceptionRecord"("studentId", "batchId", "misconceptionKey");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
