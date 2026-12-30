import { prisma } from "../config/database.js";
import { ApiError } from "../utils/ApiError.js";
import { buildPaginationMeta, parsePagination } from "../utils/pagination.js";
import {
  getLocalDayOfWeek,
  getUtcRangeForLocalDay,
  parseDateParts,
  zonedTimeToUtc,
} from "../utils/timezone.js";

const ACTIVE_STATUSES = ["PENDING", "CONFIRMED", "RESCHEDULED"] as const;

export async function listAppointments(businessId: string, query: any) {
  const { page, pageSize, skip, take } = parsePagination(query);
  const where: any = {
    businessId,
    ...(query.status ? { status: query.status } : {}),
    ...(query.customerId ? { customerId: query.customerId } : {}),
    ...(query.from || query.to
      ? { startTime: { ...(query.from ? { gte: new Date(query.from) } : {}), ...(query.to ? { lte: new Date(query.to) } : {}) } }
      : {}),
  };
  const [total, items] = await Promise.all([
    prisma.appointment.count({ where }),
    prisma.appointment.findMany({
      where,
      orderBy: { startTime: "asc" },
      skip,
      take,
      include: { customer: { select: { id: true, name: true, phone: true } }, service: { select: { id: true, name: true, durationMinutes: true } } },
    }),
  ]);
  return { items, meta: buildPaginationMeta(total, page, pageSize) };
}

async function assertOwnership(businessId: string, customerId: string, serviceId?: string | null) {
  const customer = await prisma.customer.findFirst({ where: { id: customerId, businessId }, select: { id: true } });
  if (!customer) throw ApiError.badRequest("Customer does not belong to this business");
  if (serviceId) {
    const service = await prisma.service.findFirst({ where: { id: serviceId, businessId }, select: { id: true } });
    if (!service) throw ApiError.badRequest("Service does not belong to this business");
  }
}

function assertTimes(startTime: Date, endTime: Date) {
  if (!(startTime instanceof Date) || !(endTime instanceof Date) || isNaN(+startTime) || isNaN(+endTime)) {
    throw ApiError.badRequest("Invalid appointment time");
  }
  if (endTime <= startTime) throw ApiError.badRequest("endTime must be after startTime");
}

export async function createAppointment(businessId: string, data: any) {
  const startTime = new Date(data.startTime);
  const endTime = new Date(data.endTime);
  assertTimes(startTime, endTime);
  await assertOwnership(businessId, data.customerId, data.serviceId);

  return prisma.appointment.create({
    data: {
      businessId,
      customerId: data.customerId,
      serviceId: data.serviceId ?? null,
      title: data.title,
      description: data.description ?? null,
      startTime,
      endTime,
      status: data.status ?? "PENDING",
    },
    include: { customer: true, service: true },
  });
}

export async function getAppointment(businessId: string, id: string) {
  const appt = await prisma.appointment.findFirst({
    where: { id, businessId },
    include: { customer: true, service: true },
  });
  if (!appt) throw ApiError.notFound("Appointment not found");
  return appt;
}

export async function updateAppointment(businessId: string, id: string, data: any) {
  const existing = await prisma.appointment.findFirst({ where: { id, businessId } });
  if (!existing) throw ApiError.notFound("Appointment not found");

  const startTime = data.startTime ? new Date(data.startTime) : existing.startTime;
  const endTime = data.endTime ? new Date(data.endTime) : existing.endTime;
  assertTimes(startTime, endTime);
  const customerId = data.customerId ?? existing.customerId;
  const serviceId = data.serviceId === undefined ? existing.serviceId : data.serviceId;
  await assertOwnership(businessId, customerId, serviceId);

  return prisma.appointment.update({
    where: { id },
    data: {
      ...(data.customerId !== undefined ? { customerId } : {}),
      ...(data.serviceId !== undefined ? { serviceId } : {}),
      ...(data.title !== undefined ? { title: data.title } : {}),
      ...(data.description !== undefined ? { description: data.description } : {}),
      ...(data.startTime !== undefined ? { startTime } : {}),
      ...(data.endTime !== undefined ? { endTime } : {}),
      ...(data.status !== undefined ? { status: data.status } : {}),
    },
    include: { customer: true, service: true },
  });
}

