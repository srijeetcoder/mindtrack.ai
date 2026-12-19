-- Confidence Check: how sure the student said they were (nullable; older attempts have none).
ALTER TABLE "Attempt" ADD COLUMN "confidence" TEXT;
