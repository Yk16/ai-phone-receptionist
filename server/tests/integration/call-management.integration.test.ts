import { randomUUID } from "node:crypto";
import request from "supertest";
import { afterEach, expect, it, vi } from "vitest";
import { app } from "../../src/app.js";
import { prisma } from "../../src/config/database.js";
import { register } from "../../src/services/auth.service.js";
import { openVoiceSession } from "../../src/voice/voiceSession.js";
import { expireLostCalls } from "../../src/voice/callLifecycle.js";

vi.mock("../../src/voice/voiceRuntime.js", () => ({
  warmTranscription: async () => {},
  synthesizeSpeech: async () => { throw new Error("test audio disabled"); },
}));
vi.mock("../../src/voice/ollama.js", () => ({ warmOllama: async () => {} }));

const businesses: string[] = [];
async function account() {
  const { business, user, tokens } = await register({
    email: randomUUID() + "@example.com", password: randomUUID(),
    timezone: "Asia/Kolkata", businessName: "Call management", ownerName: "Owner",
  });
  businesses.push(business.id);
  return { businessId: business.id, userId: user.id, auth: { Authorization: "Bearer " + tokens.accessToken } };
}

afterEach(async () => {
  for (const businessId of businesses.splice(0)) {
    await prisma.user.deleteMany({ where: { businessId } });
    await prisma.business.delete({ where: { id: businessId } });
  }
});

it("restricts live transcripts and hang-ups to the business and waits for worker acknowledgement", async () => {
  const { auth, ...owner } = await account();
  const other = await account();
  const output = { send: vi.fn(), close: vi.fn(), play: vi.fn(), clear: vi.fn() };
  const session = await openVoiceSession(owner, output);
  try {
    const list = await request(app).get("/api/calls?live=true").set(auth).expect(200);
    expect(list.body.meta.liveCount).toBe(1);
    expect(list.body.data).toMatchObject([{ channel: "BROWSER", live: true }]);
    const path = "/api/calls/" + list.body.data[0].id;
    await request(app).post(path + "/end").expect(401);
    const hidden = await request(app).get("/api/calls?live=true").set(other.auth).expect(200);
    expect(hidden.body.meta.liveCount).toBe(0);
    expect(hidden.body.data).toEqual([]);
    await request(app).get(path).set(other.auth).expect(404);
    await request(app).get(path + "/transcript").set(other.auth).expect(404);
    await request(app).post(path + "/end").set(other.auth).expect(404);
    await request(app).patch(path).set(auth).send({ status: "COMPLETED" }).expect(409);
    await request(app).post(path + "/end").set(auth).expect(202);
    await vi.waitFor(() => expect(output.close).toHaveBeenCalledOnce(), { timeout: 6000 });
    expect(output.clear).toHaveBeenCalledOnce();
    const closed = await request(app).get(path).set(auth).expect(200);
    expect(closed.body.data).toMatchObject({
      status: "COMPLETED", live: false, endRequestedBy: owner.userId, endReason: "Ended by staff",
      durationSeconds: expect.any(Number), endedAt: expect.any(String),
    });
    await request(app).post(path + "/end").set(auth).expect(409);
    expect((await request(app).get("/api/calls?live=true").set(auth)).body.data).toEqual([]);
  } finally {
    await session.end("Test cleanup");
  }
});

it("filters live calls, preserves legacy history and expires only stale worker records", async () => {
  const { businessId, auth } = await account();
  const startedAt = new Date(Date.now() - 240_000);
  const add = (voiceHeartbeatAt: Date | null) => prisma.callSession.create({
    data: { businessId, voiceHeartbeatAt, startedAt, sessionId: randomUUID(), status: "IN_PROGRESS",
      channel: "PHONE", metadata: { source: "livekit-sip", extension: "2345" } },
  });
  const old = await add(null);
  const lost = await add(new Date(+startedAt + 10_000));
  const active = await add(new Date());
  const results = await request(app).get("/api/calls?channel=PHONE&search=2345&live=true").set(auth).expect(200);
  expect(results.body.data).toMatchObject([{ id: active.id, live: true }]);
  const end = (id: string) => request(app).post("/api/calls/" + id + "/end").set(auth);
  await end(old.id).expect(409);
  await end(lost.id).expect(409);
  const first = await end(active.id).expect(202);
  expect((await end(active.id).expect(202)).body.data).toEqual(first.body.data);
  await expireLostCalls();
  const get = (id: string) => prisma.callSession.findUniqueOrThrow({ where: { id } });
  expect(await get(lost.id)).toMatchObject({ status: "ABANDONED", endedAt: lost.voiceHeartbeatAt, durationSeconds: 10 });
  expect(await get(old.id)).toMatchObject({ status: "IN_PROGRESS", endedAt: null });
  expect(await get(active.id)).toMatchObject({ status: "IN_PROGRESS", endedAt: null });
});
