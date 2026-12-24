-- CP25 user profiles (local/finale-day migration; see prisma-postgres twin).
CREATE TABLE "Profile" (
    "userId" TEXT NOT NULL PRIMARY KEY,
    "displayName" TEXT,
    "bio" TEXT,
    "school" TEXT,
    "classLevel" TEXT,
    "interests" TEXT NOT NULL DEFAULT '[]',
    "avatarColor" TEXT,
    "visibility" TEXT NOT NULL DEFAULT 'BATCH',
    "profileCompletedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "Profile_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
