import { AudioTurns, type StreamEvent } from "./turns.js";
import { openVoiceSession, type VoiceSession, type VoiceEvent } from "./voiceSession.js";
import { WebSocketServer, WebSocket } from "ws";
import type { IncomingMessage } from "node:http";
import type { Server } from "node:http";
import { verifyAccessToken, cookieNames } from "../utils/auth.js";

type ClientEvent =
  | StreamEvent
  | { type: "interrupt" }
  | { type: "start"; customerName?: string; customerPhone?: string }
  | { type: "user_text"; text: string }
  | { type: "audio"; data: string; mime?: string } // base64 wav/pcm16
  | { type: "end" }
  | { type: "ping" };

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

function send(ws: WebSocket, event: VoiceEvent | { type: "assistant_audio"; audioBase64: string; mime: string }) {
  if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(event));
}

export function attachVoiceWebSocket(server: Server, heartbeatMs = 20_000) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 3_000_000 });
  const sessions = new Map<WebSocket, VoiceSession>();
  let draining = false;

  server.on("upgrade", (req, socket, head) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    if (url.pathname !== "/ws/voice") return;
    if (draining) { socket.destroy(); return; }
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
    let session: VoiceSession | undefined;
    const audio = new AudioTurns();
    let starting = false;
    // Browsers acknowledge protocol pings even when a caller is silent.
    // A half-open socket must not keep renewing a call in PostgreSQL forever.
    let missed = 0;
    const heartbeat = setInterval(() => {
      if (ws.readyState !== WebSocket.OPEN) return;
      if (missed >= 2) {
        void session?.end("Connection lost");
        ws.terminate();
        return;
      }
      missed++;
      ws.ping();
    }, heartbeatMs);
    heartbeat.unref();
    ws.on("pong", () => { missed = 0; });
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
        if (session || starting) return;
        starting = true;
        try {
          session = await openVoiceSession({
            userId: payload.sub, businessId: payload.businessId,
            customerName: msg.customerName, customerPhone: msg.customerPhone,
          }, {
            send: event => send(ws, event),
            play: wav => send(ws, { type: "assistant_audio", audioBase64: wav.toString("base64"), mime: "audio/wav" }),
            close: () => ws.close(),
          });
          if (ws.readyState !== WebSocket.OPEN || draining) await session.end("Disconnected");
          else sessions.set(ws, session);
        } catch {
          send(ws, { type: "error", message: "Failed to start call. Check the API and try again." });
          ws.close();
        }
        return;
      }

      if (!session) { send(ws, { type: "error", message: "Call not started" }); return; }
      if (msg.type === "end") return session.end("Call ended by user");
      if (msg.type === "interrupt") return session.interrupt();
      try {
        if (msg.type === "user_text" && typeof msg.text === "string" && msg.text.length <= 4000) {
          session.text(msg.text);
        } else if (msg.type === "audio" && typeof msg.data === "string") {
          session.audio(Buffer.from(msg.data, "base64"), msg.mime);
        } else if ("turn" in msg) {
          const pcm = audio.accept(msg);
          if (pcm) session.audio(pcm);
        } else throw new Error("Unsupported voice message.");
      } catch (error) {
        send(ws, { type: "error", message: (error as Error).message });
      }
    });
    ws.on("close", () => {
      clearInterval(heartbeat);
      sessions.delete(ws);
      void session?.end("Disconnected");
    });
  });

  return Object.assign(wss, {
    async shutdown() {
      draining = true;
      await Promise.allSettled(Array.from(sessions.values(), session => session.end("Server shutdown")));
      for (const client of wss.clients) client.close(1001, "Server shutdown");
      wss.close();
    },
  });
}
