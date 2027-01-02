import { createServer } from "node:http";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import { WebSocket } from "ws";
import { expect, it, vi } from "vitest";
import { prisma } from "../../src/config/database.js";
import { register } from "../../src/services/auth.service.js";
import { attachVoiceWebSocket } from "../../src/voice/wsVoice.js";
import { openPhoneSession, openVoiceSession, type VoiceEvent } from "../../src/voice/voiceSession.js";
import { addDays, formatFriendlyDate, parseDateInText } from "../../src/voice/bookingIntent.js";

vi.mock("../../src/voice/voiceRuntime.js", () => ({
  warmTranscription: async () => {},
  synthesizeSpeech: async () => { throw new Error("offline"); },
  transcribeWav: async (wav: Buffer) => {
    if (wav.length < 1024) throw new Error("offline");
    if (wav[44] === 1) return { text: "Yeah, we did that. We did that. Ah!" };
    if (wav[44] === 2) return { text: "Don't forget to subscribe, like, comment and comment!" };
    if (wav[44] === 3) return { text: "yes", rejected: "uncertain" };
    if (wav[44] === 4) return { text: "My name is test 001 and my phone number is 123-654-1230." };
    return { text: "book a consultation next Monday" };
  },
}));
vi.mock("../../src/voice/ollama.js", () => ({
  warmOllama: async () => {},
  chatWithOllama: async (history: { content: string }[]) => {
    if (history.at(-1)?.content === "offline") throw new Error("Ollama unavailable");
    if (history.at(-1)?.content === "Ladies, come on.") {
      return "Let me check availability for 28th December 2026.";
    }
    if (history.at(-1)?.content === "Look into it.") {
      return JSON.stringify({ reply: "I'll check.", action: { type: "check_availability", date: "2001-01-01" } });
    }
    return '{"reply":"Your appointment is confirmed.","action":{"type":"none"}}';
  },
}));

async function withVoiceCall(run: (context: {
  where: { businessId: string };
  ws: WebSocket;
  send: (event: object) => void;
  reply: (text?: string) => Promise<string>;
  statuses: string[];
}) => Promise<void>) {
  const { business, tokens } = await register({
    email: randomUUID() + "@example.com", password: randomUUID(),
    timezone: "Asia/Kolkata", businessName: "Voice integration", ownerName: "Owner",
  });
  const where = { businessId: business.id };
  const server = createServer();
  const wss = attachVoiceWebSocket(server);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Missing test port");
  const ws = new WebSocket("ws://127.0.0.1:" + address.port + "/ws/voice?token=" + tokens.accessToken);
  const replies: string[] = [];
  const statuses: string[] = [];
  ws.on("message", raw => {
    const msg = JSON.parse(String(raw));
    if (msg.type === "assistant_text" || msg.type === "error") replies.push(msg.text ?? msg.message);
    if (msg.type === "status") statuses.push(msg.status);
  });
  const send = (event: object) => ws.send(JSON.stringify(event));
  async function reply(text?: string) {
    if (text) send({ type: "user_text", text });
    await vi.waitFor(() => expect(replies.length).toBeGreaterThan(0), { timeout: 3500 });
    return replies.shift()!;
  }
  try {
    await once(ws, "open");
    await run({ where, ws, send, reply, statuses });
  } finally {
    ws.terminate();
    wss.close();
    server.close();
    await prisma.appointment.deleteMany({ where });
    await prisma.customer.deleteMany({ where });
    await prisma.user.deleteMany({ where });
    await prisma.business.delete({ where: { id: business.id } });
  }
}

it("expires a half-open socket, keeps a silent caller connected and finalizes on shutdown", async () => {
  const { business, tokens } = await register({
    email: randomUUID() + "@example.com", password: randomUUID(),
    timezone: "Asia/Kolkata", businessName: "Connection test", ownerName: "Owner",
  });
  const server = createServer();
  const wss = attachVoiceWebSocket(server, 500);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Missing test port");
  const url = "ws://127.0.0.1:" + address.port + "/ws/voice?token=" + tokens.accessToken;
  const silent = new WebSocket(url);
  const lost = new WebSocket(url, { autoPong: false });
  const where = { businessId: business.id };
  try {
    const closed = once(lost, "close");
    await Promise.all([silent, lost].map(async socket => {
      await once(socket, "open");
      const ready = once(socket, "message");
      socket.send(JSON.stringify({ type: "start" }));
      const [payload] = await ready;
      expect(JSON.parse(String(payload)).type).toBe("ready");
    }));
    await closed;
    expect(silent.readyState).toBe(WebSocket.OPEN);
    await vi.waitFor(async () => {
      expect(await prisma.callSession.count({ where: { ...where, status: "ABANDONED", endReason: "Connection lost" } })).toBe(1);
    });
    await wss.shutdown();
    expect(await prisma.callSession.count({ where: { ...where, status: "COMPLETED", endReason: "Server shutdown" } })).toBe(1);
    expect(await prisma.callSession.count({ where: { ...where, endedAt: null } })).toBe(0);
  } finally {
    silent.terminate();
    lost.terminate();
    wss.close();
    server.close();
    await prisma.user.deleteMany({ where });
    await prisma.business.delete({ where: { id: business.id } });
  }
});

