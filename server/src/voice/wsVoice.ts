import { AudioTurns, segments, type StreamEvent } from "./turns.js";
import { WebSocketServer, WebSocket } from "ws";
import type { IncomingMessage } from "node:http";
import type { Server } from "node:http";
import { randomUUID } from "node:crypto";
import { prisma } from "../config/database.js";
import { env } from "../config/env.js";
import { verifyAccessToken, cookieNames } from "../utils/auth.js";
import { SpeechFilter } from "./speechFilter.js";
import { logger } from "../utils/logger.js";
import { chatWithOllama, warmOllama } from "./ollama.js";
import { transcribeWav, synthesizeSpeech, warmTranscription } from "./voiceRuntime.js";
import { buildSystemPrompt, loadVoiceContext, parseReceptionistReply, type ReceptionistReply } from "./receptionist.js";
import type { ChatMessage } from "./ollama.js";
import { getAvailability, createAppointment, changeVoiceAppointment } from "../services/appointment.service.js";
import { createCustomer } from "../services/customer.service.js";
import { createHandoff } from "../services/handoff.service.js";
import { getLocalDateString } from "../utils/timezone.js";
import {
  buildSlotListReply,
  addDays,
  isDateFollowUp,
  refersToAvailability,
  wantsAnotherDay,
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
  | StreamEvent
  | { type: "interrupt" }
  | { type: "start"; customerName?: string; customerPhone?: string }
  | { type: "user_text"; text: string }
  | { type: "audio"; data: string; mime?: string } // base64 wav/pcm16
  | { type: "end" }
  | { type: "ping" };

type ServerEvent =
  | { type: "interrupted" }
  | { type: "ready"; callSessionId: string; sessionId: string; businessName: string; greeting: string }
  | { type: "assistant_text"; text: string }
  | { type: "user_text"; text: string }
  | { type: "assistant_audio"; audioBase64: string; mime: string }
  | { type: "status"; status: string }
  | { type: "error"; message: string }
  | { type: "ended"; summary?: string | null }
  | { type: "pong" };

interface SessionState {
  speech: SpeechFilter;
  awaitingDate: boolean;
  receivedAt: number;
  ws: WebSocket;
  businessId: string;
  businessTimezone: string;
  maxAdvanceDays: number;
  userId: string;
  callSessionId: string;
  sessionId: string;
  customerId: string | null;
  callerName: string | null;
  callerPhone: string | null;
  lastAvailability: AvailabilityInfo | null;
  pendingSlot: Slot | null;
  offeredSlot: Slot | null;
  pendingDate: string | null;
  services: Array<{ name: string; id: string }>;
  choosingService: boolean;
  change: { id: string; updatedAt: Date; date: string | null; slot?: Slot | null } | null;
  pendingServiceId: string | null;
  confirmedAppointments: Array<{ id: string; startTime: string; title: string }>;
  history: ChatMessage[];
  generation: number;
  responding: number;
  ended: boolean;
  startedAt: Date;
}

function timing(state: SessionState, stage: string, start: number, turn = state.responding, reason?: string) {
  logger.info({ callId: state.callSessionId, turn, stage, ms: Math.round(performance.now() - start), reason }, "Voice timing");
}

function warmModels(state: SessionState) {
  // Greeting synthesis starts Kokoro. Load the other workers concurrently.
  const start = performance.now();
  for (const [stage, load] of Object.entries({ whisperReady: warmTranscription, ollamaReady: warmOllama })) {
    void load().then(() => timing(state, stage, start, 0),
      () => timing(state, stage, start, 0, "unavailable"));
  }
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
  const wss = new WebSocketServer({ noServer: true, maxPayload: 3_000_000 });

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

    const audio = new AudioTurns();
    let pending = 0;
    let tail = Promise.resolve();
    let starting = false;
    ws.on("error", () => ws.close());
    ws.on("message", async (raw) => {
      let msg: ClientEvent;
      try {
        msg = JSON.parse(String(raw)) as ClientEvent;
        if (!msg || typeof msg.type !== "string") throw new Error();
      } catch {
        send(ws, { type: "error", message: "Invalid JSON message" });
        return;
      }

      if (msg.type === "ping") { send(ws, { type: "pong" }); return; }

      if (msg.type === "start") {
        if (state || starting) return;
        starting = true;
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
            speech: new SpeechFilter(),
            awaitingDate: false,
            receivedAt: performance.now(),
            businessId: user.businessId,
            businessTimezone: ctx.timezone,
            maxAdvanceDays: ctx.maxAdvanceDays,
            userId: user.id,
            callSessionId: call.id,
            sessionId,
            customerId: null,
            callerName: msg.customerName?.trim() || startDetails.name,
            callerPhone: msg.customerPhone?.trim() || startDetails.phone,
            lastAvailability: null,
            pendingSlot: null,
            offeredSlot: null,
            pendingDate: null,
            services: ctx.services, choosingService: false, change: null,
            pendingServiceId: null,
            confirmedAppointments: [],
            history: [{ role: "system", content: system }],
            generation: 0, responding: 0,
            ended: false,
            startedAt: call.startedAt,
          };
          if (ws.readyState !== WebSocket.OPEN) return endCall(state, "Disconnected");
          warmModels(state);
          const greeting = ctx.greetingMessage?.trim() || `Thank you for calling ${ctx.businessName}. How can I help you today?`;
          await prisma.conversationMessage.create({ data: { callSessionId: call.id, role: "ASSISTANT", content: greeting, metadata: { kind: "greeting" } } });
          state.history.push({ role: "assistant", content: greeting });
          send(ws, { type: "ready", callSessionId: call.id, sessionId, businessName: ctx.businessName, greeting });
          // also return greeting as normal assistant message/audio
          send(ws, { type: "assistant_text", text: greeting });
          void synthesizeAndSend(state, greeting);
        } catch (error) {
          send(ws, { type: "error", message: "Failed to start call. Check the API and try again." });
          ws.close();
        }
        return;
      }

      if (!state) { send(ws, { type: "error", message: "Call not started" }); return; }
      const call = state;
      if (call.ended) return;
      if (msg.type === "end") return endCall(call, "Call ended by user");
      if (msg.type === "interrupt") {
        call.generation++;
        send(ws, { type: "interrupted" });
        send(ws, { type: "status", status: pending ? "thinking" : "idle" });
        return;
      }
      let run: () => Promise<void>;
      try {
        if (msg.type === "user_text" && typeof msg.text === "string" && msg.text.length <= 4000) {
          run = () => handleUserText(call, msg.text);
        } else if (msg.type === "audio" && typeof msg.data === "string") {
          run = () => handleAudio(call, msg.data, msg.mime);
        } else if ("turn" in msg) {
          const pcm = audio.accept(msg);
          if (!pcm) return;
          run = () => handleAudio(call, pcm);
        } else throw new Error("Unsupported voice message.");
      } catch (error) {
        send(ws, { type: "error", message: (error as Error).message });
        return;
      }
      if (pending >= 3) {
        send(ws, { type: "error", message: "Too many pending questions. Please repeat after the reply." });
        return;
      }
      pending++;
      const generation = ++call.generation;
      const receivedAt = performance.now();
      tail = tail.then(async () => {
        if (call.ended) return;
        call.responding = generation;
        call.receivedAt = receivedAt;
        timing(call, "queue", receivedAt);
        await run();
      }).catch(() => send(ws, { type: "error", message: "Turn failed. Check the transcript before retrying." }))
        .finally(() => { pending--; });
    });

    ws.on("close", async () => {
      if (state && !state.ended) {
        await endCall(state, "Disconnected").catch(() => undefined);
      }
    });
  });

  return wss;
}

