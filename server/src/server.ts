import { createServer } from "node:http";
import { app } from "./app.js";
import { connectDatabase, disconnectDatabase } from "./config/database.js";
import { env } from "./config/env.js";
import { logger } from "./utils/logger.js";

const SHUTDOWN_TIMEOUT_MS = 10_000;

const server = createServer(app);

server.on("error", (error) => {
  logger.fatal({ err: error }, "Failed to start HTTP server");
  process.exit(1);
});

/**
 * Connect to the database before accepting traffic. Failing fast here is
 * deliberate: an API that answers requests while its database is unreachable
 * only produces confusing 500s.
 */
async function startServer(): Promise<void> {
  await connectDatabase();

  server.listen(env.port, env.host, () => {
    logger.info(
      {
        url: `http://localhost:${env.port}`,
        host: env.host,
        environment: env.nodeEnv,
        corsOrigins: env.corsOrigins,
      },
      "AI Receptionist API started",
    );
  });
}

void startServer().catch((error: unknown) => {
  logger.fatal({ err: error }, "Failed to start the application");
  process.exit(1);
});

/**
 * Graceful shutdown:
 * 1. Stop accepting new connections.
 * 2. Let in-flight requests finish (closeIdleConnections closes keep-alive
 *    sockets that are not handling a request).
 * 3. Close the database pool.
 * 4. Force-exit if something hangs for longer than SHUTDOWN_TIMEOUT_MS.
 */
let isShuttingDown = false;

function shutdown(signal: NodeJS.Signals | string, exitCode = 0): void {
  if (isShuttingDown) {
    return;
  }

  isShuttingDown = true;
  logger.info({ signal }, "Shutting down gracefully...");

  const forceExitTimer = setTimeout(() => {
    logger.error(
      { timeoutMs: SHUTDOWN_TIMEOUT_MS },
      "Graceful shutdown timed out; forcing exit",
    );
    server.closeAllConnections();
    process.exit(1);
  }, SHUTDOWN_TIMEOUT_MS);

  // The timer must not keep the process alive on its own.
  forceExitTimer.unref();

  server.closeIdleConnections();

  server.close((error) => {
    if (error) {
      clearTimeout(forceExitTimer);
      logger.error({ err: error }, "Error while closing the HTTP server");
      process.exit(1);
    }

    logger.info("HTTP server closed");

    void disconnectDatabase()
      .catch((disconnectError: unknown) => {
        logger.error(
          { err: disconnectError },
          "Error while disconnecting the database",
        );
      })
      .finally(() => {
        clearTimeout(forceExitTimer);
        logger.info("Shutdown complete. Goodbye.");
        process.exit(exitCode);
      });
  });
}

process.on("SIGINT", () => {
  shutdown("SIGINT");
});

process.on("SIGTERM", () => {
  shutdown("SIGTERM");
});

process.on("unhandledRejection", (reason) => {
  logger.error({ err: reason }, "Unhandled promise rejection");
  shutdown("unhandledRejection", 1);
});

process.on("uncaughtException", (error) => {
  logger.fatal({ err: error }, "Uncaught exception; shutting down");
  shutdown("uncaughtException", 1);
});
