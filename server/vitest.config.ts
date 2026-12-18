import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    exclude: ["tests/**/*.integration.test.ts", "node_modules", "dist"],
    env: {
      NODE_ENV: "test",
      LOG_LEVEL: "silent",
      // Unit tests never touch the database, but env validation requires a
      // well-formed URL. This placeholder is ignored unless a test queries.
      DATABASE_URL:
        process.env.DATABASE_URL ??
        "postgresql://receptionist:receptionist_dev_password@localhost:5433/ai_receptionist?schema=public",
    },
    clearMocks: true,
    restoreMocks: true,
  },
});
