import "dotenv/config";

// Always isolate Vitest runs to server/prisma/test.db so seeded dev.db is never modified.
process.env.DATABASE_URL = "file:./test.db";
process.env.NODE_ENV = "test";
