/**
 * Deterministic booking/availability parsing for the browser voice channel.
 *
 * Small local LLMs frequently answer in natural language ("I'll confirm your
 * appointment for 11 AM") without emitting the JSON action needed to actually
 * write to the database. These helpers extract concrete dates, times, caller
 * details and slot choices from the caller's words so that the server can
 * perform the real availability/booking operations itself.
 */

import { getLocalDateString } from "../utils/timezone.js";

export interface Slot {
  startTime: string;
  endTime: string;
  available?: boolean;
}

export interface AvailabilityInfo {
  date: string;
  timezone: string;
  closed?: boolean;
  slots: Slot[];
}

export interface CallerDetails {
  name: string | null;
  phone: string | null;
}

export interface ParsedTime {
  hour: number;
  minute: number;
}

const MONTHS: Record<string, number> = {
  jan: 1, january: 1,
  feb: 2, february: 2,
  mar: 3, march: 3,
  apr: 4, april: 4,
  may: 5,
  jun: 6, june: 6,
  jul: 7, july: 7,
  aug: 8, august: 8,
  sep: 9, sept: 9, september: 9,
  oct: 10, october: 10,
  nov: 11, november: 11,
  dec: 12, december: 12,
};

const WEEKDAYS: Record<string, number> = {
  sunday: 0, monday: 1, tuesday: 2, wednesday: 3,
  thursday: 4, friday: 5, saturday: 6,
};

const MONTH_NAMES = Object.keys(MONTHS).join("|");
const BOOKING_VERBS = /\b(book|booking|appointment|schedule|reserve|slot|confirm)\b/i;
const AVAILABILITY_VERBS = /\b(available|availability|slots?|free|open|timings?|times?)\b/i;

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

function addDays(dateStr: string, days: number): string {
  const [y = 1970, m = 1, d = 1] = dateStr.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d + days));
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
}

function validDate(year: number, month: number, day: number): string | null {
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const check = new Date(Date.UTC(year, month - 1, day));
  if (check.getUTCFullYear() !== year || check.getUTCMonth() + 1 !== month || check.getUTCDate() !== day) return null;
  return `${year}-${pad(month)}-${pad(day)}`;
}

export function formatFriendlyDate(date: string): string {
  const [y = 1970, m = 1, d = 1] = date.split("-").map(Number);
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "UTC",
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(new Date(Date.UTC(y, m - 1, d)));
}

export function formatLocalSlot(iso: string, timeZone: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat("en-IN", {
    timeZone,
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  }).format(date);
}

/** Strips phone numbers and dates so time regexes don't match their digits. */
function stripNonTimeNumbers(text: string): string {
  return text
    .replace(/\+?\d[\d\s-]{7,15}\d/g, " ")
    .replace(/\b\d{4}-\d{2}-\d{2}\b/g, " ")
    .replace(new RegExp(`\\b\\d{1,2}(?:st|nd|rd|th)?\\s+(?:of\\s+)?(?:${MONTH_NAMES})\\b`, "gi"), " ")
    .replace(new RegExp(`\\b(?:${MONTH_NAMES})\\s+\\d{1,2}(?:st|nd|rd|th)?\\b`, "gi"), " ");
}

/**
 * Extracts a YYYY-MM-DD date in the business timezone from natural language.
 * Supports ISO dates, "26 December", "December 26th", "today", "tomorrow",
 * "day after tomorrow", and "next <weekday>".
 */