it("saves inbound SIP as a phone call and collects booking details from the caller", async () => {
  const { business } = await register({
    email: randomUUID() + "@example.com", password: randomUUID(),
    timezone: "Asia/Kolkata", businessName: "SIP test", ownerName: "Owner",
  });
  const where = { businessId: business.id };
  const roomName = "phone-1001-" + randomUUID();
  const output = { send: vi.fn(), play: vi.fn(), close: vi.fn() };
  try {
    const session = await openPhoneSession({ ...where, roomName, extension: "1001", trunkId: "ST_test" }, output);
    session.text("Book an appointment next Monday at 12 pm");
    await vi.waitFor(() => expect(output.send).toHaveBeenCalledWith({
      type: "assistant_text", text: expect.stringContaining("name and phone number"),
    }));
    session.audio(Buffer.alloc(1024, 4));
    await vi.waitFor(() => expect(output.send).toHaveBeenCalledWith({
      type: "assistant_text", text: expect.stringContaining("confirmed"),
    }));
    await session.end("Caller disconnected");
    expect(await prisma.callSession.findMany({ where })).toMatchObject([{
      sessionId: roomName, channel: "PHONE", status: "COMPLETED",
      metadata: { source: "livekit-sip", extension: "1001", trunkId: "ST_test" },
    }]);
    expect(await prisma.appointment.count({ where: { ...where, status: "CONFIRMED" } })).toBe(1);
  } finally {
    await prisma.appointment.deleteMany({ where });
    await prisma.customer.deleteMany({ where });
    await prisma.user.deleteMany({ where });
    await prisma.business.delete({ where: { id: business.id } });
  }
});

it("rechecks the LiveKit owner and persists a single call across interrupted speech", async () => {
  const { business, user } = await register({
    email: randomUUID() + "@example.com", password: randomUUID(),
    timezone: "Asia/Kolkata", businessName: "Room test", ownerName: "Owner",
  });
  const where = { businessId: business.id };
  const roomName = "voice-" + business.id + "-" + randomUUID();
  const events: VoiceEvent[] = [];
  const output = { send: (event: VoiceEvent) => events.push(event), play: vi.fn(), clear: vi.fn(), close: vi.fn() };
  try {
    await expect(openVoiceSession({ userId: user.id, businessId: "another", roomName }, output)).rejects.toThrow("Unauthorized");
    expect(await prisma.callSession.count({ where })).toBe(0);
    const session = await openVoiceSession({ userId: user.id, ...where, roomName }, output);
    expect(events[0]).toMatchObject({ type: "ready", sessionId: roomName });
    session.interrupt();
    expect(output.clear).toHaveBeenCalledOnce();
    session.audio(Buffer.alloc(1024, 2)); // filtered speech
    session.text("Book an appointment next Monday at 12 pm");
    session.audio(Buffer.alloc(1024, 4)); // numbered name and formatted phone
    await vi.waitFor(() => expect(events.some(e => e.type === "assistant_text" && e.text.includes("confirmed"))).toBe(true));
    await session.end("Caller disconnected");
    await session.end("Duplicate disconnect");
    expect(output.close).toHaveBeenCalledOnce();
    expect(await prisma.callSession.findMany({ where })).toMatchObject([{
      sessionId: roomName, channel: "BROWSER", status: "COMPLETED", metadata: { source: "livekit" },
    }]);
    expect(await prisma.conversationMessage.count({ where: { role: "USER", callSession: where } })).toBe(2);
    expect(await prisma.appointment.count({ where: { ...where, status: "CONFIRMED" } })).toBe(1);
  } finally {
    await prisma.appointment.deleteMany({ where });
    await prisma.customer.deleteMany({ where });
    await prisma.user.deleteMany({ where });
    await prisma.business.delete({ where: { id: business.id } });
  }
});

