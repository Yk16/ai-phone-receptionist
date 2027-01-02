import { Router } from "express";
import { requireAuth } from "../middleware/auth.js";
import { z } from "zod";
import { validate } from "../middleware/validate.js";
import * as c from "../controllers/voice.controller.js";

export const voiceRouter = Router();
voiceRouter.use(requireAuth);
voiceRouter.get("/status", c.status);
voiceRouter.get("/livekit/health", c.livekitHealth);
const empty = z.strictObject({});
voiceRouter.post("/livekit/token", validate({ body: empty.optional(), query: empty }), c.livekitToken);
