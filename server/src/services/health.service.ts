import { env } from "../config/env.js";

const APP_NAME = "AI Receptionist API";
const APP_VERSION = process.env.npm_package_version ?? "0.1.0";
const startedAt = new Date();

export interface HealthStatus {
  status: "ok";
  service: string;
  version: string;
  environment: string;
  uptimeSeconds: number;
  startedAt: string;
  timestamp: string;
}

/**
 * Liveness information only: "the process is up and serving requests".
 *
 * Database/Redis readiness checks are intentionally NOT part of this service
 * yet. They belong in Phase 2, once those dependencies exist, and will be
 * exposed as a separate readiness endpoint so `/api/health` can stay a cheap
 * probe for load balancers and containers.
 */
export function getHealthStatus(): HealthStatus {
  return {
    status: "ok",
    service: APP_NAME,
    version: APP_VERSION,
    environment: env.nodeEnv,
    uptimeSeconds: Math.round(process.uptime()),
    startedAt: startedAt.toISOString(),
    timestamp: new Date().toISOString(),
  };
}
