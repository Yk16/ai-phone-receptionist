import { Prisma } from "../generated/prisma/client.js";
import { ApiError } from "./ApiError.js";

/** Maps common Prisma errors to stable API errors. */
export function mapPrismaError(error: unknown): unknown {
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === "P2002") {
      return ApiError.conflict("A record with this value already exists", {
        target: error.meta?.target,
      });
    }
    if (error.code === "P2025") {
      return ApiError.notFound("Record not found");
    }
    if (error.code === "P2003") {
      return ApiError.conflict("This record is referenced by other data and cannot be changed", {
        field: error.meta?.field_name,
      });
    }
    if (error.code === "P2034" || error.code === "23P01") {
      return ApiError.conflict("The requested time slot is no longer available");
    }
  }
  // Exclusion constraint violation comes through as a raw driver error message
  // in some adapter cases; also catch by code/name defensively.
  if (error && typeof error === "object") {
    const e = error as { code?: string; message?: string };
    if (e.code === "23P01" || e.message?.includes("Appointment_no_overlap_per_business")) {
      return ApiError.conflict("That time slot overlaps an existing appointment");
    }
    if (e.code === "23514" || e.message?.includes("Appointment_end_after_start_check")) {
      return ApiError.badRequest("Appointment end time must be after start time");
    }
  }
  return error;
}
