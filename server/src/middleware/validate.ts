import type { RequestHandler } from "express";
import type { ZodType } from "zod";

export interface ValidationSchemas {
  body?: ZodType;
  query?: ZodType;
  params?: ZodType;
}

/**
 * Reusable Zod validation middleware.
 *
 * Usage (Phase 3):
 *   router.post(
 *     "/customers",
 *     validate({ body: createCustomerSchema }),
 *     createCustomer,
 *   );
 *
 * Parsed output replaces `req.body` (safe in Express 5) and is exposed as
 * `req.validatedQuery` / `req.validatedParams`, because Express 5's `req.query`
 * is a read-only getter. ZodError is forwarded to the global error handler,
 * which turns it into a 422 response with per-field details.
 */
export function validate(schemas: ValidationSchemas): RequestHandler {
  return (req, _res, next) => {
    try {
      if (schemas.params) {
        req.validatedParams = schemas.params.parse(req.params);
      }

      if (schemas.query) {
        req.validatedQuery = schemas.query.parse(req.query);
      }

      if (schemas.body) {
        // `parse` both validates and coerces, so downstream code receives the
        // correctly typed value (numbers, dates, trimmed strings...).
        req.body = schemas.body.parse(req.body);
      }

      next();
    } catch (error) {
      next(error);
    }
  };
}
