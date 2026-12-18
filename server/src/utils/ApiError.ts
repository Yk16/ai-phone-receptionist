/**
 * Application error used for every *expected* failure (validation, missing
 * records, conflicts, auth failures...).
 *
 * The global error handler treats these as "operational" errors: they carry a
 * safe message and HTTP status that can be shown to the client. Anything that
 * is not an ApiError is treated as an unexpected bug and its details are
 * hidden from clients in production.
 */
export interface ApiErrorOptions {
  code?: string;
  details?: unknown;
  cause?: unknown;
  isOperational?: boolean;
}

export class ApiError extends Error {
  readonly statusCode: number;
  readonly code: string;
  readonly details?: unknown;
  readonly isOperational: boolean;

  constructor(
    statusCode: number,
    message: string,
    options: ApiErrorOptions = {},
  ) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause });

    this.name = "ApiError";
    this.statusCode = statusCode;
    this.code = options.code ?? defaultCodeForStatus(statusCode);
    this.details = options.details;
    this.isOperational = options.isOperational ?? true;

    Error.captureStackTrace?.(this, ApiError);
  }

  static badRequest(message = "Bad request", details?: unknown): ApiError {
    return new ApiError(400, message, { code: "BAD_REQUEST", details });
  }

  static unauthorized(message = "Authentication required"): ApiError {
    return new ApiError(401, message, { code: "UNAUTHORIZED" });
  }

  static forbidden(message = "You do not have permission to do that"): ApiError {
    return new ApiError(403, message, { code: "FORBIDDEN" });
  }

  static notFound(message = "Resource not found"): ApiError {
    return new ApiError(404, message, { code: "NOT_FOUND" });
  }

  static conflict(message = "Resource conflict", details?: unknown): ApiError {
    return new ApiError(409, message, { code: "CONFLICT", details });
  }

  static unprocessable(message = "Validation failed", details?: unknown): ApiError {
    return new ApiError(422, message, {
      code: "VALIDATION_ERROR",
      details,
    });
  }

  static tooManyRequests(message = "Too many requests"): ApiError {
    return new ApiError(429, message, { code: "TOO_MANY_REQUESTS" });
  }

  static internal(
    message = "Internal server error",
    options: ApiErrorOptions = {},
  ): ApiError {
    return new ApiError(500, message, {
      code: "INTERNAL_SERVER_ERROR",
      isOperational: false,
      ...options,
    });
  }
}

function defaultCodeForStatus(statusCode: number): string {
  switch (statusCode) {
    case 400:
      return "BAD_REQUEST";
    case 401:
      return "UNAUTHORIZED";
    case 403:
      return "FORBIDDEN";
    case 404:
      return "NOT_FOUND";
    case 409:
      return "CONFLICT";
    case 422:
      return "VALIDATION_ERROR";
    case 429:
      return "TOO_MANY_REQUESTS";
    case 503:
      return "SERVICE_UNAVAILABLE";
    default:
      return statusCode >= 500 ? "INTERNAL_SERVER_ERROR" : "REQUEST_ERROR";
  }
}
