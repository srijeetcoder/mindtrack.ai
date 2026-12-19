-- Confidence Check: how sure the student said they were (nullable; older attempts have none).
CREATE TYPE "AttemptConfidence" AS ENUM ('SURE', 'UNSURE', 'GUESSING');
ALTER TABLE "Attempt" ADD COLUMN "confidence" "AttemptConfidence";
