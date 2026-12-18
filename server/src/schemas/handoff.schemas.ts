import { z } from "zod";
import { paginationQuerySchema } from "./common.schemas.js";

export const createHandoffSchema = z.object({
  callSessionId: z.string().min(1),
  customerId: z.string().nullable().optional(),
  reason: z.string().trim().min(3).max(1000),
  notes: z.string().trim().max(2000).nullable().optional(),
  priority: z.enum(["LOW", "NORMAL", "HIGH", "URGENT"]).optional(),
});

export const updateHandoffSchema = z.object({
  status: z.enum(["PENDING", "ASSIGNED", "RESOLVED", "CANCELLED"]).optional(),
  assignedUserId: z.string().nullable().optional(),
  notes: z.string().trim().max(2000).nullable().optional(),
  priority: z.enum(["LOW", "NORMAL", "HIGH", "URGENT"]).optional(),
});

export const listHandoffsQuerySchema = paginationQuerySchema.extend({
  status: z.enum(["PENDING", "ASSIGNED", "RESOLVED", "CANCELLED"]).optional(),
});
