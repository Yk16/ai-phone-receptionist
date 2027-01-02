import { z } from "zod";
import { isoDateTimeSchema, paginationQuerySchema } from "./common.schemas.js";

export const createCallSessionSchema = z.object({
  customerId: z.string().nullable().optional(),
  sessionId: z.string().trim().min(1).max(200),
  channel: z.enum(["BROWSER", "PHONE", "WHATSAPP"]).default("BROWSER"),
  status: z.enum(["INITIATED", "IN_PROGRESS", "COMPLETED", "FAILED", "ABANDONED"]).optional(),
  metadata: z.record(z.string(), z.unknown()).optional(),
});

export const updateCallSessionSchema = z.object({
  status: z.enum(["INITIATED", "IN_PROGRESS", "COMPLETED", "FAILED", "ABANDONED"]).optional(),
  endedAt: isoDateTimeSchema.nullable().optional(),
  durationSeconds: z.number().int().min(0).nullable().optional(),
  summary: z.string().trim().max(4000).nullable().optional(),
  sentiment: z.enum(["POSITIVE", "NEUTRAL", "NEGATIVE"]).nullable().optional(),
  metadata: z.record(z.string(), z.unknown()).optional(),
});

export const appendMessageSchema = z.object({
  role: z.enum(["USER", "ASSISTANT", "SYSTEM", "TOOL"]),
  content: z.string().trim().min(1).max(8000),
  metadata: z.record(z.string(), z.unknown()).optional(),
  timestamp: isoDateTimeSchema.optional(),
});

export const listCallsQuerySchema = paginationQuerySchema.extend({
  live: z.enum(["true", "false"]).optional(),
  search: z.string().trim().min(1).max(100).optional(),
  status: z.enum(["INITIATED", "IN_PROGRESS", "COMPLETED", "FAILED", "ABANDONED"]).optional(),
  channel: z.enum(["BROWSER", "PHONE", "WHATSAPP"]).optional(),
});
