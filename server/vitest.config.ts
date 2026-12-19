import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    globalSetup: ["./src/test/globalSetup.ts"],
    setupFiles: ["./src/test/setup.ts"],
    // DB-backed suites run in parallel against one SQLite file; the 5s
    // default produced load-related timeouts unrelated to assertions.
    testTimeout: 20_000,
    hookTimeout: 30_000,
  },
});
