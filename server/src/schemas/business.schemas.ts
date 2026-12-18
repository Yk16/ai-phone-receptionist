import { z } from "zod";

export const updateBusinessSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  description: z.string().trim().max(2000).nullable().optional(),
  email: z.string().trim().email().nullable().optional(),
  phone: z.string().trim().max(40).nullable().optional(),
  address: z.string().trim().max(300).nullable().optional(),
  timezone: z.string().trim().min(1).optional(),
  isActive: z.boolean().optional(),
});

export const updateBusinessSettingsSchema = z.object({
  appointmentDuration: z.number().int().min(5).max(480).optional(),
  bufferMinutes: z.number().int().min(0).max(120).optional(),
  maxAdvanceDays: z.number().int().min(1).max(365).optional(),
  greetingMessage: z.string().trim().max(1000).nullable().optional(),
  afterHoursMessage: z.string().trim().max(1000).nullable().optional(),
  voiceSettings: z.record(z.string(), z.unknown()).optional(),
  aiSettings: z.record(z.string(), z.unknown()).optional(),
  notificationSettings: z.record(z.string(), z.unknown()).optional(),
});

export const businessHoursSchema = z.object({
  hours: z
    .array(
      z.object({
        dayOfWeek: z.number().int().min(0).max(6),
        openTime: z.string().regex(/^\d{2}:\d{2}$/),
        closeTime: z.string().regex(/^\d{2}:\d{2}$/),
        isClosed: z.boolean(),
      }),
    )
    .length(7),
});

export const serviceSchema = z.object({
  name: z.string().trim().min(2).max(120),
  description: z.string().trim().max(1000).nullable().optional(),
  durationMinutes: z.number().int().min(5).max(480).default(30),
  priceInPaise: z.number().int().min(0).nullable().optional(),
  isActive: z.boolean().optional(),
});

export const faqSchema = z.object({
  question: z.string().trim().min(4).max(500),
  answer: z.string().trim().min(1).max(4000),
  category: z.string().trim().max(100).nullable().optional(),
  sortOrder: z.number().int().min(0).optional(),
  isActive: z.boolean().optional(),
});
