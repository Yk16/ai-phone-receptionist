import { WebSocketServer, WebSocket } from "ws";
import type { IncomingMessage } from "node:http";
import type { Server } from "node:http";
import { randomUUID } from "node:crypto";
import { prisma } from "../config/database.js";
import { env } from "../config/env.js";
import { verifyAccessToken, cookieNames } from "../utils/auth.js";
import { chatWithOllama } from "./ollama.js";
import { transcribeWav, synthesizeSpeech } from "./voiceRuntime.js";
import { buildSystemPrompt, loadVoiceContext, parseReceptionistReply, type ReceptionistReply } from "./receptionist.js";
import type { ChatMessage } from "./ollama.js";
import { getAvailability, createAppointment } from "../services/appointment.service.js";
import { createCustomer } from "../services/customer.service.js";
import { createHandoff } from "../services/handoff.service.js";
import { getLocalDateString } from "../utils/timezone.js";
import {
  buildSlotListReply,
  claimsBookingConfirmation,
  findSlotForTime,
  formatFriendlyDate,
  formatLocalSlot,
  matchSlotChoice,
  parseCallerDetails,
  parseDateInText,
  parseTimeInText,
  isAvailabilityRequest,
  isBookingRequest,
  type AvailabilityInfo,
  type CallerDetails,
  type ParsedTime,
  type Slot,
} from "./bookingIntent.js";

type ClientEvent =
  | { type: "start"; customerName?: string; customerPhone?: string }
  | { type: "user_text"; text: string }
  | { type: "audio"; data: string; mime?: string } // base64 wav/pcm16
  | { type: "end" }
  | { type: "ping" };

type ServerEvent =
  | { type: "ready"; callSessionId: string; sessionId: string; businessName: string; greeting: string }
  | { type: "assistant_text"; text: string }
  | { type: "user_text"; text: string }
  | { type: "assistant_audio"; audioBase64: string; mime: string }
  | { type: "status"; status: string }
  | { type: "error"; message: string }
  | { type: "ended"; summary?: string | null }
  | { type: "pong" };

interface SessionState {
  ws: WebSocket;
  businessId: string;
  businessTimezone: string;
  userId: string;
  callSessionId: string;
  sessionId: string;
  customerId: string | null;
  callerName: string | null;
  callerPhone: string | null;
  lastAvailability: AvailabilityInfo | null;
  pendingSlot: Slot | null;
  pendingDate: string | null;
  pendingServiceId: string | null;
  confirmedAppointments: Array<{ id: string; startTime: string; title: string }>;
  history: ChatMessage[];
  busy: boolean;
  ended: boolean;
  startedAt: Date;
}

function parseCookies(header: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(";")) {
    const [k, ...rest] = part.trim().split("=");
    if (!k) continue;
    out[k] = decodeURIComponent(rest.join("=") || "");
  }
  return out;
}

function getTokenFromUpgrade(req: IncomingMessage): string | null {
  const url = new URL(req.url ?? "/", "http://localhost");
  const token = url.searchParams.get("token");
  if (token) return token;
  const cookies = parseCookies(req.headers.cookie);
  return cookies[cookieNames.ACCESS_COOKIE] || null;
}

function send(ws: WebSocket, event: ServerEvent) {
  if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(event));
}

