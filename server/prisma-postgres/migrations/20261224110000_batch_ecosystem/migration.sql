ALTER TABLE "BatchMaterial" ADD COLUMN "content" TEXT;
ALTER TABLE "BatchMaterial" ADD COLUMN "kind" TEXT NOT NULL DEFAULT 'SYLLABUS';
ALTER TABLE "BatchMaterial" ADD COLUMN "uploadedById" TEXT REFERENCES "User"("id") ON DELETE SET NULL;
CREATE TABLE "BatchMessage" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "batchId" TEXT NOT NULL REFERENCES "Batch"("id") ON DELETE CASCADE,
    "senderId" TEXT NOT NULL REFERENCES "User"("id") ON DELETE CASCADE,
    "recipientId" TEXT REFERENCES "User"("id") ON DELETE CASCADE,
    "body" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "readAt" TIMESTAMP(3)
);
CREATE INDEX "BatchMessage_batchId_createdAt_idx" ON "BatchMessage"("batchId", "createdAt");
CREATE INDEX "BatchMessage_recipientId_readAt_idx" ON "BatchMessage"("recipientId", "readAt");
