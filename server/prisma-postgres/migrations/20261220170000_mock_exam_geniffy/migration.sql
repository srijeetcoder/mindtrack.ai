ALTER TABLE "MockExam" ADD COLUMN "geniffySyncStatus" TEXT NOT NULL DEFAULT 'PENDING';
ALTER TABLE "MockExam" ADD COLUMN "geniffySourceId" TEXT;
ALTER TABLE "MockExam" ADD COLUMN "geniffyMemoryId" TEXT;
ALTER TABLE "MockExam" ADD COLUMN "geniffySyncError" TEXT;
ALTER TABLE "MockExam" ADD COLUMN "geniffySyncedAt" TIMESTAMP(3);
