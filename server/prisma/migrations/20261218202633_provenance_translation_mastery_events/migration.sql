-- CreateTable
CREATE TABLE "MasteryEvent" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "misconceptionRecordId" TEXT NOT NULL,
    "attemptId" TEXT NOT NULL,
    "correctionId" TEXT NOT NULL,
    "masteredAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "geniffySourceId" TEXT,
    "geniffyMemoryId" INTEGER,
    CONSTRAINT "MasteryEvent_misconceptionRecordId_fkey" FOREIGN KEY ("misconceptionRecordId") REFERENCES "MisconceptionRecord" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "MasteryEvent_attemptId_fkey" FOREIGN KEY ("attemptId") REFERENCES "Attempt" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "ContentTranslation" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "sourceHash" TEXT NOT NULL,
    "sourceText" TEXT NOT NULL,
    "language" TEXT NOT NULL,
    "translatedText" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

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
    "generatedQuestionId" TEXT,
    "geniffySyncStatus" TEXT NOT NULL DEFAULT 'PENDING',
    "geniffySyncError" TEXT,
    "geniffySourceId" TEXT,
    "geniffyMemoryId" INTEGER,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Attempt_targetMisconceptionId_fkey" FOREIGN KEY ("targetMisconceptionId") REFERENCES "MisconceptionRecord" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Attempt_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "Attempt_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "Batch" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "Attempt_generatedQuestionId_fkey" FOREIGN KEY ("generatedQuestionId") REFERENCES "GeneratedQuestion" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
INSERT INTO "new_Attempt" ("aiFeedback", "batchId", "createdAt", "geniffyMemoryId", "geniffySourceId", "id", "isCorrect", "isTargeted", "language", "questionText", "reasoningValid", "studentAnswer", "studentId", "studentReasoning", "targetMisconceptionId", "topic") SELECT "aiFeedback", "batchId", "createdAt", "geniffyMemoryId", "geniffySourceId", "id", "isCorrect", "isTargeted", "language", "questionText", "reasoningValid", "studentAnswer", "studentId", "studentReasoning", "targetMisconceptionId", "topic" FROM "Attempt";
DROP TABLE "Attempt";
ALTER TABLE "new_Attempt" RENAME TO "Attempt";
CREATE UNIQUE INDEX "Attempt_generatedQuestionId_key" ON "Attempt"("generatedQuestionId");
CREATE TABLE "new_CorrectionJob" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "misconceptionRecordId" TEXT NOT NULL,
    "correctionId" TEXT NOT NULL,
    "masteryEventId" TEXT,
    "workerToken" TEXT,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "geniffySourceId" TEXT,
    "geniffyMemoryId" INTEGER,
    "errorMessage" TEXT,
    "attemptCount" INTEGER NOT NULL DEFAULT 0,
    "lastAttemptAt" DATETIME,
    "nextRetryAt" DATETIME,
    "lockExpiresAt" DATETIME,
    "exhaustedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "CorrectionJob_misconceptionRecordId_fkey" FOREIGN KEY ("misconceptionRecordId") REFERENCES "MisconceptionRecord" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "CorrectionJob_masteryEventId_fkey" FOREIGN KEY ("masteryEventId") REFERENCES "MasteryEvent" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
INSERT INTO "new_CorrectionJob" ("attemptCount", "correctionId", "createdAt", "errorMessage", "exhaustedAt", "geniffyMemoryId", "geniffySourceId", "id", "lastAttemptAt", "lockExpiresAt", "misconceptionRecordId", "nextRetryAt", "status", "updatedAt", "workerToken") SELECT "attemptCount", "correctionId", "createdAt", "errorMessage", "exhaustedAt", "geniffyMemoryId", "geniffySourceId", "id", "lastAttemptAt", "lockExpiresAt", "misconceptionRecordId", "nextRetryAt", "status", "updatedAt", "workerToken" FROM "CorrectionJob";
DROP TABLE "CorrectionJob";
ALTER TABLE "new_CorrectionJob" RENAME TO "CorrectionJob";
CREATE UNIQUE INDEX "CorrectionJob_correctionId_key" ON "CorrectionJob"("correctionId");
CREATE UNIQUE INDEX "CorrectionJob_masteryEventId_key" ON "CorrectionJob"("masteryEventId");
CREATE INDEX "CorrectionJob_misconceptionRecordId_status_idx" ON "CorrectionJob"("misconceptionRecordId", "status");
CREATE INDEX "CorrectionJob_status_nextRetryAt_idx" ON "CorrectionJob"("status", "nextRetryAt");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;

-- CreateIndex
CREATE UNIQUE INDEX "MasteryEvent_attemptId_key" ON "MasteryEvent"("attemptId");

-- CreateIndex
CREATE UNIQUE INDEX "MasteryEvent_correctionId_key" ON "MasteryEvent"("correctionId");

-- CreateIndex
CREATE INDEX "MasteryEvent_misconceptionRecordId_masteredAt_idx" ON "MasteryEvent"("misconceptionRecordId", "masteredAt");

-- CreateIndex
CREATE INDEX "ContentTranslation_language_idx" ON "ContentTranslation"("language");

-- CreateIndex
CREATE UNIQUE INDEX "ContentTranslation_sourceHash_language_key" ON "ContentTranslation"("sourceHash", "language");
