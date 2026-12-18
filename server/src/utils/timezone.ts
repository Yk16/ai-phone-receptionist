/**
 * Small timezone helpers for converting business-local wall-clock times to UTC.
 *
 * We intentionally avoid adding a date library: `Intl.DateTimeFormat` already
 * knows every IANA zone and handles DST. Appointments are stored as UTC, while
 * business hours are configured as local times (e.g. 09:00 in Asia/Kolkata),
 * so the conversion has to happen explicitly instead of relying on the
 * server's own timezone.
 */

const formatterCache = new Map<string, Intl.DateTimeFormat>();

function getFormatter(timeZone: string): Intl.DateTimeFormat {
  const cached = formatterCache.get(timeZone);
  if (cached) return cached;

  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });
  formatterCache.set(timeZone, formatter);
  return formatter;
}

export interface ZonedParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

export function getZonedParts(date: Date, timeZone: string): ZonedParts {
  const parts = getFormatter(timeZone).formatToParts(date);
  const lookup = (type: Intl.DateTimeFormatPartTypes): number => {
    const value = parts.find((part) => part.type === type)?.value;
    return Number(value ?? "0");
  };
  return {
    year: lookup("year"),
    month: lookup("month"),
    day: lookup("day"),
    hour: lookup("hour"),
    minute: lookup("minute"),
    second: lookup("second"),
  };
}

/** Local wall-clock time expressed as a UTC timestamp, minus the real instant. */
export function getTimeZoneOffsetMs(date: Date, timeZone: string): number {
  const parts = getZonedParts(date, timeZone);
  const asUtc = Date.UTC(
    parts.year,
    parts.month - 1,
    parts.day,
    parts.hour,
    parts.minute,
    parts.second,
  );
  return asUtc - date.getTime();
}

/**
 * Converts a local wall-clock date/time in `timeZone` to the corresponding UTC
 * instant. Runs the offset calculation twice so DST transitions settle.
 */
export function zonedTimeToUtc(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  timeZone: string,
): Date {
  const localAsUtc = Date.UTC(year, month - 1, day, hour, minute, 0, 0);
  let timestamp = localAsUtc;

  for (let attempt = 0; attempt < 2; attempt += 1) {
    const offset = getTimeZoneOffsetMs(new Date(timestamp), timeZone);
    timestamp = localAsUtc - offset;
  }

  return new Date(timestamp);
}

export function parseDateParts(date: string): {
  year: number;
  month: number;
  day: number;
} {
  const [year, month, day] = date.split("-").map(Number);
  return { year: year ?? 1970, month: month ?? 1, day: day ?? 1 };
}

export function getLocalDayOfWeek(date: string): number {
  const { year, month, day } = parseDateParts(date);
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay();
}

export function getUtcRangeForLocalDay(
  date: string,
  timeZone: string,
): { start: Date; end: Date } {
  const { year, month, day } = parseDateParts(date);
  const start = zonedTimeToUtc(year, month, day, 0, 0, timeZone);
  const nextDayUtc = new Date(Date.UTC(year, month - 1, day + 1));
  const end = new Date(
    zonedTimeToUtc(
      nextDayUtc.getUTCFullYear(),
      nextDayUtc.getUTCMonth() + 1,
      nextDayUtc.getUTCDate(),
      0,
      0,
      timeZone,
    ).getTime() - 1,
  );
  return { start, end };
}

export function getLocalDateString(date: Date, timeZone: string): string {
  const parts = getZonedParts(date, timeZone);
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${parts.year}-${pad(parts.month)}-${pad(parts.day)}`;
}
