import { z } from "zod";

// Empty settings leave the existing browser WebSocket mode independent.
export const livekitSettings = z.object({
  LIVEKIT_URL: z.string().trim().default(""),
  LIVEKIT_API_KEY: z.string().trim().default(""),
  LIVEKIT_API_SECRET: z.string().trim().default(""),
}).superRefine(({ LIVEKIT_URL: url, LIVEKIT_API_KEY: key, LIVEKIT_API_SECRET: secret }, ctx) => {
  if (!url && !key && !secret) return;
  const endpoint = URL.canParse(url) ? new URL(url) : null;
  if (!endpoint || !["ws:", "wss:"].includes(endpoint.protocol) ||
      endpoint.username || endpoint.password || endpoint.search || endpoint.hash || endpoint.pathname !== "/") {
    ctx.addIssue({ code: "custom", path: ["LIVEKIT_URL"], message: "Expected a ws:// or wss:// server origin" });
  }
  if (!key) ctx.addIssue({ code: "custom", path: ["LIVEKIT_API_KEY"], message: "Required when LiveKit is enabled" });
  if (secret.length < 32) {
    ctx.addIssue({ code: "custom", path: ["LIVEKIT_API_SECRET"], message: "Use at least 32 characters" });
  }
});
