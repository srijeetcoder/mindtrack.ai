import "dotenv/config";
import { execFileSync } from "node:child_process";
import path from "node:path";

export default function globalSetup(): void {
  const serverDir = path.resolve(import.meta.dirname, "../..");
  const testDatabaseUrl = "file:./mock-exams-test.db";
  process.env.DATABASE_URL = testDatabaseUrl;
  const env = {
    ...process.env,
    DATABASE_URL: testDatabaseUrl,
    NODE_ENV: "test",
  };

  execFileSync(
    process.platform === "win32" ? "npx.cmd" : "npx",
    ["prisma", "migrate", "deploy"],
    {
      cwd: serverDir,
      env,
      stdio: "pipe",
      shell: process.platform === "win32",
    }
  );
}
