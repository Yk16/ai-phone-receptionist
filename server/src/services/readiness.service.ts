import { prisma } from "../config/database.js";
import { logger } from "../utils/logger.js";

export type DependencyState = "up" | "down";

export interface ReadinessReport {
  ready: boolean;
  checks: {
    database: DependencyState;
  };
  timestamp: string;
  details?: {
    databaseError?: string;
  };
}

/**
 * Readiness answers "can this instance serve traffic right now?".
 *
 * The liveness probe (`/api/health`) only proves the event loop is alive.
 * Readiness depends on real dependencies, starting with Postgres. Redis will be
 * added here once a client exists (Phase 3+).
 */
export async function getReadinessReport(): Promise<ReadinessReport> {
  const timestamp = new Date().toISOString();

  try {
    await prisma.$queryRaw`SELECT 1`;
  } catch (error) {
    // Prisma hides the driver error behind a generic invocation message, so
    // the full error goes to the logs and the HTTP response stays clean.
    logger.warn({ err: error }, "Readiness check failed: database unreachable");

    return {
      ready: false,
      checks: { database: "down" },
      timestamp,
      details: { databaseError: "Database is unreachable" },
    };
  }

  return {
    ready: true,
    checks: { database: "up" },
    timestamp,
  };
}
