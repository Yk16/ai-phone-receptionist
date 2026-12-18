import type { Request, Response } from "express";
import { asyncHandler } from "../utils/asyncHandler.js";
import { sendSuccess } from "../utils/ApiResponse.js";
import { ApiError } from "../utils/ApiError.js";
import * as svc from "../services/appointment.service.js";

const bid = (req: Request) => { if (!req.auth) throw ApiError.unauthorized(); return req.auth.businessId; };
const id = (req: Request) => (req.validatedParams as { id: string }).id;

export const list = asyncHandler(async (req, res) => {
  const result = await svc.listAppointments(bid(req), req.validatedQuery ?? req.query);
  sendSuccess(res, { message: "Appointments", data: result.items, meta: result.meta });
});
export const availability = asyncHandler(async (req, res) => {
  const q = (req.validatedQuery ?? req.query) as { date: string; serviceId?: string };
  sendSuccess(res, { message: "Availability", data: await svc.getAvailability(bid(req), q) });
});
export const create = asyncHandler(async (req, res) => {
  sendSuccess(res, { statusCode: 201, message: "Appointment created", data: await svc.createAppointment(bid(req), req.body) });
});
export const get = asyncHandler(async (req, res) => {
  sendSuccess(res, { message: "Appointment", data: await svc.getAppointment(bid(req), id(req)) });
});
export const update = asyncHandler(async (req, res) => {
  sendSuccess(res, { message: "Appointment updated", data: await svc.updateAppointment(bid(req), id(req), req.body) });
});
export const cancel = asyncHandler(async (req, res) => {
  sendSuccess(res, { message: "Appointment cancelled", data: await svc.cancelAppointment(bid(req), id(req)) });
});
