import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const root = fileURLToPath(new URL(".", import.meta.url));

export default defineConfig({
  resolve: {
    alias: {
      "@": root,
      // `server-only` throws outside React Server Components; tests are server code anyway.
      "server-only": `${root}tests/stubs/server-only.ts`,
    },
  },
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    setupFiles: ["dotenv/config"],
    testTimeout: 30_000,
    // DB tests run one file at a time: `prisma dev` (PGlite) is single-session, and parallel
    // worker processes would interleave their statements.
    fileParallelism: process.env.RUN_DB_TESTS !== "1",
  },
});