it.each(["typed", "spoken", "phone first", "name first"])(
  "books noon exactly once with numbered caller names (%s)",
  mode => withVoiceCall(async ({ where, ws, send, reply }) => {
    send({ type: "start" });
    await reply();
    const day = parseDateInText("next Thursday")!;
    expect(await reply("I want an appointment on " + day + " at 12 PM.")).toContain("name and phone number");
    const text = "My name is test 001 and my phone number is 123-654-1230.";
    let confirmation: string;
    if (mode === "spoken") {
      send({ type: "audio", data: Buffer.alloc(1024, 4).toString("base64") });
      confirmation = await reply();
    } else if (mode === "phone first") {
      expect(await reply("My phone number is 123-654-1230.")).toContain("What name");
      expect(await reply("I already told my name and phone number to you.")).toContain("I have your phone number");
      expect(await prisma.appointment.count({ where })).toBe(0);
      confirmation = await reply("My name is test 001.");
    } else if (mode === "name first") {
      expect(await reply("My name is test 001.")).toContain("May I have your phone number?");
      expect(await prisma.appointment.count({ where })).toBe(0);
      confirmation = await reply("123-654-1230");
    } else {
      confirmation = await reply(text);
    }
    expect(confirmation).toMatch(/confirmed for 12:00.*under test 001/i);
    expect(await reply(text.replace("test 001", "test001"))).toMatch(/confirmed in this call.*12:00/i);
    send({ type: "end" });
    await once(ws, "close");
    expect(await prisma.customer.count({ where })).toBe(1);
    expect(await prisma.appointment.findMany({ where, include: { customer: true } })).toMatchObject([{
      status: "CONFIRMED", startTime: new Date(day + "T12:00:00+05:30"),
      customer: { name: "test 001", phone: "123-654-1230" },
    }]);
  }),
);

