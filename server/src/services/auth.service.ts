import { prisma } from "../config/database.js";
import { ApiError } from "../utils/ApiError.js";
import {
  hashPassword,
  signAccessToken,
  signRefreshToken,
  verifyPassword,
  verifyRefreshToken,
} from "../utils/auth.js";
import type { LoginInput, RegisterInput } from "../schemas/auth.schemas.js";

const DEFAULT_HOURS = [
  { dayOfWeek: 0, openTime: "00:00", closeTime: "00:00", isClosed: true },
  { dayOfWeek: 1, openTime: "09:00", closeTime: "18:00", isClosed: false },
  { dayOfWeek: 2, openTime: "09:00", closeTime: "18:00", isClosed: false },
  { dayOfWeek: 3, openTime: "09:00", closeTime: "18:00", isClosed: false },
  { dayOfWeek: 4, openTime: "09:00", closeTime: "18:00", isClosed: false },
  { dayOfWeek: 5, openTime: "09:00", closeTime: "18:00", isClosed: false },
  { dayOfWeek: 6, openTime: "10:00", closeTime: "14:00", isClosed: false },
];

function toAuthUser(user: {
  id: string;
  businessId: string;
  role: "ADMIN" | "RECEPTIONIST";
  email: string;
  name: string;
}) {
  return user;
}

function issueTokens(user: { id: string; businessId: string; role: "ADMIN" | "RECEPTIONIST"; email: string }) {
  const accessToken = signAccessToken({
    sub: user.id,
    businessId: user.businessId,
    role: user.role,
    email: user.email,
  });
  const refreshToken = signRefreshToken({
    sub: user.id,
    businessId: user.businessId,
    tokenVersion: 1,
  });
  return { accessToken, refreshToken };
}

export async function register(input: RegisterInput) {
  const existing = await prisma.user.findFirst({
    where: { email: input.email },
    select: { id: true },
  });
  // Email can exist in another business by schema, but for simple onboarding we keep it clear.
  // If same email exists, require login; this avoids confusion.
  if (existing) {
    throw ApiError.conflict("An account with this email already exists");
  }

  const passwordHash = await hashPassword(input.password);

  const result = await prisma.$transaction(async (tx) => {
    const business = await tx.business.create({
      data: {
        name: input.businessName,
        timezone: input.timezone,
        settings: {
          create: {
            greetingMessage: `Thank you for calling ${input.businessName}. How can I help you today?`,
          },
        },
        businessHours: { create: DEFAULT_HOURS },
      },
    });

    const user = await tx.user.create({
      data: {
        businessId: business.id,
        name: input.ownerName,
        email: input.email,
        passwordHash,
        role: "ADMIN",
      },
      select: { id: true, businessId: true, role: true, email: true, name: true },
    });

    return { business, user };
  });

  const tokens = issueTokens(result.user);
  return { user: toAuthUser(result.user), business: result.business, tokens };
}

export async function login(input: LoginInput) {
  const users = await prisma.user.findMany({
    where: {
      email: input.email,
      ...(input.businessId ? { businessId: input.businessId } : {}),
    },
    select: {
      id: true,
      businessId: true,
      role: true,
      email: true,
      name: true,
      passwordHash: true,
      isActive: true,
    },
    take: 2,
  });

  if (users.length > 1 && !input.businessId) {
    throw ApiError.badRequest("Multiple accounts use this email. Please specify businessId.");
  }
  const user = users[0];

  if (!user || !user.isActive) {
    throw ApiError.unauthorized("Invalid email or password");
  }

  const ok = await verifyPassword(input.password, user.passwordHash);
  if (!ok) {
    throw ApiError.unauthorized("Invalid email or password");
  }

  await prisma.user.update({
    where: { id: user.id },
    data: { lastLoginAt: new Date() },
  });

  const tokens = issueTokens(user);
  const { passwordHash: _passwordHash, isActive: _isActive, ...safeUser } = user;
  return { user: safeUser, tokens };
}

export async function refreshSession(refreshToken: string) {
  const payload = verifyRefreshToken(refreshToken);
  if (payload.type !== "refresh") {
    throw ApiError.unauthorized("Invalid refresh token");
  }

  const user = await prisma.user.findUnique({
    where: { id: payload.sub },
    select: { id: true, businessId: true, role: true, email: true, name: true, isActive: true },
  });

  if (!user || !user.isActive || user.businessId !== payload.businessId) {
    throw ApiError.unauthorized("Session is no longer valid");
  }

  const accessToken = signAccessToken({
    sub: user.id,
    businessId: user.businessId,
    role: user.role,
    email: user.email,
  });
  return { accessToken, user: toAuthUser(user) };
}

export async function getMe(userId: string) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      businessId: true,
      role: true,
      email: true,
      name: true,
      isActive: true,
      createdAt: true,
      lastLoginAt: true,
      business: { select: { id: true, name: true, timezone: true } },
    },
  });
  if (!user || !user.isActive) throw ApiError.unauthorized("Account is not active");
  return user;
}
