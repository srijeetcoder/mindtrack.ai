-- CP25 user profiles (PostgreSQL twin of the SQLite migration).
CREATE TYPE "ProfileVisibility" AS ENUM ('BATCH', 'PRIVATE');
CREATE TABLE "Profile" (
    "userId" TEXT NOT NULL,
    "displayName" TEXT,
    "bio" TEXT,
    "school" TEXT,
    "classLevel" TEXT,
    "interests" TEXT NOT NULL DEFAULT '[]',
    "avatarColor" TEXT,
    "visibility" "ProfileVisibility" NOT NULL DEFAULT 'BATCH',
    "profileCompletedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "Profile_pkey" PRIMARY KEY ("userId")
);
ALTER TABLE "Profile" ADD CONSTRAINT "Profile_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE;
