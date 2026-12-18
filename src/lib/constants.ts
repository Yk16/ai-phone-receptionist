import type {
  AppointmentStatus,
  CallChannel,
  CallStatus,
  HandoffPriority,
  HandoffStatus,
} from "./types";

export const DAY_NAMES = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
] as const;

export const APPOINTMENT_STATUSES: AppointmentStatus[] = [
  "PENDING",
  "CONFIRMED",
  "COMPLETED",
  "CANCELLED",
  "RESCHEDULED",
];

export const CALL_STATUSES: CallStatus[] = [
  "INITIATED",
  "IN_PROGRESS",
  "COMPLETED",
  "FAILED",
  "ABANDONED",
];

export const CALL_CHANNELS: CallChannel[] = ["BROWSER", "PHONE", "WHATSAPP"];

export const HANDOFF_STATUSES: HandoffStatus[] = [
  "PENDING",
  "ASSIGNED",
  "RESOLVED",
  "CANCELLED",
];

export const HANDOFF_PRIORITIES: HandoffPriority[] = [
  "LOW",
  "NORMAL",
  "HIGH",
  "URGENT",
];

const neutral = "bg-slate-100 text-slate-700 ring-slate-200";
const success = "bg-emerald-50 text-emerald-700 ring-emerald-200";
const warning = "bg-amber-50 text-amber-700 ring-amber-200";
const danger = "bg-rose-50 text-rose-700 ring-rose-200";
const info = "bg-sky-50 text-sky-700 ring-sky-200";
const violet = "bg-violet-50 text-violet-700 ring-violet-200";

export const appointmentStatusStyles: Record<AppointmentStatus, string> = {
  PENDING: warning,
  CONFIRMED: success,
  COMPLETED: info,
  CANCELLED: danger,
  RESCHEDULED: violet,
};

export const callStatusStyles: Record<CallStatus, string> = {
  INITIATED: neutral,
  IN_PROGRESS: info,
  COMPLETED: success,
  FAILED: danger,
  ABANDONED: warning,
};

export const handoffStatusStyles: Record<HandoffStatus, string> = {
  PENDING: warning,
  ASSIGNED: info,
  RESOLVED: success,
  CANCELLED: neutral,
};

export const handoffPriorityStyles: Record<HandoffPriority, string> = {
  LOW: neutral,
  NORMAL: info,
  HIGH: warning,
  URGENT: danger,
};

export const sentimentStyles: Record<string, string> = {
  POSITIVE: success,
  NEUTRAL: neutral,
  NEGATIVE: danger,
};

export function titleCase(value: string): string {
  return value
    .toLowerCase()
    .split("_")
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}
