import { Router } from "express";
import { requireAuth } from "../middleware/auth.js";
import { validate } from "../middleware/validate.js";
import { idParamSchema } from "../schemas/common.schemas.js";
import { createHandoffSchema, listHandoffsQuerySchema, updateHandoffSchema } from "../schemas/handoff.schemas.js";
import * as c from "../controllers/handoff.controller.js";

export const handoffRouter = Router();
handoffRouter.use(requireAuth);
handoffRouter.get("/", validate({ query: listHandoffsQuerySchema }), c.list);
handoffRouter.post("/", validate({ body: createHandoffSchema }), c.create);
handoffRouter.get("/:id", validate({ params: idParamSchema }), c.get);
handoffRouter.patch("/:id", validate({ params: idParamSchema, body: updateHandoffSchema }), c.update);
