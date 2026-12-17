-- AlterTable
ALTER TABLE "CorrectionJob" ADD COLUMN "lockExpiresAt" DATETIME;
ALTER TABLE "CorrectionJob" ADD COLUMN "nextRetryAt" DATETIME;

-- CreateIndex
CREATE INDEX "CorrectionJob_status_nextRetryAt_idx" ON "CorrectionJob"("status", "nextRetryAt");
