import { randomUUID } from "node:crypto";
import type { RequestHandler } from "express";
import { pinoHttp } from "pino-http";
import { env } from "../config/env.js";
import { logger } from "../utils/logger.js";

/**
 * Attaches a logger to every request and logs a single line when the response
 * finishes (method, url, status, duration).
 *
 * - `genReqId` gives every request an id that is echoed in the `x-request-id`
 *   response header, so a user-visible error can be traced back to its logs.
 * - A client-provided `x-request-id` is reused (useful for distributed tracing).
 * - Errors are logged at `error`, server errors at `warn`, 4xx at `info`.
 */
export const requestLogger: RequestHandler = pinoHttp({
  logger,
  genReqId: (req, res) => {
    const incomingId = req.headers["x-request-id"];

    const id =
      typeof incomingId === "string" && incomingId.length > 0
        ? incomingId
        : randomUUID();

    res.setHeader("x-request-id", id);
    return id;
  },
  customLogLevel: (_req, res, err) => {
    if (err) return "error";
    if (res.statusCode >= 500) return "error";
    if (res.statusCode >= 400) return "warn";
    return "info";
  },
  customSuccessMessage: (req, res) =>
    `${req.method} ${req.url} completed with ${res.statusCode}`,
  customErrorMessage: (req, res, err) =>
    `${req.method} ${req.url} failed with ${res.statusCode}: ${err.message}`,
  serializers: {
    req(req) {
      return {
        id: req.id,
        method: req.method,
        url: req.url,
        remoteAddress: req.remoteAddress,
      };
    },
    res(res) {
      return {
        statusCode: res.statusCode,
      };
    },
  },
  autoLogging: {
    // Keep production logs focused; health checks are high-volume noise.
    ignore: (req) => env.isProduction && req.url === "/api/health",
  },
});
