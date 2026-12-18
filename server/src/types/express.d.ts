import type { UserRole } from "../generated/prisma/client.js";

export interface AuthUser {
  id: string;
  businessId: string;
  role: UserRole;
  email: string;
  name: string;
}

/**
 * Extra properties attached to Express requests by our own middleware.
 * Declaring them here keeps controllers type-safe.
 */
declare global {
  namespace Express {
    interface Request {
      /**
       * Output of a Zod schema applied to `req.query`.
       * Express 5 makes `req.query` a read-only getter, so validated and
       * coerced query values are stored here instead of overwriting it.
       */
      validatedQuery?: unknown;

      /** Output of a Zod schema applied to `req.params`. */
      validatedParams?: unknown;

      /** Populated by requireAuth middleware. */
      auth?: AuthUser;
    }
  }
}

export {};
