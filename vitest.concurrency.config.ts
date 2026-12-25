import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  resolve: { alias: { "@": path.resolve(__dirname), "server-only": path.resolve(__dirname, "tests/stub-empty.ts") } },
  test: { include: ["tests/concurrency/**/*.test.ts"], testTimeout: 90000, hookTimeout: 120000, fileParallelism: false },
});
