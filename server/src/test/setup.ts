import "dotenv/config";

// Always isolate Vitest runs to server/prisma/test.db so seeded dev.db is never modified.
process.env.DATABASE_URL = "file:./test.db";
process.env.NODE_ENV = "test";
// Keep bounded-retry backoff instant in tests (production caps unchanged).
process.env.MINDTRACK_RETRY_BASE_DELAY_MS = "1";
process.env.MINDTRACK_RETRY_MAX_ELAPSED_MS = "5000";