async function handleAudio(state: SessionState, base64: string | Buffer, mime?: string) {
  send(state.ws, { type: "status", status: "transcribing" });
  const raw = typeof base64 === "string" ? Buffer.from(base64, "base64") : base64;
  // If client sent raw pcm16, wrap as wav; if it sent wav, pass through.
  const wav = (mime || "").includes("wav") || (raw.subarray(0,4).toString("ascii") === "RIFF") ? raw : wavFromPcm16(raw, 16000, 1);
  const start = performance.now();
  let result;
  try {
    result = await transcribeWav(wav);
  } catch {
    timing(state, "whisper", start, state.responding, "unavailable");
    send(state.ws, { type: "error", message: "Transcription unavailable. Type your question or check Faster-Whisper." });
    send(state.ws, { type: "status", status: "idle" });
    return;
  }
  if (state.ended) return;
  const text = result.text.trim();
  const reason = result.rejected ?? state.speech.check(text, state.receivedAt);
  timing(state, "whisper", start, state.responding, reason);
  if (reason) {
    // Keep untrusted text out of the transcript, LLM context and actions.
    if (reason !== "duplicate" && reason !== "echo") {
      send(state.ws, { type: "error", message: "I couldn't hear that clearly. Please repeat or type your request." });
    }
    send(state.ws, { type: "status", status: "idle" });
    return;
  }
  await handleUserText(state, text);
}