function wavFromPcm16(pcm: Buffer, sampleRate = 16000, channels = 1): Buffer {
  const bitsPerSample = 16;
  const byteRate = sampleRate * channels * (bitsPerSample / 8);
  const blockAlign = channels * (bitsPerSample / 8);
  const header = Buffer.alloc(44);
  header.write("RIFF", 0);
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write("WAVE", 8);
  header.write("fmt ", 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write("data", 36);
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

export function attachVoiceWebSocket(server: Server) {
  const wss = new WebSocketServer({ noServer: true });

  server.on("upgrade", (req, socket, head) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    if (url.pathname !== "/ws/voice") return;
    const token = getTokenFromUpgrade(req);
    if (!token) {
      socket.write("HTTP/1.1 401 Unauthorized\r\n\r\n");
      socket.destroy();
      return;
    }
    let payload;
    try {
      payload = verifyAccessToken(token);
      if (payload.type !== "access") throw new Error("bad token");
    } catch {
      socket.write("HTTP/1.1 401 Unauthorized\r\n\r\n");
      socket.destroy();
      return;
    }

    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit("connection", ws, req, payload);
    });
  });

  wss.on("connection", (ws: WebSocket, _req: IncomingMessage, payload: any) => {
    let state: SessionState | null = null;

    ws.on("message", async (raw) => {
      let msg: ClientEvent;
      try {
        msg = JSON.parse(String(raw)) as ClientEvent;
      } catch {
        send(ws, { type: "error", message: "Invalid JSON message" });
        return;
      }

      if (msg.type === "ping") { send(ws, { type: "pong" }); return; }

      if (msg.type === "start") {
        if (state) return;
        try {
          const user = await prisma.user.findUnique({ where: { id: payload.sub }, select: { id: true, businessId: true, isActive: true } });
          if (!user || !user.isActive) { send(ws, { type: "error", message: "Unauthorized" }); ws.close(); return; }
          const ctx = await loadVoiceContext(prisma, user.businessId);
          if (!ctx) { send(ws, { type: "error", message: "Business not found" }); ws.close(); return; }
          const sessionId = randomUUID();
          const call = await prisma.callSession.create({
            data: {
              businessId: user.businessId,
              sessionId,
              channel: "BROWSER",
              status: "IN_PROGRESS",
              startedAt: new Date(),
              metadata: { source: "dashboard-web-voice" },
            },
          });
          const system = buildSystemPrompt(ctx, env.voiceSystemPrompt);
          const startDetails = parseCallerDetails([msg.customerName, msg.customerPhone].filter(Boolean).join(" "));
          state = {
            ws,
            businessId: user.businessId,
            businessTimezone: ctx.timezone,
            userId: user.id,
            callSessionId: call.id,
            sessionId,
            customerId: null,
            callerName: msg.customerName?.trim() || startDetails.name,
            callerPhone: msg.customerPhone?.trim() || startDetails.phone,
            lastAvailability: null,
            pendingSlot: null,
            pendingDate: null,
            pendingServiceId: null,
            confirmedAppointments: [],
            history: [{ role: "system", content: system }],
            busy: false,
            ended: false,
            startedAt: call.startedAt,
          };
          const greeting = ctx.greetingMessage?.trim() || `Thank you for calling ${ctx.businessName}. How can I help you today?`;
          await prisma.conversationMessage.create({ data: { callSessionId: call.id, role: "ASSISTANT", content: greeting, metadata: { kind: "greeting" } } });
          state.history.push({ role: "assistant", content: greeting });
          send(ws, { type: "ready", callSessionId: call.id, sessionId, businessName: ctx.businessName, greeting });
          // also return greeting as normal assistant message/audio
          send(ws, { type: "assistant_text", text: greeting });
          void synthesizeAndSend(state, greeting);
        } catch (error) {
          send(ws, { type: "error", message: error instanceof Error ? error.message : "Failed to start call" });
        }
        return;
      }

      if (!state) { send(ws, { type: "error", message: "Call not started" }); return; }
      if (state.busy) { send(ws, { type: "status", status: "busy" }); return; }

      if (msg.type === "user_text") {
        await handleUserText(state, msg.text);
        return;
      }

      if (msg.type === "audio") {
        await handleAudio(state, msg.data, msg.mime);
        return;
      }

      if (msg.type === "end") {
        await endCall(state, "Call ended by user");
        return;
      }
    });

    ws.on("close", async () => {
      if (state && !state.ended) {
        await endCall(state, "Disconnected").catch(() => undefined);
      }
    });
  });

  return wss;
}

async function handleAudio(state: SessionState, base64: string, mime?: string) {
  state.busy = true;
  send(state.ws, { type: "status", status: "transcribing" });
  try {
    const raw = Buffer.from(base64, "base64");
    // If client sent raw pcm16, wrap as wav; if it sent wav, pass through.
    const wav = (mime || "").includes("wav") || (raw.subarray(0,4).toString("ascii") === "RIFF") ? raw : wavFromPcm16(raw, 16000, 1);
    let text = "";
    try {
      const result = await transcribeWav(wav);
      text = (result.text || "").trim();
    } catch (error) {
      send(state.ws, { type: "error", message: `Speech-to-text unavailable: ${error instanceof Error ? error.message : String(error)}` });
      return;
    }
    if (!text) {
      send(state.ws, { type: "status", status: "idle" });
      return;
    }
    await handleUserText(state, text);
  } finally {
    state.busy = false;
  }
}

