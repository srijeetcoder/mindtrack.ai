-- The mock_exams migration created difficulty/status as TEXT (copied from
-- SQLite), but the PostgreSQL schema declares them as enums. Create the
-- enum types and convert the columns so Prisma can use them.
CREATE TYPE "MockExamStatus" AS ENUM ('IN_PROGRESS', 'SUBMITTED');
CREATE TYPE "MockExamDifficulty" AS ENUM ('EASY', 'MEDIUM', 'HARD');

ALTER TABLE "MockExam" ALTER COLUMN "status" DROP DEFAULT;
ALTER TABLE "MockExam"
  ALTER COLUMN "difficulty" TYPE "MockExamDifficulty" USING "difficulty"::"MockExamDifficulty",
  ALTER COLUMN "status" TYPE "MockExamStatus" USING "status"::"MockExamStatus";
ALTER TABLE "MockExam" ALTER COLUMN "status" SET DEFAULT 'IN_PROGRESS';

ALTER TABLE "MockExamQuestion"
  ALTER COLUMN "difficulty" TYPE "MockExamDifficulty" USING "difficulty"::"MockExamDifficulty";
