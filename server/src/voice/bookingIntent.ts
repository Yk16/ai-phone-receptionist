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

export function addDays(dateStr: string, days: number): string {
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

const PHONE = /\+?\d[\d\s-]{7,15}\d/g;

/** Stop at a whole connecting word so a name like "Anand" stays intact. */
function matchCallerName(text: string) {
  const match = text.match(
    /\b(?:my name is|name is|i am|i['’]m|this is|caller is)\s+(\p{L}[\p{L}\p{M}\d .’'-]{0,49}?)(?=\s*(?:[,!.?]|\b(?:and|my|phone|number|for|to|on|at|today|tomorrow)\b|\b\d{1,2}\s*(?:am|pm)\b|$))/iu,
  );
  if (!match?.[1] || /\b(appointment|booking|calling|caller|user|available|book|free)\b/i.test(match[1])) return null;
  return match;
}

/** A numeric name suffix, phone or date must not select a different slot. */
function stripNonTimeNumbers(text: string): string {
  const cleaned = text.replace(/\b\d{4}-\d{2}-\d{2}\b/g, ",").replace(PHONE, ",");
  const name = matchCallerName(cleaned);
  return (name ? cleaned.replace(name[0], " ") : cleaned)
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

  const today = getLocalDateString(now, timeZone);
  const dayFirst = text.match(new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?(${MONTH_NAMES})\\b(?:,?\\s+(\\d{4})\\b)?`, "i"));
  if (dayFirst) {
    const year = Number(dayFirst[3] ?? today.slice(0, 4));
    return validDate(year, MONTHS[dayFirst[2]?.toLowerCase() ?? ""] ?? 0, Number(dayFirst[1]));
  }

  const monthFirst = text.match(new RegExp(`\\b(${MONTH_NAMES})\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b(?:,?\\s+(\\d{4})\\b)?`, "i"));
  if (monthFirst) {
    const year = Number(monthFirst[3] ?? today.slice(0, 4));
    return validDate(year, MONTHS[monthFirst[1]?.toLowerCase() ?? ""] ?? 0, Number(monthFirst[2]));
  }

  if (/\bday after tomorrow\b/i.test(text)) return addDays(today, 2);
  if (/\btomorrow\b/i.test(text)) return addDays(today, 1);
  if (/\btoday\b/i.test(text)) return today;

  const weekday = text.match(new RegExp(`\\b(${Object.keys(WEEKDAYS).join("|")})\\b`, "i"));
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
  const withoutDates = text.replace(/\b\d{4}-\d{2}-\d{2}\b/g, ",");
  const phone = withoutDates.match(PHONE)?.[0];
  const name = matchCallerName(withoutDates.replace(PHONE, ","))?.[1]?.trim().replace(/\s+/g, " ");
  return { name: name ?? existing?.name ?? null, phone: phone ?? existing?.phone ?? null };
}

/** True when the caller asks which slots are available on a given day. */
export function isAvailabilityRequest(text: string): boolean {
  if (/\b(first|second|third|fourth|fifth|[1-5](?:st|nd|rd|th)) slot\b/i.test(text) && !/\b(available|free|check)\b/i.test(text)) return false;
  return /\b(availability|available|openings?|free slots?|any slots?|slots)\b/i.test(text) ||
    (AVAILABILITY_VERBS.test(text) && /\b(when|what|which|any|do you have|are there|check|see|show|tell|list|is it|is there)\b/i.test(text));
}

export function wantsAnotherDay(text: string, inContext: boolean) {
  return /\b(?:another|different|next|following)\s+(?:(?:available|open|working|business)\s+)?(?:day|date)\b/i.test(text)
    || /\b(?:next|earliest|first) available(?: slot| appointment)?\b/i.test(text)
    || (inContext && /^(?:(?:get|try|check|show me|find|give me) )?another(?: one)?[.!? ]*$/i.test(text));
}

export function refersToAvailability(text: string) {
  return /\b(?:check|checking|look up|verify|find|confirm|search)\b.{0,65}\b(?:availab\w*|slots?|openings?|schedule|calendar|free times?)\b/i.test(text)
    || /\b(?:let me|i['’]ll|i will|i am|i['’]m)\s+(?:just )?(?:check|checking|look into|look up|verify|verifying)\b/i.test(text)
    || /\b(?:slots?|times?|appointments?|openings?)\b.{0,32}\b(?:unavailable|available|free|booked up)\b/i.test(text)
    || /\b\d{1,2}(?::\d{2})?\s*(?:a\.?m|p\.?m)\.?\s+(?:is |looks )?(?:free|open|available|unavailable)\b/i.test(text)
    || /\b(?:availab\w*|slots?|openings?)\b.{0,45}\b(?:check|checking|look up)\b/i.test(text)
    || /\b(?:available slots?|slots? available|fully booked|no slots?|no availability|next opening|appointments? available|available (?:at|on|for|from)|availability (?:on|for))\b/i.test(text);
}

export function isDateFollowUp(text: string) {
  return /\b(?:what about|how about|what if|instead|check|try)\b/i.test(text)
    || new RegExp(`^(?:on )?(?:\\d{1,2}(?:st|nd|rd|th)? (?:of )?(?:${MONTH_NAMES})|(?:${MONTH_NAMES}) \\d{1,2}(?:st|nd|rd|th)?)(?:,? \\d{4})?[.!? ]*$`, "i").test(text)
    || /^(?:on |next |this )?(?:today|tomorrow|day after tomorrow|(?:mon|tues|wednes|thurs|fri|satur|sun)day|\d{4}-\d{2}-\d{2})[.!? ]*$/i.test(text);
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

  return findSlotForTime(availability, time);
}

/** Finds the available slot that best matches a wall-clock time in the business timezone. */
export function findSlotForTime(availability: AvailabilityInfo, time: ParsedTime): SlotChoice | null {
  const slots = availability.slots.filter((s) => s.available !== false);
  const index = slots.findIndex(slot => {
    const parts = getLocalTimeParts(slot.startTime, availability.timezone);
    return parts?.hour === time.hour && parts.minute === time.minute;
  });
  return index < 0 ? null : { index, slot: slots[index]! };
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
