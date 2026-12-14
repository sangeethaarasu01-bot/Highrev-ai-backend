import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    setupFiles: ["tests/setup.ts"],
    // One mongod repl-set per suite; parallel workers exhaust Windows resources and trigger mongod fassert failures.
    maxWorkers: 1,
    minWorkers: 1,
    fileParallelism: false,
    hookTimeout: 600_000,
    testTimeout: 120_000,
  },
});