async function handleUserText(state: SessionState, text: string) {
  const content = text.trim();
  if (!content) return;
  state.busy = true;
  send(state.ws, { type: "user_text", text: content });
  send(state.ws, { type: "status", status: "thinking" });
  try {
    await prisma.conversationMessage.create({ data: { callSessionId: state.callSessionId, role: "USER", content } });
    state.history.push({ role: "user", content });

    const details = parseCallerDetails(content, { name: state.callerName, phone: state.callerPhone } as CallerDetails);
    state.callerName = details.name;
    state.callerPhone = details.phone;

    const now = new Date();
    const date = parseDateInText(content, now, state.businessTimezone);
    const time = parseTimeInText(content);
    const askingAvailability = isAvailabilityRequest(content);
    const askingBooking = isBookingRequest(content);

    // Deterministic booking path: never rely on a small local model to format
    // ISO-8601 timestamps or to remember to emit a JSON action.
    const slotChoice = askingAvailability ? null : matchSlotChoice(content, state.lastAvailability);
    if (slotChoice && state.lastAvailability) {
      await handleDeterministicBooking(state, state.lastAvailability.date, slotChoice.slot);
      return;
    }

    if (state.pendingSlot && (details.name || details.phone) && !date && !askingAvailability) {
      await handleDeterministicBooking(state, state.pendingDate ?? state.lastAvailability?.date ?? getLocalDateString(now, state.businessTimezone), state.pendingSlot);
      return;
    }

    if (date && time && askingBooking && !askingAvailability) {
      await handleExplicitBooking(state, date, time);
      return;
    }

    if (date && (askingAvailability || askingBooking)) {
      await handleDeterministicAvailability(state, date);
      return;
    }

    let parsed = await generateReceptionistReply(state);

    // Execute actions and feed factual results back to the model so it can
    // confirm what actually happened (slots found, booking created, errors).
    for (let step = 0; step < 2 && parsed.action && parsed.action.type !== "none"; step += 1) {
      const actionLabel = parsed.action.type;
      const actionResult = await executeAction(state, parsed).catch((e) => `Action failed: ${e instanceof Error ? e.message : String(e)}`);

      await prisma.conversationMessage.create({
        data: {
          callSessionId: state.callSessionId,
          role: "SYSTEM",
          content: `Action ${actionLabel} result: ${actionResult}`,
          metadata: { kind: "action_result", action: actionLabel },
        },
      });
      state.history.push({
        role: "system",
        content: `SYSTEM ACTION RESULT (${actionLabel}): ${actionResult}. Use this factual result to answer the caller. Do not claim success unless the result confirms it. If slots are available, list a few clearly and ask which one to book. If booking is missing required info, ask for it.`,
      });

      send(state.ws, { type: "status", status: "thinking" });
      parsed = await generateReceptionistReply(state);
    }

    const finalReply = guardConfirmationClaim(parsed.reply?.trim() || "Sorry, I couldn't respond just now.", state);
    await sendAssistantReply(state, finalReply);

    if (parsed.endCall) {
      await endCall(state, parsed.summary || finalReply, parsed.sentiment ?? "NEUTRAL");
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    send(state.ws, { type: "error", message: `Assistant error: ${message}` });
  } finally {
    state.busy = false;
  }
}

async function sendAssistantReply(state: SessionState, text: string) {
  await prisma.conversationMessage.create({ data: { callSessionId: state.callSessionId, role: "ASSISTANT", content: text } });
  state.history.push({ role: "assistant", content: text });
  send(state.ws, { type: "assistant_text", text });
  void synthesizeAndSend(state, text);
}

/** Blocks any claim that an appointment was booked when no booking exists in this call. */
function guardConfirmationClaim(reply: string, state: SessionState): string {
  if (state.confirmedAppointments.length > 0 || !claimsBookingConfirmation(reply)) return reply;
  if (state.pendingSlot && state.lastAvailability) {
    return `I haven't booked it yet. I can book ${formatLocalSlot(state.pendingSlot.startTime, state.businessTimezone)} on ${formatFriendlyDate(state.lastAvailability.date)}. May I have your name and phone number?`;
  }
  if (state.lastAvailability && state.lastAvailability.slots.some((s) => s.available !== false)) {
    return `I haven't booked an appointment yet. ${buildSlotListReply(state.lastAvailability.date, state.businessTimezone, state.lastAvailability.slots)} May I have your name and phone number as well?`;
  }
  return "I haven't booked an appointment yet. Please tell me the date, time, and your name and phone number, and I'll book it for you.";
}

async function recordActionResult(state: SessionState, actionLabel: string, result: string) {
  await prisma.conversationMessage.create({
    data: {
      callSessionId: state.callSessionId,
      role: "SYSTEM",
      content: `Action ${actionLabel} result: ${result}`,
      metadata: { kind: "action_result", action: actionLabel },
    },
  });
  state.history.push({
    role: "system",
    content: `SYSTEM ACTION RESULT (${actionLabel}): ${result}. Use this factual result to answer the caller. Do not claim success unless the result confirms it.`,
  });
}

async function handleDeterministicAvailability(state: SessionState, date: string) {
  try {
    const avail = await getAvailability(state.businessId, { date }) as AvailabilityInfo;
    state.lastAvailability = avail;
    state.pendingSlot = null;
    state.pendingDate = date;
    const slots = avail.slots ?? [];
    const result = avail.closed
      ? `Closed on ${date} (${avail.timezone}).`
      : buildSlotListReply(date, avail.timezone, slots);
    await recordActionResult(state, "check_availability", result);
    await sendAssistantReply(state, result);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await sendAssistantReply(state, `Sorry, I couldn't check availability: ${message}`);
  }
}

async function handleExplicitBooking(state: SessionState, date: string, time: ParsedTime) {
  try {
    const avail = await getAvailability(state.businessId, { date }) as AvailabilityInfo;
    state.lastAvailability = avail;
    state.pendingDate = date;
    const match = findSlotForTime(avail, time);
    if (!match) {
      const reply = `Sorry, ${time.hour}:${String(time.minute).padStart(2, "0")} on ${formatFriendlyDate(date)} is not available. ${buildSlotListReply(date, avail.timezone, avail.slots ?? [])}`;
      await sendAssistantReply(state, reply);
      return;
    }
    if (match.slot.available === false) {
      const reply = `Sorry, ${formatLocalSlot(match.slot.startTime, avail.timezone)} on ${formatFriendlyDate(date)} is already booked. ${buildSlotListReply(date, avail.timezone, avail.slots ?? [])}`;
      await sendAssistantReply(state, reply);
      return;
    }
    await handleDeterministicBooking(state, date, match.slot);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await sendAssistantReply(state, `Sorry, I couldn't check availability: ${message}`);
  }
}

async function handleDeterministicBooking(state: SessionState, date: string, slot: Slot) {
  const tz = state.businessTimezone;
  const slotLabel = formatLocalSlot(slot.startTime, tz);
  const dateLabel = formatFriendlyDate(date);

  if (!state.callerName) {
    state.pendingSlot = slot;
    state.pendingDate = date;
    await sendAssistantReply(state, `I can book ${slotLabel} on ${dateLabel}. May I have your name and phone number?`);
    return;
  }

  try {
    if (!state.customerId) {
      const customer = await createCustomer(state.businessId, {
        name: state.callerName,
        phone: state.callerPhone ?? null,
        email: null,
        notes: "Created during voice call",
      });
      state.customerId = customer.id;
      await prisma.callSession.update({ where: { id: state.callSessionId }, data: { customerId: customer.id } }).catch(() => undefined);
      await recordActionResult(state, "create_customer", `Customer created: ${customer.name} (${customer.phone ?? "no phone"}) id=${customer.id}.`);
    }

    const appt = await createAppointment(state.businessId, {
      customerId: state.customerId,
      serviceId: state.pendingServiceId,
      title: "Appointment",
      description: "Booked by AI receptionist",
      startTime: slot.startTime,
      endTime: slot.endTime,
      status: "CONFIRMED",
    });
    state.confirmedAppointments.push({ id: appt.id, startTime: appt.startTime.toISOString(), title: appt.title });
    state.pendingSlot = null;
    state.pendingDate = null;
    await recordActionResult(state, "create_appointment", `Appointment confirmed: ${appt.title} at ${appt.startTime.toISOString()} (id=${appt.id}, status=${appt.status}).`);
    await sendAssistantReply(state, `Your appointment is confirmed for ${slotLabel} on ${dateLabel}${state.callerPhone ? `, under ${state.callerName}` : ""}. Thank you for calling!`);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await recordActionResult(state, "create_appointment", `Appointment not created: ${message}`);
    const alternatives = state.lastAvailability?.date === date
      ? ` ${buildSlotListReply(date, tz, state.lastAvailability.slots)}`
      : "";
    await sendAssistantReply(state, `Sorry, I couldn't book ${slotLabel} on ${dateLabel}: ${message}.${alternatives}`);
  }
}

async function generateReceptionistReply(state: SessionState): Promise<ReceptionistReply> {
  const trimmedHistory: ChatMessage[] = state.history[0]
    ? [state.history[0], ...state.history.slice(-20)]
    : state.history.slice(-20);
  const raw = await chatWithOllama(trimmedHistory);
  return parseReceptionistReply(raw);
}

function formatSlot(iso: string, timeZone: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat("en-IN", {
    timeZone,
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  }).format(d);
}

async function executeAction(state: SessionState, parsed: ReceptionistReply): Promise<string | null> {
  const action = parsed.action;
  if (!action || action.type === "none") return null;

  if (action.type === "check_availability") {
    const avail = await getAvailability(state.businessId, { date: action.date, serviceId: action.serviceId || undefined });
    const slots = ((avail as any).slots ?? []).filter((s: any) => s.available);
    const tz = (avail as any).timezone || "UTC";
    state.lastAvailability = avail as AvailabilityInfo;
    state.pendingDate = action.date;
    const preview = slots.slice(0, 8).map((s: any) => `${formatSlot(s.startTime, tz)} (${s.startTime})`);
    if (slots.length === 0) return `No available slots on ${action.date} (${tz}).`;
    return `Available slots on ${action.date} (${tz}): ${preview.join(", ")}${slots.length > 8 ? `, and ${slots.length - 8} more` : ""}.`;
  }

  if (action.type === "create_customer") {
    const customer = await createCustomer(state.businessId, { name: action.name, phone: action.phone ?? null, email: action.email ?? null, notes: action.notes ?? null });
    state.customerId = customer.id;
    state.callerName = customer.name;
    state.callerPhone = customer.phone;
    await prisma.callSession.update({ where: { id: state.callSessionId }, data: { customerId: customer.id } }).catch(() => undefined);
    return `Customer created: ${customer.name} (${customer.phone ?? "no phone"}) id=${customer.id}.`;
  }

  if (action.type === "create_appointment") {
    let customerId = action.customerId || state.customerId;
    if (!customerId && action.customerName) {
      const customer = await createCustomer(state.businessId, { name: action.customerName, phone: action.customerPhone ?? null, email: null, notes: "Created during voice call" });
      customerId = customer.id;
      state.customerId = customer.id;
      await prisma.callSession.update({ where: { id: state.callSessionId }, data: { customerId: customer.id } }).catch(() => undefined);
    }
    if (!customerId) return "Appointment not created: missing customer. Ask for caller name and phone, create customer, then book.";
    if (!action.startTime || !action.endTime) return "Appointment not created: missing startTime/endTime.";
    const appt = await createAppointment(state.businessId, {
      customerId,
      serviceId: action.serviceId || null,
      title: action.title,
      description: action.description ?? "Booked by AI receptionist",
      startTime: action.startTime,
      endTime: action.endTime,
      status: "CONFIRMED",
    });
    state.confirmedAppointments.push({ id: appt.id, startTime: appt.startTime.toISOString(), title: appt.title });
    return `Appointment confirmed: ${appt.title} at ${appt.startTime.toISOString()} (id=${appt.id}, status=${appt.status}).`;
  }

  if (action.type === "create_handoff") {
    const handoff = await createHandoff(state.businessId, {
      callSessionId: state.callSessionId,
      customerId: state.customerId,
      reason: action.reason,
      notes: action.notes ?? null,
      priority: action.priority ?? "NORMAL",
    } as any);
    await prisma.callSession.update({ where: { id: state.callSessionId }, data: { status: "COMPLETED" } }).catch(() => undefined);
    return `Handoff created (id=${handoff.id}, priority=${handoff.priority}).`;
  }

  return null;
}

async function synthesizeAndSend(state: SessionState, text: string) {
  try {
    send(state.ws, { type: "status", status: "speaking" });
    const { wavPath } = await synthesizeSpeech(text);
    const fs = await import("node:fs/promises");
    const buf = await fs.readFile(wavPath);
    await fs.rm(wavPath, { force: true }).catch(() => undefined);
    send(state.ws, { type: "assistant_audio", audioBase64: buf.toString("base64"), mime: "audio/wav" });
  } catch (error) {
    // TTS is optional; text was already sent.
    send(state.ws, { type: "status", status: "tts_unavailable" });
  } finally {
    if (!state.ended) send(state.ws, { type: "status", status: "idle" });
  }
}

async function endCall(state: SessionState, summary?: string | null, sentiment: "POSITIVE" | "NEUTRAL" | "NEGATIVE" = "NEUTRAL") {
  if (state.ended) return;
  state.ended = true;
  const endedAt = new Date();
  const durationSeconds = Math.max(0, Math.round((endedAt.getTime() - state.startedAt.getTime()) / 1000));
  await prisma.callSession.update({
    where: { id: state.callSessionId },
    data: { status: "COMPLETED", endedAt, durationSeconds, summary: summary ?? null, sentiment },
  }).catch(() => undefined);
  send(state.ws, { type: "ended", summary: summary ?? null });
  try { state.ws.close(); } catch {}
}
