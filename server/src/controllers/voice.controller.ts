import type { Request, Response } from "express";
import { asyncHandler } from "../utils/asyncHandler.js";
import { sendSuccess } from "../utils/ApiResponse.js";
import { ApiError } from "../utils/ApiError.js";
import { checkLiveKit, checkLiveKitAgent, createLiveKitSession } from "../services/livekit.service.js";
import { checkOllama } from "../voice/ollama.js";

export const status = asyncHandler(async (_req: Request, res: Response) => {
  const [ollama, livekit, livekitAgent, sipAgent] = await Promise.all([
    checkOllama(), checkLiveKit(), checkLiveKitAgent(), checkLiveKitAgent("phone"),
  ]);
  sendSuccess(res, {
    message: "Voice status",
    data: {
      mode: "browser-websocket",
      websocketPath: "/ws/voice",
      ollama,
      livekitConfigured: livekit !== "disabled",
      livekit,
      livekitAgent,
      sipAgent,
      tts: { provider: "kokoro-local", note: "Requires Python deps: kokoro, soundfile" },
      stt: { provider: "faster-whisper-local", note: "Requires Python dep: faster-whisper" },
    },
  });
});

export const livekitHealth = asyncHandler(async (_req: Request, res: Response) => {
  res.set("Cache-Control", "no-store");
  const state = await checkLiveKit();
  if (state !== "ready") {
    throw new ApiError(503, `LiveKit is ${state}.`, { code: `LIVEKIT_${state.toUpperCase()}` });
  }
  sendSuccess(res, { message: "LiveKit is ready", data: { status: state } });
});

export const livekitToken = asyncHandler(async (req: Request, res: Response) => {
  if (!req.auth) throw ApiError.unauthorized();
  res.set("Cache-Control", "no-store");
  const data = await createLiveKitSession(req.auth);
  sendSuccess(res, { statusCode: 201, message: "LiveKit room created", data });
});
