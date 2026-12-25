import { Router } from "express";
import { requireAuth } from "../middleware/auth.js";
import * as c from "../controllers/voice.controller.js";

export const voiceRouter = Router();
voiceRouter.use(requireAuth);
voiceRouter.get("/status", c.status);
