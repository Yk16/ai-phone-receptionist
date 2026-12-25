import type { PrismaClient } from "../generated/prisma/client.js";

export type ReceptionistAction =
  | { type: "none" }
  | { type: "create_customer"; name: string; phone?: string | null; email?: string | null; notes?: string | null }
  | { type: "check_availability"; date: string; serviceId?: string | null }
  | { type: "create_appointment"; customerId?: string | null; customerName?: string | null; customerPhone?: string | null; serviceId?: string | null; title: string; startTime: string; endTime: string; description?: string | null }
  | { type: "create_handoff"; reason: string; notes?: string | null; priority?: "LOW" | "NORMAL" | "HIGH" | "URGENT" };

export interface ReceptionistReply {
  reply: string;
  action?: ReceptionistAction;
  endCall?: boolean;
  sentiment?: "POSITIVE" | "NEUTRAL" | "NEGATIVE" | null;
  summary?: string | null;
}

export interface VoiceContext {
  businessName: string;
  timezone: string;
  greetingMessage: string | null;
  afterHoursMessage: string | null;
  appointmentDuration: number;
  bufferMinutes: number;
  maxAdvanceDays: number;
  services: Array<{ id: string; name: string; durationMinutes: number; priceInPaise: number | null; description: string | null }>;
  faqs: Array<{ question: string; answer: string }>;
  hours: Array<{ dayOfWeek: number; openTime: string; closeTime: string; isClosed: boolean }>;
}

const DAY_NAMES = ["Sunday","Monday","Tuesday","Wednesday","Thursday","Friday","Saturday"];

function localDateTimeString(date: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "00";
  return `${get("year")}-${get("month")}-${get("day")} ${get("hour")}:${get("minute")}`;
}

export function buildSystemPrompt(ctx: VoiceContext, extra?: string, now = new Date()): string {
  const hours = ctx.hours
    .slice()
    .sort((a,b)=>a.dayOfWeek-b.dayOfWeek)
    .map((h) => `${DAY_NAMES[h.dayOfWeek]}: ${h.isClosed ? "Closed" : `${h.openTime}-${h.closeTime}`}`)
    .join("; ");
  const services = ctx.services.length
    ? ctx.services.map((s) => `- ${s.name} (id=${s.id}, ${s.durationMinutes} min${s.priceInPaise != null ? `, INR ${(s.priceInPaise/100).toFixed(0)}` : ""})${s.description ? `: ${s.description}` : ""}`).join("\n")
    : "- No services configured";
  const faqs = ctx.faqs.length
    ? ctx.faqs.map((f) => `Q: ${f.question}\nA: ${f.answer}`).join("\n")
    : "No FAQs configured.";
  const localNow = localDateTimeString(now, ctx.timezone);

  return `You are an AI phone receptionist for ${ctx.businessName} (timezone ${ctx.timezone}).
Current local date/time: ${localNow} (${ctx.timezone}). Use this to resolve relative dates like today/tomorrow.
Your job: greet callers warmly, answer questions using business info, help book/check appointments, capture caller name/phone when needed, and escalate to a human when appropriate.
Be concise, natural, and professional. Speak in short sentences suitable for voice. Never invent facts outside the business info.
If the caller asks for something you cannot do, offer to take a message / create a handoff.

Business hours: ${hours}
Default appointment duration: ${ctx.appointmentDuration} minutes. Buffer: ${ctx.bufferMinutes} minutes. Max advance booking: ${ctx.maxAdvanceDays} days.
Greeting: ${ctx.greetingMessage ?? "(none)"}
After-hours message: ${ctx.afterHoursMessage ?? "(none)"}

Services:
${services}

FAQs:
${faqs}

IMPORTANT RESPONSE FORMAT:
Always respond with a single JSON object and nothing else (no markdown fences). Shape:
{"reply":"what to say to the caller","action":{"type":"none"},"endCall":false,"sentiment":"NEUTRAL","summary":null}

Available actions:
- {"type":"none"}
- {"type":"create_customer","name":"...","phone":"...","email":null,"notes":null}
- {"type":"check_availability","date":"YYYY-MM-DD","serviceId":"service id or null"}
- {"type":"create_appointment","customerName":"...","customerPhone":"...","serviceId":"id or null","title":"...","startTime":"ISO-8601","endTime":"ISO-8601","description":null}
- {"type":"create_handoff","reason":"...","notes":"...","priority":"NORMAL"}

Rules for actions:
- To book: first ask for caller name and phone if missing. Then use check_availability for the requested date/service.
- After check_availability, offer concrete available slots from the action result and ask the caller to choose one.
- Before create_appointment, ensure you have caller name, phone, chosen slot, and an ISO-8601 startTime/endTime.
- CRITICAL: Never say an appointment is confirmed or booked unless you actually returned a create_appointment action AND the SYSTEM ACTION RESULT confirms it. If you do not have an exact available ISO-8601 slot, ask the caller for the date/time instead of claiming success.
- If the caller says "book 11 AM on 20th December", convert it to an explicit local date in ${ctx.timezone} and use ISO-8601 timestamps.
- Use create_handoff when caller asks for a human, is upset, or request is outside scope.
- Set endCall=true only when the caller is clearly finished.
- summary should be a short sentence when endCall=true, else null.
- sentiment should be POSITIVE, NEUTRAL, or NEGATIVE.
${extra ? `\nExtra context:\n${extra}` : ""}`;
}

