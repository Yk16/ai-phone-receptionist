import bcrypt from "bcryptjs";
import jwt, { type SignOptions } from "jsonwebtoken";
import type { Response } from "express";
import { env } from "../config/env.js";
import type { UserRole } from "../generated/prisma/client.js";

export interface AccessTokenPayload {
  sub: string;
  businessId: string;
  role: UserRole;
  email: string;
  type: "access";
}

export interface VoiceTokenPayload {
  sub: string;
  businessId: string;
  role: UserRole;
  email: string;
  type: "voice";
}

export interface RefreshTokenPayload {
  sub: string;
  businessId: string;
  type: "refresh";
  tokenVersion: number;
}

const ACCESS_COOKIE = "ai_receptionist_access";
const REFRESH_COOKIE = "ai_receptionist_refresh";

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, 12);
}

export async function verifyPassword(
  password: string,
  passwordHash: string,
): Promise<boolean> {
  return bcrypt.compare(password, passwordHash);
}

export function signAccessToken(payload: Omit<AccessTokenPayload, "type">): string {
  const options: SignOptions = { expiresIn: env.jwtAccessExpiresIn as SignOptions["expiresIn"] };
  return jwt.sign({ ...payload, type: "access" }, env.jwtAccessSecret, options);
}

export function signRefreshToken(
  payload: Omit<RefreshTokenPayload, "type">,
): string {
  const options: SignOptions = { expiresIn: env.jwtRefreshExpiresIn as SignOptions["expiresIn"] };
  return jwt.sign({ ...payload, type: "refresh" }, env.jwtRefreshSecret, options);
}

export function verifyAccessToken(token: string): AccessTokenPayload {
  return jwt.verify(token, env.jwtAccessSecret) as AccessTokenPayload;
}

export function signVoiceToken(payload: Omit<VoiceTokenPayload, "type">): string {
  const options: SignOptions = { expiresIn: "5m" as SignOptions["expiresIn"] };
  return jwt.sign({ ...payload, type: "voice" }, env.jwtAccessSecret, options);
}

export function verifyVoiceToken(token: string): VoiceTokenPayload {
  return jwt.verify(token, env.jwtAccessSecret) as VoiceTokenPayload;
}

export function verifyRefreshToken(token: string): RefreshTokenPayload {
  return jwt.verify(token, env.jwtRefreshSecret) as RefreshTokenPayload;
}

function baseCookieOptions(maxAgeMs: number) {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: env.authCookieSecure || env.isProduction,
    path: "/",
    maxAge: maxAgeMs,
  };
}

export function setAuthCookies(
  res: Response,
  tokens: { accessToken: string; refreshToken: string },
): void {
  res.cookie(ACCESS_COOKIE, tokens.accessToken, baseCookieOptions(15 * 60 * 1000));
  res.cookie(REFRESH_COOKIE, tokens.refreshToken, baseCookieOptions(7 * 24 * 60 * 60 * 1000));
}

export function setAccessCookie(res: Response, accessToken: string): void {
  res.cookie(ACCESS_COOKIE, accessToken, baseCookieOptions(15 * 60 * 1000));
}

export function clearAuthCookies(res: Response): void {
  res.clearCookie(ACCESS_COOKIE, { path: "/" });
  res.clearCookie(REFRESH_COOKIE, { path: "/" });
}

export function getAccessTokenFromRequest(req: {
  cookies?: Record<string, unknown>;
  headers: Record<string, unknown>;
}): string | null {
  const cookieToken = req.cookies?.[ACCESS_COOKIE];
  if (typeof cookieToken === "string" && cookieToken) return cookieToken;
  const auth = req.headers.authorization;
  if (typeof auth === "string" && auth.startsWith("Bearer ")) {
    return auth.slice("Bearer ".length).trim() || null;
  }
  return null;
}

export function getRefreshTokenFromRequest(req: {
  cookies?: Record<string, unknown>;
  body?: unknown;
}): string | null {
  const cookieToken = req.cookies?.[REFRESH_COOKIE];
  if (typeof cookieToken === "string" && cookieToken) return cookieToken;
  const body = req.body as { refreshToken?: unknown } | undefined;
  if (typeof body?.refreshToken === "string" && body.refreshToken) return body.refreshToken;
  return null;
}

export const cookieNames = { ACCESS_COOKIE, REFRESH_COOKIE };
