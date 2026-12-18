import { Router } from "express";
import { requireAuth } from "../middleware/auth.js";
import * as c from "../controllers/dashboard.controller.js";

export const dashboardRouter = Router();
dashboardRouter.use(requireAuth);
dashboardRouter.get("/summary", c.summary);
