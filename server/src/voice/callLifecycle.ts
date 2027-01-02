import { prisma } from "../config/database.js";
import { logger } from "../utils/logger.js";

// The WebSocket server and LiveKit workers run in separate Node processes.
// Only the worker holding the audio stream can acknowledge an end request.
const heartbeatMs = 2_000;
const expiryMs = 60_000;

export function liveSince() {
  return new Date(Date.now() - expiryMs);
}

export function liveWhere(businessId: string) {
  return {
    businessId, status: "IN_PROGRESS" as const, endedAt: null,
    voiceHeartbeatAt: { gte: liveSince() },
  };
}

export function withLiveStatus<T extends {
  status: string; voiceHeartbeatAt: Date | null; endedAt: Date | null;
}>(call: T) {
  const live = call.status === "IN_PROGRESS" && !call.endedAt &&
    !!call.voiceHeartbeatAt && call.voiceHeartbeatAt >= liveSince();
  return { ...call, live };
}

export function monitorCall(id: string, businessId: string, end: (reason: string) => Promise<void>) {
  let busy = false;
  let stopped = false;
  let lastSuccess = Date.now();
  const timer = setInterval(async () => {
    if (busy || stopped) return;
    busy = true;
    try {
      const [call] = await prisma.callSession.updateManyAndReturn({
        where: { id, businessId, status: "IN_PROGRESS", endedAt: null },
        data: { voiceHeartbeatAt: new Date() },
        select: { endRequestedAt: true },
      });
      lastSuccess = Date.now();
      if (!stopped && !call) await end("Session closed");
      else if (!stopped && call?.endRequestedAt) await end("Ended by staff");
    } catch {
      logger.warn({ callId: id }, "Call check-in failed");
      if (!stopped && Date.now() - lastSuccess >= expiryMs) await end("Lost connection to database");
    } finally {
      busy = false;
    }
  }, heartbeatMs);
  timer.unref();
  return () => { stopped = true; clearInterval(timer); };
}

// Preserve the last known duration after a worker crash. NULL heartbeats
// identify imported or pre-upgrade records and are deliberately excluded.
export async function expireLostCalls() {
  return prisma.$executeRaw`
    UPDATE "CallSession"
    SET "status" = 'ABANDONED', "endedAt" = "voiceHeartbeatAt",
        "durationSeconds" = GREATEST(0, ROUND(EXTRACT(EPOCH FROM ("voiceHeartbeatAt" - "startedAt"))))::integer,
        "endReason" = 'Voice worker stopped responding', "updatedAt" = NOW()
    WHERE "status" = 'IN_PROGRESS' AND "endedAt" IS NULL AND "voiceHeartbeatAt" < ${liveSince()}
  `;
}
