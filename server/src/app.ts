import cors, { type CorsOptions } from "cors";
import express, { type Express } from "express";
import { rateLimit } from "express-rate-limit";
import helmet from "helmet";
import cookieParser from "cookie-parser";
import { env } from "./config/env.js";
import { errorHandler } from "./middleware/error-handler.js";
import { notFoundHandler } from "./middleware/not-found.js";
import { requestLogger } from "./middleware/request-logger.js";
import { apiRouter } from "./routes/index.js";
import { ApiError } from "./utils/ApiError.js";

const corsOptions: CorsOptions = {
  origin(origin, callback) {
    // Requests without an Origin header (curl, server-to-server, same-origin)
    // are always allowed. Browsers always send Origin for cross-origin calls.
    if (!origin || env.corsOrigins.includes(origin)) {
      callback(null, true);
      return;
    }

    // Do not throw: rejecting the origin simply means no CORS headers are
    // returned, so the browser blocks the response. The error handler is for
    // application errors, not for CORS policy decisions.
    callback(null, false);
  },
  credentials: true,
  methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
  allowedHeaders: ["Content-Type", "Authorization", "X-Request-Id"],
  exposedHeaders: ["X-Request-Id"],
  maxAge: 86_400,
};

const globalRateLimiter = rateLimit({
  windowMs: env.rateLimitWindowMs,
  limit: env.rateLimitMax,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  // Tests must never be flaky because of shared in-memory counters.
  skip: () => env.isTest,
  handler: (_req, _res, next) => {
    next(ApiError.tooManyRequests());
  },
});

/**
 * Builds the Express application without starting a network listener.
 * Separating app creation from `listen()` is what allows supertest to exercise
 * the real middleware stack in tests without occupying a port.
 */
export function createApp(): Express {
  const app = express();

  // Do not advertise the framework in responses.
  app.disable("x-powered-by");

  // Only trust X-Forwarded-* headers when explicitly running behind a proxy.
  app.set("trust proxy", env.trustProxy);

  if (env.isDevelopment) {
    app.set("json spaces", 2);
  }

  // Security headers (CSP, HSTS, X-Content-Type-Options, ...).
  app.use(helmet());

  // CORS must run before routes so even error responses get CORS headers.
  app.use(cors(corsOptions));

  // Request logging + request id (before body parsing so failures are logged).
  app.use(requestLogger);

  // Body parsing with a hard size limit to avoid memory abuse.
  app.use(express.json({ limit: "1mb" }));
  app.use(express.urlencoded({ extended: true, limit: "1mb" }));
  app.use(cookieParser());

  // Global abuse protection. Route-specific limits can be added later
  // (e.g. a stricter limiter on /api/auth/login).
  app.use(globalRateLimiter);

  app.use("/api", apiRouter);

  // Order matters: 404 first, then the error formatter last.
  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}

export const app = createApp();
