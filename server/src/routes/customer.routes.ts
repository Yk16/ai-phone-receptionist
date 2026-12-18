import { Router } from "express";
import { requireAuth } from "../middleware/auth.js";
import { validate } from "../middleware/validate.js";
import { idParamSchema } from "../schemas/common.schemas.js";
import { createCustomerSchema, listCustomersQuerySchema, updateCustomerSchema } from "../schemas/customer.schemas.js";
import * as c from "../controllers/customer.controller.js";

export const customerRouter = Router();
customerRouter.use(requireAuth);
customerRouter.get("/", validate({ query: listCustomersQuerySchema }), c.list);
customerRouter.post("/", validate({ body: createCustomerSchema }), c.create);
customerRouter.get("/:id", validate({ params: idParamSchema }), c.get);
customerRouter.patch("/:id", validate({ params: idParamSchema, body: updateCustomerSchema }), c.update);
customerRouter.delete("/:id", validate({ params: idParamSchema }), c.remove);
