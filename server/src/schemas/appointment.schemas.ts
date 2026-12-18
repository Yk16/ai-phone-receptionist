import { z } from "zod";
import { isoDateTimeSchema, paginationQuerySchema } from "./common.schemas.js";

const base = z.object({
  customerId: z.string().min(1),
  serviceId: z.string().min(1).nullable().optional(),
  title: z.string().trim().min(2).max(160),
  description: z.string().trim().max(2000).nullable().optional(),
  startTime: isoDateTimeSchema,
  endTime: isoDateTimeSchema,
  status: z.enum(["PENDING", "CONFIRMED", "CANCELLED", "COMPLETED", "RESCHEDULED"]).optional(),
});

export const createAppointmentSchema = base;
export const updateAppointmentSchema = base.partial().refine(
  (value) => Object.keys(value).length > 0,
  "At least one field must be provided",
);

export const listAppointmentsQuerySchema = paginationQuerySchema.extend({
  status: z.enum(["PENDING", "CONFIRMED", "CANCELLED", "COMPLETED", "RESCHEDULED"]).optional(),
  customerId: z.string().optional(),
  from: isoDateTimeSchema.optional(),
  to: isoDateTimeSchema.optional(),
});

export const availabilityQuerySchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  serviceId: z.string().optional(),
});
