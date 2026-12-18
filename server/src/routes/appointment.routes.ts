import { Router } from "express";
import { requireAuth } from "../middleware/auth.js";
import { validate } from "../middleware/validate.js";
import { idParamSchema } from "../schemas/common.schemas.js";
import { availabilityQuerySchema, createAppointmentSchema, listAppointmentsQuerySchema, updateAppointmentSchema } from "../schemas/appointment.schemas.js";
import * as c from "../controllers/appointment.controller.js";

export const appointmentRouter = Router();
appointmentRouter.use(requireAuth);
appointmentRouter.get("/", validate({ query: listAppointmentsQuerySchema }), c.list);
appointmentRouter.get("/availability", validate({ query: availabilityQuerySchema }), c.availability);
appointmentRouter.post("/", validate({ body: createAppointmentSchema }), c.create);
appointmentRouter.get("/:id", validate({ params: idParamSchema }), c.get);
appointmentRouter.patch("/:id", validate({ params: idParamSchema, body: updateAppointmentSchema }), c.update);
appointmentRouter.post("/:id/cancel", validate({ params: idParamSchema }), c.cancel);
