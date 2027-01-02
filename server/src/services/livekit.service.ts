import { randomUUID } from "node:crypto";
import { AccessToken, RoomAgentDispatch, RoomServiceClient, TrackSource } from "livekit-server-sdk";
import { agentName, sipAgentName } from "../voice/livekitDispatch.js";
import { env } from "../config/env.js";
import type { AuthUser } from "../types/express.js";
import { ApiError } from "../utils/ApiError.js";

const joinTtlSeconds = 300;

function roomService() {
  return new RoomServiceClient(
    env.livekitUrl.replace(/^ws/i, "http"), env.livekitApiKey, env.livekitApiSecret,
    { requestTimeout: 3, failover: false },
  );
}

export async function checkLiveKit() {
  if (!env.livekitUrl) return "disabled";
  try {
    // Probe authenticated access without fetching other businesses' rooms.
    await roomService().listRooms(["health-probe"]);
    return "ready";
  } catch {
    return "unavailable";
  }
}

export async function liveKitRoomExists(roomName: string) {
  const rooms = await roomService().listRooms([roomName]);
  return rooms.some(room => room.name === roomName);
}

/** Only this project's local worker exposes a loopback registration probe. */
export async function checkLiveKitAgent(kind: "browser" | "phone" = "browser") {
  if (!env.livekitUrl) return "disabled";
  if (!["127.0.0.1", "localhost"].includes(new URL(env.livekitUrl).hostname)) return "unknown";
  try {
    const options = { signal: AbortSignal.timeout(1500), redirect: "error" as const };
    const origin = kind === "phone" ? "http://127.0.0.1:8082" : "http://127.0.0.1:8081";
    const expected = kind === "phone" ? sipAgentName : agentName;
    const [health, worker] = await Promise.all([
      fetch(origin + "/", options),
      fetch(origin + "/worker", options),
    ]);
    if (!health.ok || !worker.ok) return "unavailable";
    const info = await worker.json();
    return info && typeof info === "object" && "agent_name" in info && info.agent_name === expected
      ? "ready" : "unavailable";
  } catch {
    return "unavailable";
  }
}

export async function createLiveKitSession(user: Pick<AuthUser, "businessId" | "id">) {
  if (!env.livekitUrl) {
    throw new ApiError(503, "LiveKit is disabled.", { code: "LIVEKIT_DISABLED" });
  }

  const roomName = `voice-${user.businessId}-${randomUUID()}`;
  const identity = `caller-${user.id}`;
  const access = new AccessToken(env.livekitApiKey, env.livekitApiSecret, { identity, ttl: joinTtlSeconds });
  access.addGrant({
    room: roomName,
    roomJoin: true,
    canSubscribe: true,
    canPublish: true,
    canPublishSources: [TrackSource.MICROPHONE],
    canPublishData: false,
    canUpdateOwnMetadata: false,
  });

  try {
    await roomService().createRoom({
      name: roomName,
      emptyTimeout: joinTtlSeconds,
      departureTimeout: 20,
      maxParticipants: 2,
      agents: [new RoomAgentDispatch({
        agentName,
        metadata: JSON.stringify({ businessId: user.businessId, userId: user.id }),
      })],
    });
    const token = await access.toJwt();
    return { url: env.livekitUrl, roomName, identity, token, expiresInSeconds: joinTtlSeconds };
  } catch {
    throw new ApiError(503, "LiveKit is unavailable. Browser WebSocket calls are still supported.", {
      code: "LIVEKIT_UNAVAILABLE",
    });
  }
}
