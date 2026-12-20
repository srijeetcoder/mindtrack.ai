import "dotenv/config";
import { execFileSync } from "node:child_process";
import path from "node:path";

export default function globalSetup(): void {
  const serverDir = path.resolve(import.meta.dirname, "../..");
  // setup.ts points workers at test.db; migrate it as well as the
  // mock-exams database so both always carry the full migration history.
  const testDatabaseUrls = ["file:./mock-exams-test.db", "file:./test.db"];
  process.env.DATABASE_URL = testDatabaseUrls[0];

  for (const databaseUrl of testDatabaseUrls) {
    execFileSync(
      process.platform === "win32" ? "npx.cmd" : "npx",
      ["prisma", "migrate", "deploy"],
      {
        cwd: serverDir,
        env: { ...process.env, DATABASE_URL: databaseUrl, NODE_ENV: "test" },
        stdio: "pipe",
        shell: process.platform === "win32",
      }
    );
  }
}
