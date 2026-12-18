import { prisma } from "../config/database.js";
import {
  getLocalDateString,
  getUtcRangeForLocalDay,
} from "../utils/timezone.js";

export async function getDashboardSummary(businessId: string) {
  const now = new Date();
  const business = await prisma.business.findUnique({
    where: { id: businessId },
    select: { timezone: true },
  });
  const timeZone = business?.timezone ?? "Asia/Kolkata";

  const today = getLocalDateString(now, timeZone);
  const { start: startOfToday, end: endOfToday } = getUtcRangeForLocalDay(
    today,
    timeZone,
  );

  const dayKeys = Array.from({ length: 7 }, (_, index) =>
    getLocalDateString(
      new Date(now.getTime() - (6 - index) * 24 * 60 * 60 * 1000),
      timeZone,
    ),
  );
  const startOfChart = getUtcRangeForLocalDay(dayKeys[0]!, timeZone).start;
  const in7Days = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);

  const [
    customers,
    appointmentsTotal,
    appointmentsUpcoming,
    callsTotal,
    callsToday,
    handoffsPending,
    recentCalls,
    upcomingAppointments,
    callsForChart,
    appointmentsByStatusRows,
  ] = await Promise.all([
    prisma.customer.count({ where: { businessId } }),
    prisma.appointment.count({ where: { businessId } }),
    prisma.appointment.count({
      where: { businessId, startTime: { gte: now, lte: in7Days }, status: { in: ["PENDING", "CONFIRMED", "RESCHEDULED"] } },
    }),
    prisma.callSession.count({ where: { businessId } }),
    prisma.callSession.count({ where: { businessId, startedAt: { gte: startOfToday, lte: endOfToday } } }),
    prisma.handoffRequest.count({ where: { businessId, status: { in: ["PENDING", "ASSIGNED"] } } }),
    prisma.callSession.findMany({
      where: { businessId },
      orderBy: { startedAt: "desc" },
      take: 5,
      include: { customer: { select: { id: true, name: true } } },
    }),
    prisma.appointment.findMany({
      where: { businessId, startTime: { gte: now }, status: { in: ["PENDING", "CONFIRMED", "RESCHEDULED"] } },
      orderBy: { startTime: "asc" },
      take: 5,
      include: { customer: { select: { id: true, name: true } }, service: { select: { id: true, name: true } } },
    }),
    prisma.callSession.findMany({
      where: { businessId, startedAt: { gte: startOfChart } },
      select: { startedAt: true },
    }),
    prisma.appointment.groupBy({
      by: ["status"],
      where: { businessId },
      _count: { _all: true },
    }),
  ]);

  // Bucket the last seven days by the business-local calendar date. The
  // frontend formats the labels, so keeping `YYYY-MM-DD` keys avoids ambiguity.
  const callsByDay = dayKeys.map((key) => ({
    date: key,
    calls: callsForChart.filter(
      (call) => getLocalDateString(call.startedAt, timeZone) === key,
    ).length,
  }));

  const appointmentsByStatus = Object.fromEntries(
    appointmentsByStatusRows.map((row) => [row.status, row._count._all]),
  ) as Record<string, number>;

  return {
    totals: {
      customers,
      appointmentsTotal,
      appointmentsUpcoming,
      callsTotal,
      callsToday,
      handoffsPending,
    },
    callsByDay,
    appointmentsByStatus,
    recentCalls,
    upcomingAppointments,
    generatedAt: now.toISOString(),
  };
}
