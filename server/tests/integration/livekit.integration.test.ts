import { randomUUID } from "node:crypto";
import { RoomServiceClient, TokenVerifier } from "livekit-server-sdk";
import request from "supertest";
import { expect, it, vi } from "vitest";
import { app } from "../../src/app.js";
import { prisma } from "../../src/config/database.js";
import { env } from "../../src/config/env.js";
import { register } from "../../src/services/auth.service.js";
import * as ollama from "../../src/voice/ollama.js";

// Only create rooms on the local development server.
it.skipIf(env.livekitUrl !== "ws://127.0.0.1:7880")("isolates two businesses on the local LiveKit server", async () => {
  const rooms = new RoomServiceClient("http://127.0.0.1:7880", env.livekitApiKey, env.livekitApiSecret);
  const verifier = new TokenVerifier(env.livekitApiKey, env.livekitApiSecret);
  const businesses: string[] = [];
  const created: string[] = [];
  const base = "/api/voice/livekit";
  try {
    for (const name of ["First", "Second"]) {
      const { business, user, tokens } = await register({
        email: randomUUID() + "@example.com", password: randomUUID(),
        timezone: "Asia/Kolkata", businessName: name, ownerName: "Owner",
      });
      businesses.push(business.id);
      const auth = { Authorization: "Bearer " + tokens.accessToken };
      const health = await request(app).get(base + "/health").set(auth).expect(200);
      expect(health.body.data).toEqual({ status: "ready" });
      const post = () => request(app).post(base + "/token").set(auth);
      await post().send({ businessId: businesses[0], roomName: created[0] ?? "other", identity: "agent" }).expect(422);
      await post().query({ roomName: "other" }).expect(422);
      const response = await post().send({}).expect(201);
      const { roomName, identity, token } = response.body.data;
      created.push(roomName);
      expect(response.headers["cache-control"]).toBe("no-store");
      expect(Object.keys(response.body.data).sort()).toEqual(["expiresInSeconds", "identity", "roomName", "token", "url"]);
      expect(roomName.startsWith("voice-" + business.id + "-")).toBe(true);
      expect(identity).toBe("caller-" + user.id);
      const claims = await verifier.verify(token);
      expect(claims.video?.room).toBe(roomName);
      expect(claims.sub).toBe(identity);
      expect(await prisma.callSession.count({ where: { businessId: business.id } })).toBe(0);
    }
    const active = await rooms.listRooms(created);
    expect(active.map(room => room.name).sort()).toEqual([...created].sort());
    expect(active).toHaveLength(2);
    expect(active.every(room => room.maxParticipants === 2)).toBe(true);
  } finally {
    const cleanup = await Promise.allSettled(created.map(room => rooms.deleteRoom(room)));
    for (const id of businesses) {
      await prisma.user.deleteMany({ where: { businessId: id } });
      await prisma.business.delete({ where: { id } });
    }
    expect(cleanup.every(result => result.status === "fulfilled")).toBe(true);
  }
});

it("keeps WebSocket status available during a LiveKit outage", async () => {
  const { business, tokens } = await register({
    email: randomUUID() + "@example.com", password: randomUUID(),
    timezone: "Asia/Kolkata", businessName: "Offline test", ownerName: "Owner",
  });
  const auth = { Authorization: "Bearer " + tokens.accessToken };
  const reason = new Error("sensitive provider response");
  vi.spyOn(ollama, "checkOllama").mockResolvedValue({ ok: true, model: "local" });
  vi.spyOn(RoomServiceClient.prototype, "listRooms").mockRejectedValue(reason);
  vi.spyOn(RoomServiceClient.prototype, "createRoom").mockRejectedValue(reason);
  try {
    const state = env.livekitUrl ? "unavailable" : "disabled";
    const status = await request(app).get("/api/voice/status").set(auth).expect(200);
    expect(status.body.data).toMatchObject({ livekit: state, mode: "browser-websocket", websocketPath: "/ws/voice" });
    const health = await request(app).get("/api/voice/livekit/health").set(auth).expect(503);
    const join = await request(app).post("/api/voice/livekit/token").set(auth).expect(503);
    for (const response of [health, join]) {
      expect(response.body.error.code).toBe("LIVEKIT_" + state.toUpperCase());
      expect(response.body.data).toBeUndefined();
      expect(response.text).not.toContain(reason.message);
    }
  } finally {
    await prisma.user.deleteMany({ where: { businessId: business.id } });
    await prisma.business.delete({ where: { id: business.id } });
  }
});
