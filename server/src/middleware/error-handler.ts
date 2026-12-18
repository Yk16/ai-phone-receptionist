import type { ErrorRequestHandler } from "express";
import { env } from "../config/env.js";
import { logger } from "../utils/logger.js";
import { normalizeError } from "../utils/normalizeError.js";

/**
 * Express recognizes error middleware by its four parameters, so `next` must
 * stay in the signature even though it is not used.
 *
 * Keeping this as the single place that formats error responses means every
 * endpoint (including 404s, Zod failures and unexpected bugs) looks the same
 * to the frontend.
 */
export const errorHandler: ErrorRequestHandler = (error, req, res, next) => {
  void next;

  const normalized = normalizeError(
    error,
    typeof req.id === "string" ? req.id : undefined,
    env.isProduction,
  );

  if (normalized.unexpected !== undefined) {
    logger.error(
      { err: normalized.unexpected, requestId: req.id, url: req.originalUrl },
      "Unhandled error while processing request",
    );
  } else if (normalized.statusCode >= 500) {
    logger.error(
      { err: error, requestId: req.id, url: req.originalUrl },
      normalized.body.message,
    );
  } else {
    logger.warn(
      {
        requestId: req.id,
        url: req.originalUrl,
        statusCode: normalized.statusCode,
        code: normalized.body.error.code,
      },
      normalized.body.message,
    );
  }

  res.status(normalized.statusCode).json(normalized.body);
};
