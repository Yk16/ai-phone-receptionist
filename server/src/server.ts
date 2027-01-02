import type { Server } from "node:http";
import { createApp } from "./app.js";
import { connectDatabase, disconnectDatabase } from "./config/database.js";
import { env } from "./config/env.js";
import { logger } from "./utils/logger.js";
import { attachVoiceWebSocket } from "./voice/wsVoice.js";
import { expireLostCalls } from "./voice/callLifecycle.js";
import { stopSpeechWorkers } from "./voice/voiceRuntime.js";

/**
 * Server entrypoint.
 *
 * This file is intentionally thin: it wires the app to the network and owns
 * process lifecycle (startup and graceful shutdown). Keeping this separate
 * from `app.ts` also makes the app easy to test without opening a real port.
 */
const app = createApp();
let server: Server | undefined;
let voice: ReturnType<typeof attachVoiceWebSocket> | undefined;

async function start(): Promise<void> {
  await connectDatabase();
  const sweep = () => void expireLostCalls().catch(() => logger.warn("Could not check for lost voice calls"));
  sweep();
  setInterval(sweep, 30_000).unref();

  server = app.listen(env.port, env.host, () => {
    logger.info(
      {
        host: env.host,
        port: env.port,
        nodeEnv: env.nodeEnv,
        baseUrl: `http://${env.host === "0.0.0.0" ? "localhost" : env.host}:${env.port}`,
      },
      "API server listening",
    );
  });

  // Phase 5: browser voice WebSocket (auth via cookie/JWT).
  voice = attachVoiceWebSocket(server);
}

async function shutdown(signal: NodeJS.Signals): Promise<void> {
  logger.info({ signal }, "Shutdown signal received");

  // If the server never started, just exit cleanly.
  if (!server) {
    await disconnectDatabase().catch(() => undefined);
    process.exit(0);
  }

  // Stop accepting new connections, then wait for in-flight requests to finish.
  // forceExit is a safety net so a stuck connection cannot hang the process.
  const forceExit = setTimeout(() => {
    logger.error("Graceful shutdown timed out; forcing exit");
    process.exit(1);
  }, 10_000);
  forceExit.unref();

  const stopping = voice?.shutdown();
  server.close((error) => {
    void (async () => {
      if (error) {
        logger.error({ err: error }, "Error while closing HTTP server");
        process.exit(1);
      }

      try {
        await stopping;
        stopSpeechWorkers();
        await disconnectDatabase();
      } catch (dbError) {
        logger.error({ err: dbError }, "Error while disconnecting database");
        process.exit(1);
      }

      logger.info("HTTP server closed cleanly");
      process.exit(0);
    })();
  });
}

process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));

process.on("unhandledRejection", (reason) => {
  // A rejected promise that nobody awaited is a bug; log it loudly.
  logger.fatal({ err: reason }, "Unhandled promise rejection");
  process.exit(1);
});

process.on("uncaughtException", (error) => {
  // The process may be in an undefined state after this; safest is to exit.
  logger.fatal({ err: error }, "Uncaught exception");
  process.exit(1);
});

void start().catch((error) => {
  logger.fatal({ err: error }, "Failed to start server");
  process.exit(1);
});
