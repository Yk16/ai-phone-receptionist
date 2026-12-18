import type { Request, Response } from "express";
import { getReadinessReport } from "../services/readiness.service.js";
import { sendSuccess } from "../utils/ApiResponse.js";

/**
 * GET /api/health/ready
 *
 * Returns 200 when every dependency is reachable, otherwise 503 so load
 * balancers/orchestrators stop sending traffic to this instance.
 */
export async function getReadiness(_req: Request, res: Response): Promise<void> {
  const report = await getReadinessReport();

  if (!report.ready) {
    res.status(503).json({
      success: false,
      message: "Service is not ready",
      error: {
        code: "SERVICE_UNAVAILABLE",
        details: report.checks,
      },
      data: report,
    });
    return;
  }

  sendSuccess(res, {
    message: "Service is ready",
    data: report,
  });
}
