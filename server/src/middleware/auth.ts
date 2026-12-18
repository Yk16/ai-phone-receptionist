import type { NextFunction, Request, Response } from "express";
import { prisma } from "../config/database.js";
import { ApiError } from "../utils/ApiError.js";
import { getAccessTokenFromRequest, verifyAccessToken } from "../utils/auth.js";
import type { UserRole } from "../generated/prisma/client.js";

export async function requireAuth(
  req: Request,
  _res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const token = getAccessTokenFromRequest(req);
    if (!token) {
      throw ApiError.unauthorized("Authentication required");
    }

    const payload = verifyAccessToken(token);
    if (payload.type !== "access") {
      throw ApiError.unauthorized("Invalid authentication token");
    }

    const user = await prisma.user.findUnique({
      where: { id: payload.sub },
      select: {
        id: true,
        businessId: true,
        role: true,
        email: true,
        name: true,
        isActive: true,
      },
    });

    if (!user || !user.isActive || user.businessId !== payload.businessId) {
      throw ApiError.unauthorized("Account is not active");
    }

    req.auth = {
      id: user.id,
      businessId: user.businessId,
      role: user.role,
      email: user.email,
      name: user.name,
    };
    next();
  } catch (error) {
    next(error);
  }
}

export function requireRole(...roles: UserRole[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.auth) {
      next(ApiError.unauthorized("Authentication required"));
      return;
    }
    if (!roles.includes(req.auth.role)) {
      next(ApiError.forbidden("You do not have permission to perform this action"));
      return;
    }
    next();
  };
}
