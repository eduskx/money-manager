import { fileURLToPath } from "node:url";

import { defineConfig } from "vitest/config";

// Integration tests against a real, throwaway PostgreSQL database
// (`npm run test:db`). They prove what mocks cannot: that the Prisma filters
// really keep one household's data away from everyone else.
//
// TEST_DATABASE_URL must point at a database that may be wiped. The setup
// file refuses to run without it, so these tests can never touch the
// database from .env.
export default defineConfig({
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  test: {
    environment: "node",
    include: ["src/**/*.db.test.ts"],
    globalSetup: ["./src/test/db-global-setup.ts"],
    // One database, so test files must not run in parallel.
    fileParallelism: false,
    hookTimeout: 60_000,
    // The Prisma client in the test workers reads DATABASE_URL.
    env: {
      DATABASE_URL: process.env.TEST_DATABASE_URL ?? "",
      DIRECT_URL: process.env.TEST_DATABASE_URL ?? "",
      AUTH_SECRET: "test-secret",
    },
  },
});
