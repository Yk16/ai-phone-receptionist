import { prisma } from "../config/database.js";
import { ApiError } from "../utils/ApiError.js";
import { buildPaginationMeta, parsePagination } from "../utils/pagination.js";

export async function listCalls(businessId: string, query: any) {
  const { page, pageSize, skip, take } = parsePagination(query);
  const where: any = {
    businessId,
    ...(query.status ? { status: query.status } : {}),
    ...(query.channel ? { channel: query.channel } : {}),
  };
  const [total, items] = await Promise.all([
    prisma.callSession.count({ where }),
    prisma.callSession.findMany({
      where,
      orderBy: { startedAt: "desc" },
      skip,
      take,
      include: { customer: { select: { id: true, name: true, phone: true } }, _count: { select: { messages: true, handoffRequests: true } } },
    }),
  ]);
  return { items, meta: buildPaginationMeta(total, page, pageSize) };
}

export async function createCall(businessId: string, data: any) {
  if (data.customerId) {
    const customer = await prisma.customer.findFirst({ where: { id: data.customerId, businessId }, select: { id: true } });
    if (!customer) throw ApiError.badRequest("Customer does not belong to this business");
  }
  return prisma.callSession.create({
    data: {
      businessId,
      customerId: data.customerId ?? null,
      sessionId: data.sessionId,
      channel: data.channel ?? "BROWSER",
      status: data.status ?? "INITIATED",
      metadata: data.metadata ?? {},
    },
  });
}

export async function getCall(businessId: string, id: string) {
  const call = await prisma.callSession.findFirst({
    where: { id, businessId },
    include: {
      customer: true,
      messages: { orderBy: { timestamp: "asc" } },
      handoffRequests: { orderBy: { createdAt: "desc" } },
    },
  });
  if (!call) throw ApiError.notFound("Call session not found");
  return call;
}

export async function updateCall(businessId: string, id: string, data: any) {
  const existing = await prisma.callSession.findFirst({ where: { id, businessId } });
  if (!existing) throw ApiError.notFound("Call session not found");
  return prisma.callSession.update({
    where: { id },
    data: {
      ...(data.status !== undefined ? { status: data.status } : {}),
      ...(data.endedAt !== undefined ? { endedAt: data.endedAt ? new Date(data.endedAt) : null } : {}),
      ...(data.durationSeconds !== undefined ? { durationSeconds: data.durationSeconds } : {}),
      ...(data.summary !== undefined ? { summary: data.summary } : {}),
      ...(data.sentiment !== undefined ? { sentiment: data.sentiment } : {}),
      ...(data.metadata !== undefined ? { metadata: data.metadata } : {}),
    },
  });
}

export async function appendMessage(businessId: string, callId: string, data: any) {
  const call = await prisma.callSession.findFirst({ where: { id: callId, businessId }, select: { id: true } });
  if (!call) throw ApiError.notFound("Call session not found");
  return prisma.conversationMessage.create({
    data: {
      callSessionId: callId,
      role: data.role,
      content: data.content,
      timestamp: data.timestamp ? new Date(data.timestamp) : new Date(),
      metadata: data.metadata ?? {},
    },
  });
}

export async function getTranscript(businessId: string, callId: string) {
  const call = await prisma.callSession.findFirst({ where: { id: callId, businessId }, select: { id: true, sessionId: true } });
  if (!call) throw ApiError.notFound("Call session not found");
  const messages = await prisma.conversationMessage.findMany({ where: { callSessionId: callId }, orderBy: { timestamp: "asc" } });
  return { callSessionId: call.id, sessionId: call.sessionId, messages };
}
