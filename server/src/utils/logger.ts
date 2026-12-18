import pino from "pino";
import { env } from "../config/env.js";

/**
 * One shared logger for the whole process. Pino writes structured JSON logs
 * (fast, machine-readable) and pino-pretty makes them readable in development.
 *
 * Logs must never contain secrets: `redact` removes auth headers/cookies, and
 * passwords or tokens must never be passed into log fields by application code.
 */
const isPrettyDevelopmentLogging = env.isDevelopment;

export const logger = pino({
  level: env.isTest ? "silent" : env.logLevel,
  base: {
    service: "ai-receptionist-api",
    env: env.nodeEnv,
  },
  redact: {
    paths: [
      "req.headers.authorization",
      "req.headers.cookie",
      'res.headers["set-cookie"]',
    ],
    censor: "[REDACTED]",
  },
  ...(isPrettyDevelopmentLogging
    ? {
        transport: {
          target: "pino-pretty",
          options: {
            colorize: true,
            translateTime: "SYS:HH:MM:ss.l",
            ignore: "pid,hostname,service,env",
            singleLine: false,
          },
        },
      }
    : {}),
});
