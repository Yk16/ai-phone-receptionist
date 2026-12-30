import type { Request, Response } from "express";
import { asyncHandler } from "../utils/asyncHandler.js";
import { sendSuccess } from "../utils/ApiResponse.js";
import { ApiError } from "../utils/ApiError.js";
import { env } from "../config/env.js";
import { checkOllama } from "../voice/ollama.js";

const bid = (req: Request) => { if (!req.auth) throw ApiError.unauthorized(); return req.auth.businessId; };

export const status = asyncHandler(async (req: Request, res: Response) => {
  bid(req);
  const ollama = await checkOllama();
  sendSuccess(res, {
    message: "Voice status",
    data: {
      mode: "browser-websocket",
      websocketPath: "/ws/voice",
      ollama,
      livekitConfigured: Boolean(env.livekitUrl && env.livekitApiKey && env.livekitApiSecret),
      tts: { provider: "kokoro-local", note: "Requires Python deps: kokoro, soundfile" },
      stt: { provider: "faster-whisper-local", note: "Requires Python dep: faster-whisper" },
    },
  });
});
