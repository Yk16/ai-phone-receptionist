import type { Response } from "express";

/**
 * Pagination metadata attached to list endpoints (customers, calls,
 * appointments...). Defined now so every future endpoint returns the same
 * shape from day one.
 */
export interface PaginationMeta {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

export interface ApiSuccessBody<T> {
  success: true;
  message: string;
  data?: T;
  meta?: PaginationMeta;
}

export interface ApiErrorBody {
  success: false;
  message: string;
  error: {
    code: string;
    details?: unknown;
  };
  requestId?: string;
}

export interface SuccessOptions<T> {
  message: string;
  data?: T;
  meta?: PaginationMeta;
  statusCode?: number;
}

/**
 * Single exit point for successful responses so the API contract
 * ({ success, message, data }) never drifts between controllers.
 */
export function sendSuccess<T>(
  res: Response,
  options: SuccessOptions<T>,
): void {
  const body: ApiSuccessBody<T> = {
    success: true,
    message: options.message,
  };

  if (options.data !== undefined) {
    body.data = options.data;
  }

  if (options.meta !== undefined) {
    body.meta = options.meta;
  }

  res.status(options.statusCode ?? 200).json(body);
}
