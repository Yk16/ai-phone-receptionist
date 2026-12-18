import { ZodError } from "zod";
import type { ApiErrorBody } from "../utils/ApiResponse.js";
import { ApiError } from "./ApiError.js";
import { mapPrismaError } from "./prismaErrors.js";

/**
 * Converts any thrown value into a safe HTTP response.
 *
 * Response contract:
 * {
 *   "success": false,
 *   "message": "Human readable message",
 *   "error": { "code": "MACHINE_READABLE_CODE", "details": ... },
 *   "requestId": "..."
 * }
 */
export interface NormalizedError {
  statusCode: number;
  body: ApiErrorBody;
  /** Set when this is an unexpected error and must be logged with a stack. */
  unexpected?: unknown;
}

export function normalizeError(
  error: unknown,
  requestId: string | undefined,
  isProduction: boolean,
): NormalizedError {
  const mapped = mapPrismaError(error);
  if (mapped instanceof ApiError) {
    error = mapped;
  }

  if (error instanceof ApiError) {
    return {
      statusCode: error.statusCode,
      body: {
        success: false,
        message: error.message,
        error: {
          code: error.code,
          ...(error.details === undefined ? {} : { details: error.details }),
        },
        ...(requestId ? { requestId } : {}),
      },
    };
  }

  if (error instanceof ZodError) {
    return {
      statusCode: 422,
      body: {
        success: false,
        message: "Validation failed",
        error: {
          code: "VALIDATION_ERROR",
          details: error.issues.map((issue) => ({
            path: issue.path.join("."),
            message: issue.message,
            code: issue.code,
          })),
        },
        ...(requestId ? { requestId } : {}),
      },
    };
  }

  // body-parser throws a SyntaxError when the JSON body is malformed.
  if (error instanceof SyntaxError && "body" in error) {
    return {
      statusCode: 400,
      body: {
        success: false,
        message: "Malformed JSON in request body",
        error: { code: "INVALID_JSON" },
        ...(requestId ? { requestId } : {}),
      },
    };
  }

  if (error && typeof error === "object" && "name" in error) {
    const name = (error as { name?: string }).name;
    if (name === "JsonWebTokenError" || name === "TokenExpiredError" || name === "NotBeforeError") {
      return {
        statusCode: 401,
        body: {
          success: false,
          message: name === "TokenExpiredError" ? "Session expired" : "Invalid authentication token",
          error: { code: "UNAUTHORIZED" },
          ...(requestId ? { requestId } : {}),
        },
      };
    }
  }

  return {
    statusCode: 500,
    body: {
      success: false,
      message: isProduction ? "Internal server error" : errorMessage(error),
      error: {
        code: "INTERNAL_SERVER_ERROR",
        ...(isProduction ? {} : { details: errorMessage(error) }),
      },
      ...(requestId ? { requestId } : {}),
    },
    unexpected: error,
  };
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
