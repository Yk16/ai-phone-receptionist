import { Router } from "express";
import { getHealth } from "../controllers/health.controller.js";
import { getReadiness } from "../controllers/readiness.controller.js";

export const healthRouter = Router();

/**
 * GET /api/health
 * Public liveness probe. Must stay fast and must not require authentication.
 */
healthRouter.get("/", getHealth);

/**
 * GET /api/health/ready
 * Dependency probe (Postgres today, Redis later). 200 = ready, 503 = not.
 */
healthRouter.get("/ready", getReadiness);
