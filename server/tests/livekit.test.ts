import { Room, RoomServiceClient, TokenVerifier } from "livekit-server-sdk";
import request from "supertest";
import { afterEach, describe, expect, it, vi } from "vitest";
import { app } from "../src/app.js";
import { env } from "../src/config/env.js";
import { livekitSettings } from "../src/config/livekit.js";
import { checkLiveKit, checkLiveKitAgent, createLiveKitSession } from "../src/services/livekit.service.js";

const local = {
  LIVEKIT_URL: "ws://127.0.0.1:7880",
  LIVEKIT_API_KEY: "test-key",
  LIVEKIT_API_SECRET: "test-only-room-service-secret-00000",
};
const user = { businessId: "clinic", id: "caller" };

describe("LiveKit settings", () => {
  it("accepts disabled or complete settings", () => {
    expect(livekitSettings.parse({}).LIVEKIT_URL).toBe("");
    expect(livekitSettings.parse(local)).toEqual(local);
    expect(livekitSettings.safeParse({ ...local, LIVEKIT_URL: "wss://rooms.example.com" }).success).toBe(true);
  });

  it.each([
    { LIVEKIT_URL: "" }, { LIVEKIT_URL: "http://localhost" }, { LIVEKIT_URL: "ws://user:pw@localhost" },
    { LIVEKIT_URL: "wss://localhost/?credential=private" }, { LIVEKIT_API_KEY: "" }, { LIVEKIT_API_SECRET: "short" },
  ])("rejects incomplete or invalid settings %#", overrides => {
    expect(livekitSettings.safeParse({ ...local, ...overrides }).success).toBe(false);
  });
});

describe("LiveKit session access", () => {
  const original = { ...env };
  afterEach(() => { Object.assign(env, original); });

  function enable() {
    Object.assign(env, {
      livekitUrl: local.LIVEKIT_URL, livekitApiKey: local.LIVEKIT_API_KEY, livekitApiSecret: local.LIVEKIT_API_SECRET,
    });
  }

  it("requires authentication before checking rooms or issuing tokens", async () => {
    await request(app).get("/api/voice/livekit/health").expect(401);
    await request(app).post("/api/voice/livekit/token").send({}).expect(401);
  });

  it("keeps disabled environments offline", async () => {
    Object.assign(env, { livekitUrl: "", livekitApiKey: "", livekitApiSecret: "" });
    const create = vi.spyOn(RoomServiceClient.prototype, "createRoom");
    expect(await checkLiveKit()).toBe("disabled");
    expect(await checkLiveKitAgent()).toBe("disabled");
    await expect(createLiveKitSession(user)).rejects.toMatchObject({ statusCode: 503, code: "LIVEKIT_DISABLED" });
    expect(create).not.toHaveBeenCalled();
  });

  it("requires a registered local receptionist for dashboard readiness", async () => {
    enable();
    const probe = vi.spyOn(globalThis, "fetch");
    for (const [name, status, expected] of [
      ["local-receptionist", 200, "ready"],
      ["other", 200, "unavailable"],
      ["local-receptionist", 503, "unavailable"],
    ] as const) {
      probe.mockResolvedValueOnce(new Response(null, { status }))
        .mockResolvedValueOnce(Response.json({ agent_name: name }));
      expect(await checkLiveKitAgent()).toBe(expected);
    }
    probe.mockRejectedValue(new Error("connection refused"));
    expect(await checkLiveKitAgent()).toBe("unavailable");
  });

  it("checks phone registration independently of browser calls", async () => {
    enable();
    const probe = vi.spyOn(globalThis, "fetch");
    for (const name of ["local-receptionist", "local-phone-receptionist"]) {
      probe.mockResolvedValueOnce(new Response("OK")).mockResolvedValueOnce(Response.json({ agent_name: name }));
      expect(await checkLiveKitAgent("phone")).toBe(name === "local-receptionist" ? "unavailable" : "ready");
    }
    expect(probe).toHaveBeenCalledWith("http://127.0.0.1:8082/worker", expect.anything());
  });

  it("never uses local worker health for a remote LiveKit server", async () => {
    Object.assign(env, { livekitUrl: "wss://rooms.example.com" });
    const probe = vi.spyOn(globalThis, "fetch");
    expect(await checkLiveKitAgent()).toBe("unknown");
    expect(probe).not.toHaveBeenCalled();
  });

  it("does not return a join token or leak provider errors when LiveKit fails", async () => {
    enable();
    const error = new Error("sensitive provider response");
    vi.spyOn(RoomServiceClient.prototype, "listRooms").mockRejectedValue(error);
    vi.spyOn(RoomServiceClient.prototype, "createRoom").mockRejectedValue(error);
    expect(await checkLiveKit()).toBe("unavailable");
    await expect(createLiveKitSession(user)).rejects.toMatchObject({
      statusCode: 503, code: "LIVEKIT_UNAVAILABLE", message: expect.not.stringContaining("sensitive"),
    });
  });

  it("signs distinct five-minute, microphone-only grants for the authenticated caller", async () => {
    enable();
    const create = vi.spyOn(RoomServiceClient.prototype, "createRoom").mockResolvedValue(new Room());
    const session = await createLiveKitSession(user);
    const second = await createLiveKitSession(user);
    expect(second.roomName).not.toBe(session.roomName);
    expect(create).toHaveBeenCalledWith({
      name: session.roomName, maxParticipants: 2, emptyTimeout: 300, departureTimeout: 20,
      agents: [expect.objectContaining({
        agentName: "local-receptionist", metadata: JSON.stringify({ businessId: user.businessId, userId: user.id }),
      })],
    });
    const claims = await new TokenVerifier(local.LIVEKIT_API_KEY, local.LIVEKIT_API_SECRET).verify(session.token);
    expect(claims.sub).toBe(session.identity);
    expect(Number(claims.exp) - Number(claims.nbf)).toBeCloseTo(300, -1);
    expect(claims.video).toEqual({
      room: session.roomName, roomJoin: true, canSubscribe: true, canPublish: true,
      canPublishSources: ["microphone"], canPublishData: false, canUpdateOwnMetadata: false,
    });
  });
});
