import type { Request, Response } from "express";
import { getHealthStatus } from "../services/health.service.js";
import { sendSuccess } from "../utils/ApiResponse.js";

/**
 * Controllers are thin: parse input (already validated), call a service,
 * return a response. Business logic lives in services so it can be reused by
 * the AI tools, Socket.IO handlers and future background jobs.
 */
export function getHealth(_req: Request, res: Response): void {
  sendSuccess(res, {
    message: "AI Receptionist API is running",
    data: getHealthStatus(),
  });
}