export async function cancelAppointment(businessId: string, id: string) {
  const existing = await prisma.appointment.findFirst({ where: { id, businessId }, select: { id: true } });
  if (!existing) throw ApiError.notFound("Appointment not found");
  return prisma.appointment.update({ where: { id }, data: { status: "CANCELLED" } });
}

export async function getAvailability(businessId: string, query: { date: string; serviceId?: string }) {
  const business = await prisma.business.findUnique({
    where: { id: businessId },
    include: { settings: true, businessHours: true },
  });
  if (!business) throw ApiError.notFound("Business not found");

  // Business hours are wall-clock times in the business timezone. Convert the
  // requested local day to a UTC window so stored timestamps are compared
  // correctly (Asia/Kolkata is UTC+05:30, so this cannot assume UTC days).
  const { year, month, day } = parseDateParts(query.date);
  const calendarDay = new Date(Date.UTC(year, month - 1, day));
  if (
    calendarDay.getUTCFullYear() !== year ||
    calendarDay.getUTCMonth() + 1 !== month ||
    calendarDay.getUTCDate() !== day
  ) {
    throw ApiError.badRequest("Invalid date");
  }

  const dayOfWeek = getLocalDayOfWeek(query.date);
  const { start: dayStart, end: dayEnd } = getUtcRangeForLocalDay(
    query.date,
    business.timezone,
  );
  const hours = business.businessHours.find((h) => h.dayOfWeek === dayOfWeek);
  if (!hours || hours.isClosed) {
    return { date: query.date, timezone: business.timezone, closed: true, slots: [] as Array<{ startTime: string; endTime: string }> };
  }

  let durationMinutes = business.settings?.appointmentDuration ?? 30;
  if (query.serviceId) {
    const service = await prisma.service.findFirst({ where: { id: query.serviceId, businessId, isActive: true } });
    if (!service) throw ApiError.badRequest("Service not found for this business");
    durationMinutes = service.durationMinutes;
  }
  const buffer = business.settings?.bufferMinutes ?? 0;

  const [openHour, openMin] = hours.openTime.split(":").map(Number);
  const [closeHour, closeMin] = hours.closeTime.split(":").map(Number);
  const open = zonedTimeToUtc(
    year,
    month,
    day,
    openHour ?? 9,
    openMin ?? 0,
    business.timezone,
  );
  const close = zonedTimeToUtc(
    year,
    month,
    day,
    closeHour ?? 18,
    closeMin ?? 0,
    business.timezone,
  );

  const appointments = await prisma.appointment.findMany({
    where: {
      businessId,
      status: { in: [...ACTIVE_STATUSES] },
      startTime: { lt: dayEnd },
      endTime: { gt: dayStart },
    },
    select: { startTime: true, endTime: true },
  });

  const slots: Array<{ startTime: string; endTime: string; available: boolean }> = [];
  const now = new Date();
  for (let cursor = new Date(open); cursor.getTime() + durationMinutes * 60000 <= close.getTime(); ) {
    const slotStart = new Date(cursor);
    const slotEnd = new Date(cursor.getTime() + durationMinutes * 60000);
    const overlaps = appointments.some((a) => slotStart < a.endTime && slotEnd > a.startTime);
    slots.push({
      startTime: slotStart.toISOString(),
      endTime: slotEnd.toISOString(),
      available: !overlaps && slotStart.getTime() >= now.getTime(),
    });
    cursor = new Date(slotEnd.getTime() + buffer * 60000);
  }

  return { date: query.date, timezone: business.timezone, closed: false, durationMinutes, bufferMinutes: buffer, slots };
}

/** Apply the exact change read back to the caller, unless another writer got there first. */
export async function changeVoiceAppointment(
  businessId: string, customerId: string, id: string, updatedAt: Date,
  slot: { startTime: string; endTime: string } | null,
) {
  return prisma.appointment.update({
    where: { id, businessId, customerId, updatedAt, startTime: { gt: new Date() },
      status: { in: ["CONFIRMED", "RESCHEDULED"] } },
    data: slot ? {
      startTime: new Date(slot.startTime), endTime: new Date(slot.endTime), status: "RESCHEDULED",
    } : { status: "CANCELLED" },
  });
}
