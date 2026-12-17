-- CreateTable
CREATE TABLE "CorrectionJob" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "misconceptionRecordId" TEXT NOT NULL,
    "correctionId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "geniffySourceId" TEXT,
    "geniffyMemoryId" INTEGER,
    "errorMessage" TEXT,
    "attemptCount" INTEGER NOT NULL DEFAULT 0,
    "lastAttemptAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "CorrectionJob_misconceptionRecordId_fkey" FOREIGN KEY ("misconceptionRecordId") REFERENCES "MisconceptionRecord" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "CorrectionJob_correctionId_key" ON "CorrectionJob"("correctionId");

-- CreateIndex
CREATE INDEX "CorrectionJob_misconceptionRecordId_status_idx" ON "CorrectionJob"("misconceptionRecordId", "status");