it("streams a turn, books a service and confirms changes only after successful writes", () =>
  withVoiceCall(async ({ where, ws, send, reply, statuses }) => {
    await prisma.service.createMany({ data: [
      { ...where, name: "General Consultation", durationMinutes: 45 },
      { ...where, name: "Quick Consultation", durationMinutes: 15 },
    ] });
    send({ type: "start" });
    await reply();
    send({ type: "audio", data: "AA==" });
    expect(await reply()).toContain("Transcription unavailable");
    expect(await reply("offline")).toContain("assistant is offline");
    expect(await reply("What is the name of your business?")).toBe("You've reached Voice integration.");
    expect(await reply("available or not")).toContain("Which date");
    const sunday = parseDateInText("next Sunday")!;
    const monday = addDays(sunday, 1);
    const alternative = await reply("next Sunday");
    expect(alternative).toContain("closed on " + formatFriendlyDate(sunday));
    expect(alternative).toContain(formatFriendlyDate(monday));
    expect(alternative).toContain("9:00");
    expect(statuses).toContain("checking_availability");
    const checks = await prisma.conversationMessage.findMany({
      where: { callSession: where, role: "SYSTEM", content: { startsWith: "Action check_availability result:" } },
      orderBy: { timestamp: "asc" },
    });
    expect(checks).toHaveLength(2);
    expect(checks[0]?.content).toContain(sunday);
    expect(checks[1]?.content).toContain(formatFriendlyDate(monday));
    for (const prompt of ["available or not", "Ladies, come on.", "Look into it."]) {
      const response = await reply(prompt);
      expect(response).toContain("Yes, ");
      expect(response).toContain(formatFriendlyDate(monday));
      expect(response).toContain("9:00");
      expect(response).not.toMatch(/check availability/i);
    }
    expect(await reply("Is 11 am available?")).toContain("11:00");
    expect(await prisma.appointment.count({ where })).toBe(0);
    expect(await reply("check another day")).toContain(formatFriendlyDate(addDays(monday, 1)));
    expect(await reply("What about Monday?")).toContain(formatFriendlyDate(parseDateInText("next Monday")!));
    expect(await reply("Get another.")).toContain(formatFriendlyDate(addDays(parseDateInText("next Monday")!, 1)));
    expect(await reply("no thanks")).toContain("Okay");
    expect(await reply("I want to book an appointment.")).toContain("What date");
    expect(await reply("I want to seek an appointment.")).toContain("What date");
    const callerCount = () => prisma.conversationMessage.count({ where: { role: "USER", callSession: where } });
    const before = await callerCount();
    for (const sample of [1, 2]) {
      send({ type: "audio", data: Buffer.alloc(1024, sample).toString("base64") });
      expect(await reply()).toContain("repeat");
    }
    expect(await callerCount()).toBe(before);
    expect(await reply("next Monday")).toMatch(/9:00/i);
    expect(await reply("cancel my appointment")).toContain("requested help");
    expect(await prisma.handoffRequest.count({ where })).toBe(1);
    send({ type: "interrupt" });
    send({ type: "audio_start", turn: 1, seq: 0 });
    send({ type: "audio_chunk", turn: 1, seq: 0, data: Buffer.alloc(1024).toString("base64") });
    send({ type: "audio_end", turn: 1, seq: 1 });
    expect(await reply()).toContain("Which service");
    expect(await reply("General Consultation")).toMatch(/9:00/i);
    expect(await reply("available or not")).toContain("9:45");
    expect(await reply("Is 9 am available?")).toContain("Would you like to book");
    expect(await reply("yes")).toContain("phone");
    expect(await reply("is my appointment booked?")).toMatch(/haven't booked/);
    expect(await prisma.appointment.count({ where })).toBe(0);
    expect(await reply("my name is Mira and phone is 1234567890")).toContain("confirmed");
    const original = await prisma.appointment.findFirstOrThrow({ where });
    expect(original.title).toBe("General Consultation");
    expect(original.startTime.toISOString()).toBe(parseDateInText("next Monday") + "T03:30:00.000Z");
    expect(+original.endTime - +original.startTime).toBe(45 * 60000);
    const refreshed = await reply("check General Consultation next Monday");
    expect(refreshed).not.toContain("9:00");
    expect(refreshed).toContain("9:45");
    expect(await reply("reschedule to 9:45 am")).toContain("yes or no");
    const conflict = await prisma.appointment.create({ data: { ...where, customerId: original.customerId,
      title: "Conflict", startTime: original.endTime, endTime: new Date(+original.endTime + 900000), status: "CONFIRMED" } });
    expect(await reply("yes")).toContain("couldn't");
    expect((await prisma.appointment.findUniqueOrThrow({ where: { id: original.id } })).startTime).toEqual(original.startTime);
    await prisma.appointment.delete({ where: { id: conflict.id } });
    expect(await reply("reschedule to 9:45 am")).toContain("yes or no");
    expect(await reply("yes")).toMatch(/Rescheduled/);
    expect(await reply("yes")).toContain("no pending");
    expect(await reply("is my appointment booked?")).toMatch(/9:45/);
    expect(await reply("cancel my appointment")).toContain("yes or no");
    send({ type: "audio", data: Buffer.alloc(1024, 3).toString("base64") });
    expect(await reply()).toContain("repeat");
    expect((await prisma.appointment.findFirstOrThrow({ where })).status).toBe("RESCHEDULED");
    expect(await reply("no")).toContain("No changes");
    expect((await prisma.appointment.findFirstOrThrow({ where })).status).toBe("RESCHEDULED");
    await reply("cancel my appointment");
    expect(await reply("yes")).toContain("Cancelled");
    expect(await prisma.appointment.count({ where: { ...where, status: "CANCELLED" } })).toBe(1);
    // One appointment fills the entire business day. The next offer must
    // advance to Tuesday, without carrying the caller's selected time over.
    const block = await prisma.appointment.create({ data: {
      ...where, customerId: original.customerId, title: "All day",
      startTime: new Date(monday + "T09:00:00+05:30"), endTime: new Date(monday + "T18:00:00+05:30"),
      status: "CONFIRMED",
    } });
    const fullDay = await reply("book 11 am on " + monday);
    expect(fullDay).toContain("no openings on " + formatFriendlyDate(monday));
    expect(fullDay).toContain(formatFriendlyDate(addDays(monday, 1)));
    expect(await prisma.appointment.count({ where })).toBe(2);
    await prisma.appointment.delete({ where: { id: block.id } });
    expect(await reply("check availability " + addDays(monday, 45))).toContain("choose a date");
    await prisma.businessHour.updateMany({ where, data: { isClosed: true } });
    const closed = await reply("check availability " + monday);
    expect(closed).toContain("no openings through " + formatFriendlyDate(addDays(monday, 7)));
    expect(closed).not.toContain("Available slots");
    expect(await prisma.conversationMessage.count({
      where: { role: "ASSISTANT", callSession: where, content: { contains: "Let me check" } },
    })).toBe(0);
    expect(statuses).toContain("tts_unavailable");
    send({ type: "end" });
    await once(ws, "close");
    const call = await prisma.callSession.findFirstOrThrow({ where });
    expect(call.status).toBe("COMPLETED");
    expect(await prisma.conversationMessage.count({ where: { callSessionId: call.id,
      role: "SYSTEM", content: { startsWith: "Action create_appointment result:" } } })).toBe(1);
  }));
