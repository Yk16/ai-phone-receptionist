import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../generated/prisma/client.js";
import { env } from "./env.js";
import { logger } from "../utils/logger.js";

/**
 * Single Prisma client for the process.
 *
 * Why a singleton:
 * - Prisma manages a connection pool underneath. Creating several clients
 *   during dev hot-reloads leaks pools and eventually exhausts Postgres
 *   connections. The global cache survives module reloads.
 * - Services, routes and (later) AI tool handlers all import this one object.
 *
 * Prisma 7 requires a driver adapter; we use the official `pg` adapter with
 * the validated DATABASE_URL.
 */
const globalForPrisma = globalThis as unknown as {
  prisma?: PrismaClient;
};

function createPrismaClient(): PrismaClient {
  const adapter = new PrismaPg({ connectionString: env.databaseUrl });

  return new PrismaClient({
    adapter,
    // Query logging is useful while developing, noisy and slow otherwise.
    log: env.isDevelopment ? ["warn", "error"] : ["error"],
  });
}

export const prisma: PrismaClient =
  globalForPrisma.prisma ?? createPrismaClient();

if (!env.isProduction) {
  globalForPrisma.prisma = prisma;
}

export async function connectDatabase(): Promise<void> {
  await prisma.$connect();
  logger.info("Database connection pool ready");
}

export async function disconnectDatabase(): Promise<void> {
  await prisma.$disconnect();
  logger.info("Database connection closed");
}
