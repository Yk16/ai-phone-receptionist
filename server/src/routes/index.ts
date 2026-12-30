import { Router } from "express";
import { healthRouter } from "./health.routes.js";
import { authRouter } from "./auth.routes.js";
import { businessRouter } from "./business.routes.js";
import { customerRouter } from "./customer.routes.js";
import { appointmentRouter } from "./appointment.routes.js";
import { callRouter } from "./call.routes.js";
import { handoffRouter } from "./handoff.routes.js";
import { dashboardRouter } from "./dashboard.routes.js";
import { voiceRouter } from "./voice.routes.js";

/**
 * Central API router.
 *
 * Every module gets its own router file and is mounted here.
 */
export const apiRouter = Router();

apiRouter.use("/health", healthRouter);
apiRouter.use("/auth", authRouter);
apiRouter.use("/business", businessRouter);
apiRouter.use("/customers", customerRouter);
apiRouter.use("/appointments", appointmentRouter);
apiRouter.use("/calls", callRouter);
apiRouter.use("/handoffs", handoffRouter);
apiRouter.use("/dashboard", dashboardRouter);
apiRouter.use("/voice", voiceRouter);