export function parseDateInText(
  text: string,
  now: Date = new Date(),
  timeZone = "Asia/Kolkata",
): string | null {
  const iso = text.match(/\b(\d{4})-(\d{2})-(\d{2})\b/);
  if (iso) return validDate(Number(iso[1]), Number(iso[2]), Number(iso[3]));

  const dayFirst = text.match(new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?(${MONTH_NAMES})\\b`, "i"));
  if (dayFirst) {
    const year = Number(getLocalDateString(now, timeZone).split("-")[0] ?? 1970);
    return validDate(year, MONTHS[dayFirst[2]?.toLowerCase() ?? ""] ?? 0, Number(dayFirst[1]));
  }

  const monthFirst = text.match(new RegExp(`\\b(${MONTH_NAMES})\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b`, "i"));
  if (monthFirst) {
    const year = Number(getLocalDateString(now, timeZone).split("-")[0] ?? 1970);
    return validDate(year, MONTHS[monthFirst[1]?.toLowerCase() ?? ""] ?? 0, Number(monthFirst[2]));
  }

  const today = getLocalDateString(now, timeZone);
  if (/\bday after tomorrow\b/i.test(text)) return addDays(today, 2);
  if (/\btomorrow\b/i.test(text)) return addDays(today, 1);
  if (/\btoday\b/i.test(text)) return today;

  const weekday = text.match(new RegExp(`\\b(?:next|this|on)\\s+(${Object.keys(WEEKDAYS).join("|")})\\b`, "i"));
  if (weekday) {
    const target = WEEKDAYS[weekday[1]?.toLowerCase() ?? ""];
    if (target !== undefined) {
      const current = new Date(`${today}T00:00:00Z`).getUTCDay();
      let delta = (target - current + 7) % 7;
      if (delta === 0) delta = 7;
      return addDays(today, delta);
    }
  }

  return null;
}

/** Extracts a local wall-clock time such as "11 am", "11:30", "2 pm". */
export function parseTimeInText(text: string): ParsedTime | null {
  const cleaned = stripNonTimeNumbers(text);
  const match = cleaned.match(/\b(\d{1,2})(?::(\d{2}))?\s*(a\.?m\.?|p\.?m\.?)?\b/i);
  if (!match) return null;

  let hour = Number(match[1]);
  const minute = match[2] !== undefined ? Number(match[2]) : 0;
  const meridiem = match[3]?.toLowerCase().replace(/\./g, "");
  if (hour > 23 || minute > 59) return null;

  if (meridiem === "pm" && hour < 12) hour += 12;
  if (meridiem === "am" && hour === 12) hour = 0;
  // Without am/pm, assume business hours (9-18), otherwise shift 1-7 to afternoon.
  if (!meridiem && hour >= 1 && hour <= 7) hour += 12;

  return { hour, minute };
}

export function parseCallerDetails(text: string, existing?: CallerDetails): CallerDetails {
  let name = existing?.name ?? null;
  let phone = existing?.phone ?? null;

  const phoneMatch = text.match(/(?:\+?\d[\d\s-]{7,15}\d)/);
  if (phoneMatch) phone = phoneMatch[0].trim();

  const nameMatch = text.match(
    /(?:my name is|name is|i am|i'm|this is|caller is)\s+([A-Za-z][A-Za-z .'-]{0,49}?)(?=\s*(?:,|\.|and\b|my\b|phone\b|number\b|for\b|to\b|on\b|at\b|$))/i,
  );
  if (nameMatch) {
    const candidate = (nameMatch[1] ?? "").trim().replace(/\s+/g, " ");
    if (!/\b(appointment|booking|calling|caller|user|test|available|book)\b/i.test(candidate)) {
      name = candidate;
    }
  }

  return { name, phone };
}

/** True when the caller asks which slots are available on a given day. */
export function isAvailabilityRequest(text: string): boolean {
  return AVAILABILITY_VERBS.test(text) && /\b(when|what|which|any|do you have|are there|check|see|show|tell|list|slots?|available)\b/i.test(text);
}

/** True when the caller clearly wants to book / confirm a slot. */
export function isBookingRequest(text: string): boolean {
  return BOOKING_VERBS.test(text);
}

export interface SlotChoice {
  index: number;
  slot: Slot;
}

/**
 * Matches a caller's slot choice ("11 am", "11:00", "the 11:30 one",
 * "second slot") against the actual available slots from the last lookup.
 */
export function matchSlotChoice(text: string, availability: AvailabilityInfo | null): SlotChoice | null {
  if (!availability) return null;
  const slots = availability.slots.filter((s) => s.available !== false);
  if (slots.length === 0) return null;

  const ordinal = text.match(/\b(first|second|third|fourth|fifth|1st|2nd|3rd|4th|5th)\s+(?:slot|option|one|time)\b/i);
  if (ordinal) {
    const map: Record<string, number> = { first: 0, "1st": 0, second: 1, "2nd": 1, third: 2, "3rd": 2, fourth: 3, "4th": 3, fifth: 4, "5th": 4 };
    const index = map[(ordinal[1] ?? "").toLowerCase()];
    if (index !== undefined && slots[index]) return { index, slot: slots[index] };
  }

  const time = parseTimeInText(text);
  if (!time) return null;

  let best: { index: number; slot: Slot; distance: number } | null = null;
  for (let index = 0; index < slots.length; index += 1) {
    const slot = slots[index]!;
    const parts = getLocalTimeParts(slot.startTime, availability.timezone);
    if (!parts) continue;
    let distance: number;
    // If the caller said "11:30" require minutes to match; "11 am" can match 11:00 or 11:30.
    if (time.minute !== 0) {
      if (parts.minute !== time.minute) continue;
      distance = Math.abs(parts.hour - time.hour) * 60;
    } else {
      distance = Math.abs(parts.hour * 60 + parts.minute - time.hour * 60);
    }
    if (distance > 30) continue;
    if (!best || distance < best.distance) best = { index, slot, distance };
  }

  return best;
}

/** Finds the available slot that best matches a wall-clock time in the business timezone. */
export function findSlotForTime(availability: AvailabilityInfo, time: ParsedTime): SlotChoice | null {
  const slots = availability.slots.filter((s) => s.available !== false);
  let best: { index: number; slot: Slot; distance: number } | null = null;
  for (let index = 0; index < slots.length; index += 1) {
    const slot = slots[index]!;
    const parts = getLocalTimeParts(slot.startTime, availability.timezone);
    if (!parts) continue;
    if (time.minute !== 0 && parts.minute !== time.minute) continue;
    const distance = Math.abs(parts.hour * 60 + parts.minute - (time.hour * 60 + time.minute));
    if (distance > 30) continue;
    if (!best || distance < best.distance) best = { index, slot, distance };
  }
  return best;
}

export function getLocalTimeParts(iso: string, timeZone: string): ParsedTime | null {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const hour = Number(parts.find((p) => p.type === "hour")?.value ?? "NaN");
  const minute = Number(parts.find((p) => p.type === "minute")?.value ?? "NaN");
  if (Number.isNaN(hour) || Number.isNaN(minute)) return null;
  return { hour, minute };
}

/** Detects an unbacked claim that an appointment was booked/confirmed. */
export function claimsBookingConfirmation(text: string): boolean {
  return /\b(your appointment (?:has been |is )?(?:confirmed|booked|scheduled|set)|i (?:have|'ve|will|shall) (?:confirm|confirmed|book|booked|scheduled) your appointment|appointment is (?:confirmed|booked)|(?:confirmed|booked) for \d|successfully (?:booked|confirmed|scheduled))\b/i.test(text);
}

export function buildSlotListReply(date: string, timezone: string, slots: Slot[], max = 6): string {
  const available = slots.filter((s) => s.available !== false);
  if (available.length === 0) {
    return `Sorry, there are no available slots on ${formatFriendlyDate(date)}. Would you like to try another day?`;
  }
  const preview = available.slice(0, max).map((s) => formatLocalSlot(s.startTime, timezone));
  const more = available.length > max ? ` and ${available.length - max} more` : "";
  return `Available slots on ${formatFriendlyDate(date)}: ${preview.join(", ")}${more}. Which time would you like?`;
}
