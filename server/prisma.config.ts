import "dotenv/config";
import { defineConfig } from "prisma/config";

/**
 * Prisma 7 configuration.
 *
 * The database URL is no longer allowed inline in `schema.prisma`; the CLI and
 * migrations read it from here. `dotenv/config` loads `server/.env`, so the
 * same variables the Express app uses also drive the Prisma CLI.
 */
export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
    seed: "tsx prisma/seed.ts",
  },
  datasource: {
    url: process.env.DATABASE_URL,
  },
});
