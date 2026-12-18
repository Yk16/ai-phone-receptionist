import type { Request, Response } from "express";
import { asyncHandler } from "../utils/asyncHandler.js";
import { sendSuccess } from "../utils/ApiResponse.js";
import { ApiError } from "../utils/ApiError.js";
import { getDashboardSummary } from "../services/dashboard.service.js";

export const summary = asyncHandler(async (req: Request, res: Response) => {
  if (!req.auth) throw ApiError.unauthorized();
  sendSuccess(res, { message: "Dashboard summary", data: await getDashboardSummary(req.auth.businessId) });
});
