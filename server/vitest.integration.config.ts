import { defineConfig } from "vitest/config";

/**
 * Integration tests talk to the real PostgreSQL instance from
 * docker-compose.yml and are kept out of the default `npm test` run.
 *
 * Prerequisites:  docker compose up -d  &&  npm run db:migrate
 */
export default defineConfig({
  test: {
    environment: "node",
    include: ["tests/**/*.integration.test.ts"],
    env: {
      NODE_ENV: "test",
      LOG_LEVEL: "silent",
    },
    // Database checks are fast, but a container wake-up can be slow.
    hookTimeout: 20_000,
    testTimeout: 20_000,
    clearMocks: true,
    restoreMocks: true,
  },
});
