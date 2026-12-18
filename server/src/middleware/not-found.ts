import type { RequestHandler } from "express";
import { ApiError } from "../utils/ApiError.js";

/**
 * Runs after every route. If no route matched the request, we produce a
 * structured 404 through the same error pipeline as everything else.
 */
export const notFoundHandler: RequestHandler = (req, _res, next) => {
  next(ApiError.notFound(`Route ${req.method} ${req.originalUrl} not found`));
};
