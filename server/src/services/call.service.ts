import { prisma } from "../config/database.js";
import { ApiError } from "../utils/ApiError.js";
import { buildPaginationMeta, parsePagination } from "../utils/pagination.js";
import { liveWhere, withLiveStatus } from "../voice/callLifecycle.js";

export async function listCalls(businessId: string, query: any) {
  const { page, pageSize, skip, take } = parsePagination(query);
  const live = liveWhere(businessId);
  const where: any = {
    businessId,
    ...(query.status ? { status: query.status } : {}),
    ...(query.channel ? { channel: query.channel } : {}),
    ...(query.live === "true" ? { AND: [live] } : {}),
    ...(query.search ? { OR: [
      { customer: { name: { contains: query.search, mode: "insensitive" } } },
      { customer: { phone: { contains: query.search } } },
      { metadata: { path: ["extension"], equals: query.search } },
    ] } : {}),
  };
  const [total, liveCount, items] = await Promise.all([
    prisma.callSession.count({ where }),
    prisma.callSession.count({ where: live }),
    prisma.callSession.findMany({
      where,
      orderBy: { startedAt: "desc" },
      skip,
      take,
      include: { customer: { select: { id: true, name: true, phone: true } }, _count: { select: { messages: true, handoffRequests: true } } },
    }),
  ]);
  return { items: items.map(withLiveStatus), meta: { ...buildPaginationMeta(total, page, pageSize), liveCount } };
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
  return withLiveStatus(call);
}

export async function requestCallEnd(businessId: string, id: string, userId: string) {
  const [updated] = await prisma.callSession.updateManyAndReturn({
    where: { ...liveWhere(businessId), id, endRequestedAt: null },
    data: { endRequestedAt: new Date(), endRequestedBy: userId },
    select: { id: true, endRequestedAt: true },
  });
  if (updated) return updated;
  const current = await prisma.callSession.findFirst({ where: { businessId, id } });
  if (!current) throw ApiError.notFound("Call session not found");
  if (withLiveStatus(current).live && current.endRequestedAt) {
    return { id, endRequestedAt: current.endRequestedAt };
  }
  throw ApiError.conflict("This call is no longer live.");
}

export async function updateCall(businessId: string, id: string, data: any) {
  const existing = await prisma.callSession.findFirst({ where: { id, businessId } });
  if (!existing) throw ApiError.notFound("Call session not found");
  if (existing.voiceHeartbeatAt && (existing.status === "IN_PROGRESS" ||
      ["status", "endedAt", "durationSeconds", "metadata"].some(key => key in data))) {
    throw ApiError.conflict("Voice session state is managed by the receptionist. Use the end call action for live calls.");
  }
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
