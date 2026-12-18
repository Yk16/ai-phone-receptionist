import type {
  ApiFailure,
  ApiSuccess,
  PaginationMeta,
} from "./types";

const API_BASE = (
  process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000/api"
).replace(/\/+$/, "");

export class ApiRequestError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: unknown;
  readonly requestId?: string;

  constructor(
    message: string,
    status: number,
    code = "REQUEST_FAILED",
    details?: unknown,
    requestId?: string,
  ) {
    super(message);
    this.name = "ApiRequestError";
    this.status = status;
    this.code = code;
    this.details = details;
    this.requestId = requestId;
  }
}

export class NetworkError extends Error {
  constructor(message = "Cannot reach the API server. Is it running?") {
    super(message);
    this.name = "NetworkError";
  }
}

interface RequestOptions extends Omit<RequestInit, "body"> {
  body?: unknown;
  /** Internal: disables the automatic refresh-and-retry after a 401. */
  retryAuth?: boolean;
}

let refreshInFlight: Promise<boolean> | null = null;

async function refreshSession(): Promise<boolean> {
  if (refreshInFlight) return refreshInFlight;

  refreshInFlight = (async () => {
    try {
      const response = await fetch(`${API_BASE}/auth/refresh`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      });
      return response.ok;
    } catch {
      return false;
    }
  })();

  const result = await refreshInFlight;
  refreshInFlight = null;
  return result;
}

async function parseBody(response: Response): Promise<unknown> {
  const text = await response.text();
  if (!text) return null;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return text;
  }
}

export async function apiRequest<T>(
  path: string,
  options: RequestOptions = {},
): Promise<ApiSuccess<T>> {
  const { body, retryAuth = true, headers, ...rest } = options;
  const url = `${API_BASE}${path.startsWith("/") ? path : `/${path}`}`;

  const requestHeaders = new Headers(headers);
  if (body !== undefined) {
    requestHeaders.set("Content-Type", "application/json");
  }

  let response: Response;
  try {
    response = await fetch(url, {
      ...rest,
      headers: requestHeaders,
      credentials: "include",
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new NetworkError();
  }

  if (
    response.status === 401 &&
    retryAuth &&
    !path.startsWith("/auth/") &&
    typeof window !== "undefined"
  ) {
    const refreshed = await refreshSession();
    if (refreshed) {
      return apiRequest<T>(path, { ...options, retryAuth: false });
    }
  }

  const parsed = await parseBody(response);

  if (!response.ok) {
    const failure = parsed as Partial<ApiFailure> | null;
    throw new ApiRequestError(
      failure?.message ?? `Request failed with status ${response.status}`,
      response.status,
      failure?.error?.code ?? "REQUEST_FAILED",
      failure?.error?.details,
      failure?.requestId,
    );
  }

  return parsed as ApiSuccess<T>;
}

export const api = {
  get<T>(path: string) {
    return apiRequest<T>(path, { method: "GET", cache: "no-store" });
  },
  post<T>(path: string, body?: unknown) {
    return apiRequest<T>(path, { method: "POST", body });
  },
  patch<T>(path: string, body?: unknown) {
    return apiRequest<T>(path, { method: "PATCH", body });
  },
  put<T>(path: string, body?: unknown) {
    return apiRequest<T>(path, { method: "PUT", body });
  },
  delete<T>(path: string) {
    return apiRequest<T>(path, { method: "DELETE" });
  },
};

export function apiErrorMessage(error: unknown): string {
  if (error instanceof ApiRequestError || error instanceof Error) {
    return error.message;
  }
  return "Something went wrong. Please try again.";
}

export function listMeta<T>(response: ApiSuccess<T[]>): PaginationMeta {
  return (
    response.meta ?? {
      page: 1,
      pageSize: response.data.length,
      total: response.data.length,
      totalPages: 1,
    }
  );
}
