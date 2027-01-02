import { Router } from "express";
import { requireAuth } from "../middleware/auth.js";
import { validate } from "../middleware/validate.js";
import { idParamSchema } from "../schemas/common.schemas.js";
import { appendMessageSchema, createCallSessionSchema, listCallsQuerySchema, updateCallSessionSchema } from "../schemas/call.schemas.js";
import * as c from "../controllers/call.controller.js";

export const callRouter = Router();
callRouter.use(requireAuth);
callRouter.get("/", validate({ query: listCallsQuerySchema }), c.list);
callRouter.post("/", validate({ body: createCallSessionSchema }), c.create);
callRouter.get("/:id", validate({ params: idParamSchema }), c.get);
callRouter.post("/:id/end", validate({ params: idParamSchema }), c.end);
callRouter.patch("/:id", validate({ params: idParamSchema, body: updateCallSessionSchema }), c.update);
callRouter.post("/:id/messages", validate({ params: idParamSchema, body: appendMessageSchema }), c.appendMessage);
callRouter.get("/:id/transcript", validate({ params: idParamSchema }), c.transcript);
