import { Router } from "express";
import { requireAuth, requireRole } from "../middleware/auth.js";
import { validate } from "../middleware/validate.js";
import { idParamSchema } from "../schemas/common.schemas.js";
import { businessHoursSchema, faqSchema, serviceSchema, updateBusinessSchema, updateBusinessSettingsSchema } from "../schemas/business.schemas.js";
import * as c from "../controllers/business.controller.js";

export const businessRouter = Router();
businessRouter.use(requireAuth);

businessRouter.get("/me", c.getMeBusiness);
businessRouter.patch("/me", requireRole("ADMIN"), validate({ body: updateBusinessSchema }), c.patchMeBusiness);
businessRouter.patch("/me/settings", requireRole("ADMIN"), validate({ body: updateBusinessSettingsSchema }), c.patchSettings);
businessRouter.put("/me/hours", requireRole("ADMIN"), validate({ body: businessHoursSchema }), c.putHours);

businessRouter.get("/me/services", c.listServices);
businessRouter.post("/me/services", requireRole("ADMIN"), validate({ body: serviceSchema }), c.createService);
businessRouter.patch("/me/services/:id", requireRole("ADMIN"), validate({ params: idParamSchema, body: serviceSchema.partial() }), c.updateService);
businessRouter.delete("/me/services/:id", requireRole("ADMIN"), validate({ params: idParamSchema }), c.deleteService);

businessRouter.get("/me/faqs", c.listFaqs);
businessRouter.post("/me/faqs", requireRole("ADMIN"), validate({ body: faqSchema }), c.createFaq);
businessRouter.patch("/me/faqs/:id", requireRole("ADMIN"), validate({ params: idParamSchema, body: faqSchema.partial() }), c.updateFaq);
businessRouter.delete("/me/faqs/:id", requireRole("ADMIN"), validate({ params: idParamSchema }), c.deleteFaq);
