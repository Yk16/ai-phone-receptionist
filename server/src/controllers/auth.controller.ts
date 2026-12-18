import type { Request, Response } from "express";
import { asyncHandler } from "../utils/asyncHandler.js";
import { sendSuccess } from "../utils/ApiResponse.js";
import { ApiError } from "../utils/ApiError.js";
import {
  clearAuthCookies,
  getRefreshTokenFromRequest,
  setAccessCookie,
  setAuthCookies,
} from "../utils/auth.js";
import * as authService from "../services/auth.service.js";

export const register = asyncHandler(async (req: Request, res: Response) => {
  const result = await authService.register(req.body);
  setAuthCookies(res, result.tokens);
  sendSuccess(res, {
    statusCode: 201,
    message: "Account created",
    data: { user: result.user, business: result.business, tokens: result.tokens },
  });
});

export const login = asyncHandler(async (req: Request, res: Response) => {
  const result = await authService.login(req.body);
  setAuthCookies(res, result.tokens);
  sendSuccess(res, {
    message: "Logged in",
    data: { user: result.user, tokens: result.tokens },
  });
});

export const refresh = asyncHandler(async (req: Request, res: Response) => {
  const refreshToken = getRefreshTokenFromRequest(req);
  if (!refreshToken) throw ApiError.unauthorized("Refresh token is required");
  const result = await authService.refreshSession(refreshToken);
  setAccessCookie(res, result.accessToken);
  sendSuccess(res, { message: "Session refreshed", data: result });
});

export const logout = asyncHandler(async (_req: Request, res: Response) => {
  clearAuthCookies(res);
  sendSuccess(res, { message: "Logged out" });
});

export const me = asyncHandler(async (req: Request, res: Response) => {
  if (!req.auth) throw ApiError.unauthorized();
  const user = await authService.getMe(req.auth.id);
  sendSuccess(res, { message: "Current user", data: user });
});