export function parseReceptionistReply(text: string): ReceptionistReply {
  const trimmed = text.trim();
  const jsonCandidate = extractJsonObject(trimmed) ?? trimmed;
  try {
    const obj = JSON.parse(jsonCandidate) as Record<string, unknown>;
    const reply = typeof obj.reply === "string" && obj.reply.trim() ? obj.reply.trim() : trimmed.slice(0, 500);
    const action = normalizeAction(obj.action);
    const endCall = obj.endCall === true;
    const sentiment = obj.sentiment === "POSITIVE" || obj.sentiment === "NEGATIVE" || obj.sentiment === "NEUTRAL" ? obj.sentiment : "NEUTRAL";
    const summary = typeof obj.summary === "string" && obj.summary.trim() ? obj.summary.trim() : null;
    return { reply, action, endCall, sentiment, summary };
  } catch {
    const plain = trimmed.replace(/^```(?:json)?/i, "").replace(/```$/, "").trim();
    return { reply: plain || "Sorry, I had trouble responding. Could you please repeat that?", action: { type: "none" }, endCall: false, sentiment: "NEUTRAL", summary: null };
  }
}

function extractJsonObject(text: string): string | null {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start === -1 || end === -1 || end <= start) return null;
  return text.slice(start, end + 1);
}

function normalizeAction(value: unknown): ReceptionistAction {
  if (!value || typeof value !== "object") return { type: "none" };
  const v = value as Record<string, unknown>;
  const type = v.type;
  if (type === "create_customer" && typeof v.name === "string") {
    return { type, name: v.name, phone: strOrNull(v.phone), email: strOrNull(v.email), notes: strOrNull(v.notes) };
  }
  if (type === "check_availability" && typeof v.date === "string") {
    return { type, date: v.date, serviceId: strOrNull(v.serviceId) };
  }
  if (type === "create_appointment" && typeof v.title === "string" && typeof v.startTime === "string" && typeof v.endTime === "string") {
    return { type, title: v.title, startTime: v.startTime, endTime: v.endTime, customerId: strOrNull(v.customerId), customerName: strOrNull(v.customerName), customerPhone: strOrNull(v.customerPhone), serviceId: strOrNull(v.serviceId), description: strOrNull(v.description) };
  }
  if (type === "create_handoff" && typeof v.reason === "string") {
    const priority = v.priority === "LOW" || v.priority === "HIGH" || v.priority === "URGENT" ? v.priority : "NORMAL";
    return { type, reason: v.reason, notes: strOrNull(v.notes), priority };
  }
  return { type: "none" };
}

function strOrNull(v: unknown): string | null {
  return typeof v === "string" && v.trim() ? v.trim() : null;
}

export async function loadVoiceContext(prisma: PrismaClient, businessId: string): Promise<VoiceContext | null> {
  const business = await prisma.business.findUnique({
    where: { id: businessId },
    include: { settings: true, businessHours: true, services: { where: { isActive: true }, orderBy: { name: "asc" } }, faqs: { where: { isActive: true }, orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }] } },
  });
  if (!business) return null;
  return {
    businessName: business.name,
    timezone: business.timezone,
    greetingMessage: business.settings?.greetingMessage ?? null,
    afterHoursMessage: business.settings?.afterHoursMessage ?? null,
    appointmentDuration: business.settings?.appointmentDuration ?? 30,
    bufferMinutes: business.settings?.bufferMinutes ?? 0,
    maxAdvanceDays: business.settings?.maxAdvanceDays ?? 30,
    services: business.services.map((s: any) => ({ id: s.id, name: s.name, durationMinutes: s.durationMinutes, priceInPaise: s.priceInPaise, description: s.description })),
    faqs: business.faqs.map((f: any) => ({ question: f.question, answer: f.answer })),
    hours: business.businessHours.map((h: any) => ({ dayOfWeek: h.dayOfWeek, openTime: h.openTime, closeTime: h.closeTime, isClosed: h.isClosed })),
  };
}