export function serviceMatches(text: string, services: SessionState["services"]) {
  const words = (s: string) => s.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const phrase = " " + words(text).join(" ") + " ";
  const exact = services.filter(s => phrase.includes(" " + words(s.name).join(" ") + " "));
  if (exact.length) return exact;
  return services.filter(s => words(s.name).some(w =>
    w.length >= 4 && !["service", "appointment", "session", "with"].includes(w) && phrase.includes(" " + w + " ")));
}

async function handleChange(state: SessionState, text: string): Promise<boolean> {
  const cancel = /\bcancel\b/i.test(text);
  const move = /\b(reschedule|rebook|move|change (?:my |the )?(?:booking|appointment|time|date))\b/i.test(text);
  const respond = async (message: string) => {
    await sendAssistantReply(state, message);
    return true;
  };
  if (!cancel && !move && !state.change) return false;
  if (/\b(don't|do not|never|not to)\s+(?:cancel|reschedule|move|change)\b/i.test(text)) {
    state.change = null;
    return respond("No changes made.");
  }
  if (/^(?:no|nope|stop|never mind|nevermind|keep it|don't|do not)\b/i.test(text.trim())) {
    state.change = null;
    return respond("No changes made.");
  }
  const booking = state.confirmedAppointments.length === 1 ? state.confirmedAppointments[0] : null;
  const customerId = state.customerId;
  if (!booking || !customerId) {
    if (cancel && !booking && state.pendingSlot && !state.confirmedAppointments.length) {
      state.pendingSlot = state.pendingDate = state.lastAvailability = state.pendingServiceId = null;
      return respond("I discarded the unconfirmed slot. No appointment was changed.");
    }
    state.change = null;
    const handoff = await createHandoff(state.businessId, { callSessionId: state.callSessionId,
      reason: "Verify caller and appointment before making changes", notes: text });
    await recordActionResult(state, "create_handoff", handoff.id);
    return respond("I can't verify a single appointment from this call. I requested help from the team. No changes made.");
  }

  const tz = state.businessTimezone;
  const label = (iso: string) => formatFriendlyDate(getLocalDateString(new Date(iso), tz)) + " at " + formatLocalSlot(iso, tz);
  const original = booking.title + " on " + label(booking.startTime);
  const pending = state.change;
  if (pending && pending.slot !== undefined && !cancel && !move) {
    if (!/^(yes(,? please)?|confirm|yes,? confirm|go ahead|please confirm)[.! ]*$/i.test(text.trim())) {
      state.change = null;
      return respond("I didn't hear a clear yes. No changes made.");
    }
    state.change = null;
    const slot = pending.slot;
    const action = slot ? "reschedule_appointment" : "cancel_appointment";
    let updated;
    try {
      if (slot && pending.date) {
        const row = await prisma.appointment.findFirstOrThrow({ where: { id: pending.id, businessId: state.businessId, customerId } });
        const fresh = await readAvailability(state, pending.date, row.serviceId);
        if (!fresh.slots.some(s => s.available && s.startTime === slot.startTime && s.endTime === slot.endTime)) throw new Error("Unavailable");
      }
      if (state.ended) return true;
      updated = await changeVoiceAppointment(state.businessId, customerId, pending.id, pending.updatedAt, slot);
    } catch {
      await recordActionResult(state, action, "Change failed");
      return respond("I couldn't make that change. Please check the appointment and try again.");
    }
    if (slot) booking.startTime = updated.startTime.toISOString();
    else state.confirmedAppointments = [];
    const result = slot ? "Rescheduled to " + label(booking.startTime) : "Cancelled " + original;
    await recordActionResult(state, action, result + " (id=" + updated.id + ")");
    return respond(result + ".");
  }
  const row = await prisma.appointment.findFirst({ where: {
    id: booking.id, businessId: state.businessId, customerId, startTime: new Date(booking.startTime),
    status: { in: ["CONFIRMED", "RESCHEDULED"] },
  } });
  if (!row || row.startTime <= new Date()) {
    state.change = null;
    return respond("That booking is no longer available for changes. Please contact the team.");
  }
  state.pendingSlot = state.pendingDate = state.lastAvailability = state.pendingServiceId = null;
  state.choosingService = false;
  const target = text.split(/\bto\b/i).at(-1) ?? text;
  const date = parseDateInText(target, new Date(), tz) ?? pending?.date ?? getLocalDateString(row.startTime, tz);
  const proposal = { id: row.id, updatedAt: row.updatedAt, date };
  if (cancel) {
    state.change = { ...proposal, slot: null };
    return respond("Cancel " + original + "? Please say yes or no.");
  }
  state.change = proposal;
  const available = await readAvailability(state, date, row.serviceId);
  const choice = matchSlotChoice(target, available);
  if (!choice) return respond("Choose a new date and time. " + buildSlotListReply(date, tz, available.slots));
  state.change.slot = choice.slot;
  return respond("Move " + original + " to " + label(choice.slot.startTime) + "? Please say yes or no.");
}

async function handleUserText(state: SessionState, text: string) {
  const content = text.trim();
  if (!content) return;
  send(state.ws, { type: "user_text", text: content });
  send(state.ws, { type: "status", status: "thinking" });
  try {
    await prisma.conversationMessage.create({ data: { callSessionId: state.callSessionId, role: "USER", content } });
    state.history.push({ role: "user", content });

    const offer = state.offeredSlot;
    state.offeredSlot = null;
    if (await handleChange(state, content)) return;
    if (/^(no|nope|no thanks|never mind)[.! ]*$/i.test(content)) {
      state.awaitingDate = state.choosingService = false;
      state.pendingSlot = state.pendingDate = state.pendingServiceId = state.lastAvailability = null;
      return await sendAssistantReply(state, "Okay. How else can I help?");
    }
    if (/^(yes|confirm|yes,? please|go ahead|book it)[.! ]*$/i.test(content) && !state.pendingSlot) {
      if (offer && state.pendingDate) return await handleDeterministicBooking(state, state.pendingDate, offer);
      return await sendAssistantReply(state, "There is no pending change to confirm.");
    }
    if (state.confirmedAppointments.length && /\b(is|was|did|have)\b.*\b(booked|confirmed|book|confirm)\b/i.test(content)) {
      return await sendAssistantReply(state, confirmedSummary(state));
    }
    const details = parseCallerDetails(content);

    const now = new Date();
    let date = parseDateInText(content, now, state.businessTimezone);
    const time = parseTimeInText(content);
    const another = wantsAnotherDay(content, !!state.pendingDate || state.awaitingDate);
    const followUp = isDateFollowUp(content);
    const askingAvailability = isAvailabilityRequest(content) || another ||
      (!!time && /\b(?:is there|do you have|can you check)\b/i.test(content)) ||
      (!!time && /\b(is|are)\b.*\b(free|open|possible)\b/i.test(content)) ||
      (followUp && !!time && !/\b(book|reserve|schedule)\b/i.test(content));
    const askingBooking = isBookingRequest(content);
    if (state.confirmedAppointments.length && !state.pendingDate && !state.awaitingDate &&
        !askingBooking && !askingAvailability && !date && !time && repeatsCallerDetails(state, details)) {
      return await sendAssistantReply(state, confirmedSummary(state));
    }
    state.callerName = details.name ?? state.callerName;
    state.callerPhone = details.phone ?? state.callerPhone;
    const followingDatePrompt = state.awaitingDate;
    state.awaitingDate = false;
    if (another && !date) {
      const today = getLocalDateString(now, state.businessTimezone);
      const earliest = /\b(?:first|next|earliest) available\b/i.test(content);
      date = state.pendingDate ? addDays(state.pendingDate, 1) : earliest ? today : addDays(today, 1);
    }

    const matches = serviceMatches(content, state.services);
    if (matches.length > 1 || (state.choosingService && !matches.length)) {
      state.choosingService = true;
      state.pendingDate = date ?? state.pendingDate;
      state.pendingSlot = state.lastAvailability = null;
      await sendAssistantReply(state, "Which service would you like? " + (matches.length ? matches : state.services).map(s => s.name).join(", "));
      return;
    }
    const selected = matches[0];
    if (selected) {
      date ??= state.pendingDate;
      state.choosingService = false;
      if (state.pendingServiceId !== selected.id) {
        state.pendingServiceId = selected.id;
        state.pendingSlot = state.lastAvailability = null;
      }
      if (date) return await handleDeterministicAvailability(state, date, time, !askingAvailability);
      if (askingBooking || askingAvailability || content.trim().toLowerCase() === selected.name.toLowerCase()) {
        state.awaitingDate = true;
        return await sendAssistantReply(state, "Which date would you like for " + selected.name + "?");
      }
    }

    // Resolve follow-ups before interpreting an hour as consent to book.
    const recheck = state.pendingDate && /\b(check again|double check|still free|still open|any luck|did you check|what about that day|any updates?|please check|check it|another time)\b/i.test(content);
    if (askingAvailability || recheck || (date && (followUp || state.pendingDate) && !askingBooking && !followingDatePrompt)) {
      const target = date ?? state.pendingDate;
      if (target) return await handleDeterministicAvailability(state, target, time);
      if (!/\b(hours|opening time|closing time|open|close)\b/i.test(content)) return await askForDate(state);
    }

    // Deterministic booking path: never rely on a small local model to format
    // ISO-8601 timestamps or to remember to emit a JSON action.
    const slotChoice = askingAvailability || date ? null : matchSlotChoice(content, state.lastAvailability);
    if (slotChoice && state.lastAvailability) {
      await handleDeterministicBooking(state, state.lastAvailability.date, slotChoice.slot);
      return;
    }

    if (state.pendingSlot && !date && !time && !askingAvailability) {
      if (details.name || details.phone) {
        const selectedDate = state.pendingDate ?? getLocalDateString(new Date(state.pendingSlot.startTime), state.businessTimezone);
        return await handleDeterministicBooking(state, selectedDate, state.pendingSlot);
      }
      if (/\b(?:already (?:said|gave|told)|my (?:name|phone|number))\b/i.test(content)) {
        const prompt = askForMissingDetails(state);
        if (prompt) return await sendAssistantReply(state, prompt);
      }
    }

    if (date && (askingBooking || followingDatePrompt || state.pendingServiceId)) {
      await handleDeterministicAvailability(state, date, time, true);
      return;
    }

    if (state.lastAvailability && time && !date) {
      return await handleDeterministicAvailability(state, state.lastAvailability.date, time);
    }
    if (!date && !state.pendingSlot && requestsAppointment(content)) {
      state.awaitingDate = true;
      return await sendAssistantReply(state, "What date would you like for your appointment?");
    }
    let parsed = await generateReceptionistReply(state);
    if (state.ended) return;

    // Execute actions and feed factual results back to the model so it can
    // confirm what actually happened (slots found, booking created, errors).
    for (let step = 0; step < 2 && parsed.action && parsed.action.type !== "none"; step += 1) {
      if (state.ended) return;
      if (parsed.action.type === "check_availability") break;
      const actionLabel = parsed.action.type;
      const actionResult = await executeAction(state, parsed).catch((e) => `Action failed: ${e instanceof Error ? e.message : String(e)}`);
      await recordActionResult(state, actionLabel, actionResult ?? "No action taken.");

      send(state.ws, { type: "status", status: "thinking" });
      parsed = await generateReceptionistReply(state);
    }

    // A lookup is terminal for this turn. Never ask the model to rewrite its
    // result or speak a progress message as the final answer.
    const lookup = parsed.action?.type === "check_availability" ? parsed.action : null;
    if (lookup || refersToAvailability(parsed.reply)) {
      const target = date ?? state.pendingDate ??
        (lookup && /^\d{4}-\d{2}-\d{2}$/.test(lookup.date) ? parseDateInText(lookup.date) : null);
      if (!target) return await askForDate(state);
      return await handleDeterministicAvailability(state, target, time);
    }
    const finalReply = guardConfirmationClaim(parsed.reply?.trim() || "Sorry, I couldn't respond just now.", state);
    await sendAssistantReply(state, finalReply);

    if (parsed.endCall && state.responding === state.generation) {
      await endCall(state, parsed.summary || finalReply, parsed.sentiment ?? "NEUTRAL");
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    send(state.ws, { type: "error", message: /ollama|fetch failed/i.test(message)
      ? "The assistant is offline. Check Ollama or ask for a specific appointment date."
      : "I could not process that request. Check the transcript before retrying." });
  }
}

async function sendAssistantReply(state: SessionState, text: string) {
  await prisma.conversationMessage.create({ data: { callSessionId: state.callSessionId, role: "ASSISTANT", content: text } });
  state.history.push({ role: "assistant", content: text });
  send(state.ws, { type: "assistant_text", text });
  timing(state, "replyText", state.receivedAt);
  if (state.responding === state.generation && !state.ended) void synthesizeAndSend(state, text);
}

function requestsAppointment(content: string) {
  const request = content.toLowerCase().replace(/[.!?,]/g, "").replace(/\s+/g, " ").trim()
    .replace(/^(?:please |(?:can|could) (?:i|you) |i (?:want|need|would like)(?: to)? |i'd like to )/, "");
  return /^(?:(?:book|schedule|make|seek|get|reserve) )?(?:an? )?appointment(?: please)?$/.test(request);
}

function confirmedSummary(state: SessionState) {
  const tz = state.businessTimezone;
  return "Confirmed in this call: " + state.confirmedAppointments.map(booking =>
    booking.title + " on " + formatFriendlyDate(getLocalDateString(new Date(booking.startTime), tz)) +
    " at " + formatLocalSlot(booking.startTime, tz)).join(", ") + ".";
}

function repeatsCallerDetails(state: SessionState, details: CallerDetails) {
  if (!details.phone || !details.name) return false;
  const digits = (phone: string) => phone.replace(/\D/g, "");
  const normalized = (name: string) => name.toLowerCase().replace(/\s/g, "");
  return digits(details.phone) === digits(state.callerPhone ?? "") &&
    normalized(details.name) === normalized(state.callerName ?? "");
}

function askForMissingDetails(state: SessionState) {
  if (!state.callerName && !state.callerPhone) return "May I have your name and phone number?";
  if (!state.callerName) return "I have your phone number. What name should I use for the booking?";
  if (!state.callerPhone) return "I have your name. May I have your phone number?";
  return "";
}

/** Blocks any claim that an appointment was booked when no booking exists in this call. */
function guardConfirmationClaim(reply: string, state: SessionState): string {
  if (/\b(cancelled|canceled|rescheduled|moved)\b/i.test(reply)) return "I cannot verify that change. Please ask a team member to check.";
  if (!claimsBookingConfirmation(reply)) return reply;
  if (state.confirmedAppointments.length > 0 && !state.pendingSlot) return confirmedSummary(state);
  if (state.pendingSlot && state.lastAvailability) {
    return `I haven't booked it yet. You chose ${formatLocalSlot(state.pendingSlot.startTime, state.businessTimezone)} on ${formatFriendlyDate(state.lastAvailability.date)}. ${askForMissingDetails(state)}`.trim();
  }
  if (state.lastAvailability && state.lastAvailability.slots.some((s) => s.available !== false)) {
    return `I haven't booked an appointment yet. Which time would you like on ${formatFriendlyDate(state.lastAvailability.date)}?`;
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

async function askForDate(state: SessionState) {
  state.awaitingDate = true;
  return sendAssistantReply(state, "Which date should I check? You can say tomorrow or a weekday.");
}

async function readAvailability(state: SessionState, date: string, serviceId = state.pendingServiceId): Promise<AvailabilityInfo> {
  if (state.ended) throw new Error("Call ended");
  send(state.ws, { type: "status", status: "checking_availability" });
  const start = performance.now();
  let day: AvailabilityInfo;
  try {
    day = await getAvailability(state.businessId, { date, serviceId: serviceId ?? undefined });
  } catch (error) {
    await recordActionResult(state, "check_availability", "Lookup failed for " + date);
    throw error;
  } finally {
    timing(state, "availability", start);
  }
  const result = day.closed ? "Closed on " + date + " (" + day.timezone + ")."
    : buildSlotListReply(date, day.timezone, day.slots);
  await recordActionResult(state, "check_availability", result);
  return day;
}

async function handleDeterministicAvailability(
  state: SessionState, date: string, time: ParsedTime | null = null, book = false,
): Promise<void> {
  const today = getLocalDateString(new Date(), state.businessTimezone);
  const latest = addDays(today, state.maxAdvanceDays);
  const rechecking = state.lastAvailability?.date === date;
  state.pendingSlot = state.lastAvailability = null;
  state.pendingDate = null;
  if (date < today || date > latest) {
    state.awaitingDate = true;
    return sendAssistantReply(state, "Please choose a date between today and " + formatFriendlyDate(latest) + ".");
  }

  state.pendingDate = date;
  let day: AvailabilityInfo;
  let prefix = "";
  try {
    day = await readAvailability(state, date);
    if (!day.slots.some(slot => slot.available)) {
      prefix = day.closed ? "We're closed on " + formatFriendlyDate(date) + ". "
        : "There are no openings on " + formatFriendlyDate(date) + ". ";
      // Search a week ahead without exceeding the business booking window.
      for (let offset = 1; offset <= 7; offset++) {
        const next = addDays(date, offset);
        if (next > latest || state.ended) break;
        day = await readAvailability(state, next);
        if (day.slots.some(slot => slot.available)) break;
      }
    }
  } catch {
    if (state.ended) return;
    return sendAssistantReply(state, prefix + "I couldn't verify availability. Please try again or ask for a team member.");
  }
  if (state.ended) return;
  if (!day.slots.some(slot => slot.available)) {
    state.awaitingDate = true;
    const through = day.date === date ? "" : "I found no openings through " + formatFriendlyDate(day.date) + ". ";
    return sendAssistantReply(state, prefix + through + "What other date would you like to try?");
  }

  // Only the date actually offered can be used for subsequent slot choices.
  state.lastAvailability = day;
  state.pendingDate = day.date;
  if (time && day.date === date) {
    const match = findSlotForTime(day, time);
    if (match && book) return handleDeterministicBooking(state, date, match.slot);
    if (match) {
      state.offeredSlot = match.slot;
      return sendAssistantReply(state, "Yes, " + formatLocalSlot(match.slot.startTime, day.timezone)
        + " is available on " + formatFriendlyDate(date) + ". Would you like to book that time?");
    }
    prefix = "That time isn't available. ";
  }
  if (rechecking && !prefix) {
    const slots = day.slots.filter(slot => slot.available);
    const first = slots.slice(0, 3).map(slot => formatLocalSlot(slot.startTime, day.timezone));
    return sendAssistantReply(state, `Yes, ${formatFriendlyDate(date)} has ${slots.length} opening${slots.length === 1 ? "" : "s"}. `
      + `The earliest ${first.length === 1 ? "is" : "are"} ${first.join(", ")}. Which time would you like?`);
  }
  return sendAssistantReply(state, prefix + buildSlotListReply(day.date, day.timezone, day.slots));
}

async function handleDeterministicBooking(state: SessionState, date: string, slot: Slot): Promise<void> {
  const tz = state.businessTimezone;
  const slotLabel = formatLocalSlot(slot.startTime, tz);
  const dateLabel = formatFriendlyDate(date);

  if (!state.callerName || !state.callerPhone) {
    state.pendingSlot = slot;
    state.pendingDate = date;
    await sendAssistantReply(state, `I can book ${slotLabel} on ${dateLabel}. ${askForMissingDetails(state)}`);
    return;
  }

  try {
    const current = await readAvailability(state, date);
    if (!current.slots.some(s => s.startTime === slot.startTime && s.endTime === slot.endTime && s.available)) {
      return await handleDeterministicAvailability(state, date);
    }
    if (state.ended) return;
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

    if (state.ended) return;
    const appt = await createAppointment(state.businessId, {
      customerId: state.customerId,
      serviceId: state.pendingServiceId,
      title: state.services.find(s => s.id === state.pendingServiceId)?.name ?? "Appointment",
      description: "Booked by AI receptionist",
      startTime: slot.startTime,
      endTime: slot.endTime,
      status: "CONFIRMED",
    });
    state.confirmedAppointments.push({ id: appt.id, startTime: appt.startTime.toISOString(), title: appt.title });
    state.pendingSlot = null;
    state.pendingDate = null;
    state.lastAvailability = null;
    state.pendingServiceId = null;
    await recordActionResult(state, "create_appointment", `Appointment confirmed: ${appt.title} at ${appt.startTime.toISOString()} (id=${appt.id}, status=${appt.status}).`);
    await sendAssistantReply(state, `Your ${appt.title.toLowerCase()} is confirmed for ${slotLabel} on ${dateLabel}${state.callerPhone ? `, under ${state.callerName}` : ""}. Thank you for calling!`);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await recordActionResult(state, "create_appointment", `Appointment not created: ${message}`);
    await sendAssistantReply(state, `Sorry, I couldn't book ${slotLabel} on ${dateLabel}. Please choose another time or date.`);
  }
}

async function generateReceptionistReply(state: SessionState): Promise<ReceptionistReply> {
  const trimmedHistory: ChatMessage[] = state.history[0]
    ? [state.history[0], ...state.history.slice(-20)]
    : state.history.slice(-20);
  const start = performance.now();
  const raw = await chatWithOllama(trimmedHistory).finally(() => timing(state, "ollama", start));
  return parseReceptionistReply(raw);
}

async function executeAction(state: SessionState, parsed: ReceptionistReply): Promise<string | null> {
  const action = parsed.action;
  if (!action || action.type === "none") return null;

  if (action.type === "create_customer") {
    if (state.customerId) return "Customer already linked to this call.";
    if (!state.callerName || !state.callerPhone) return "Ask the caller for their name and phone.";
    const customer = await createCustomer(state.businessId, { name: state.callerName, phone: state.callerPhone });
    state.customerId = customer.id;
    state.callerName = customer.name;
    state.callerPhone = customer.phone;
    await prisma.callSession.update({ where: { id: state.callSessionId }, data: { customerId: customer.id } }).catch(() => undefined);
    return `Customer created: ${customer.name} (${customer.phone ?? "no phone"}) id=${customer.id}.`;
  }

  if (action.type === "create_appointment") {
    // Only the verified slot path may write an appointment.
    return "No booking made. Ask for a specific local date and time from the caller.";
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
  const id = state.generation;
  const receivedAt = state.receivedAt;
  let first = true;
  const active = () => id === state.generation && !state.ended;
  try {
    send(state.ws, { type: "status", status: "preparing audio" });
    for (const part of segments(text)) {
      if (!active()) return;
      const start = performance.now();
      const { wavPath } = await synthesizeSpeech(part).finally(() => timing(state, "kokoro", start, id));
      const fs = await import("node:fs/promises");
      const buf = await fs.readFile(wavPath).finally(() => fs.rm(wavPath, { force: true }).catch(() => undefined));
      if (!active()) return;
      state.speech.sentAudio(part);
      send(state.ws, { type: "assistant_audio", audioBase64: buf.toString("base64"), mime: "audio/wav" });
      if (first) timing(state, "firstAudioSent", receivedAt, id);
      first = false;
    }
  } catch {
    if (active()) send(state.ws, { type: "status", status: "tts_unavailable" });
  } finally {
    if (active()) send(state.ws, { type: "status", status: "idle" });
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
