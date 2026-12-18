import { prisma } from "../config/database.js";
import { ApiError } from "../utils/ApiError.js";
import { buildPaginationMeta, parsePagination } from "../utils/pagination.js";

export async function listHandoffs(businessId: string, query: any) {
  const { page, pageSize, skip, take } = parsePagination(query);
  const where: any = { businessId, ...(query.status ? { status: query.status } : {}) };
  const [total, items] = await Promise.all([
    prisma.handoffRequest.count({ where }),
    prisma.handoffRequest.findMany({
      where,
      orderBy: [{ priority: "desc" }, { createdAt: "desc" }],
      skip,
      take,
      include: {
        customer: { select: { id: true, name: true, phone: true } },
        callSession: { select: { id: true, sessionId: true, status: true } },
        assignedUser: { select: { id: true, name: true, email: true } },
      },
    }),
  ]);
  return { items, meta: buildPaginationMeta(total, page, pageSize) };
}

export async function createHandoff(businessId: string, data: any) {
  const call = await prisma.callSession.findFirst({ where: { id: data.callSessionId, businessId }, select: { id: true } });
  if (!call) throw ApiError.badRequest("Call session does not belong to this business");
  if (data.customerId) {
    const customer = await prisma.customer.findFirst({ where: { id: data.customerId, businessId }, select: { id: true } });
    if (!customer) throw ApiError.badRequest("Customer does not belong to this business");
  }
  return prisma.handoffRequest.create({
    data: {
      businessId,
      callSessionId: data.callSessionId,
      customerId: data.customerId ?? null,
      reason: data.reason,
      notes: data.notes ?? null,
      priority: data.priority ?? "NORMAL",
    },
  });
}

export async function getHandoff(businessId: string, id: string) {
  const item = await prisma.handoffRequest.findFirst({
    where: { id, businessId },
    include: { customer: true, callSession: true, assignedUser: { select: { id: true, name: true, email: true } } },
  });
  if (!item) throw ApiError.notFound("Handoff request not found");
  return item;
}

export async function updateHandoff(businessId: string, id: string, data: any) {
  const existing = await prisma.handoffRequest.findFirst({ where: { id, businessId } });
  if (!existing) throw ApiError.notFound("Handoff request not found");
  if (data.assignedUserId) {
    const user = await prisma.user.findFirst({ where: { id: data.assignedUserId, businessId }, select: { id: true } });
    if (!user) throw ApiError.badRequest("Assigned user does not belong to this business");
  }
  const resolvedAt =
    data.status === "RESOLVED" || data.status === "CANCELLED"
      ? new Date()
      : data.status === "PENDING" || data.status === "ASSIGNED"
        ? null
        : undefined;
  return prisma.handoffRequest.update({
    where: { id },
    data: {
      ...(data.status !== undefined ? { status: data.status } : {}),
      ...(data.assignedUserId !== undefined ? { assignedUserId: data.assignedUserId } : {}),
      ...(data.notes !== undefined ? { notes: data.notes } : {}),
      ...(data.priority !== undefined ? { priority: data.priority } : {}),
      ...(resolvedAt !== undefined ? { resolvedAt } : {}),
    },
  });
}
