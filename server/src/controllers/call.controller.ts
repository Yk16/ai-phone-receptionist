import type { Request, Response } from "express";
import { asyncHandler } from "../utils/asyncHandler.js";
import { sendSuccess } from "../utils/ApiResponse.js";
import { ApiError } from "../utils/ApiError.js";
import * as svc from "../services/call.service.js";

const bid = (req: Request) => { if (!req.auth) throw ApiError.unauthorized(); return req.auth.businessId; };
const id = (req: Request) => (req.validatedParams as { id: string }).id;

export const list = asyncHandler(async (req, res) => {
  const result = await svc.listCalls(bid(req), req.validatedQuery ?? req.query);
  sendSuccess(res, { message: "Calls", data: result.items, meta: result.meta });
});
export const create = asyncHandler(async (req, res) => {
  sendSuccess(res, { statusCode: 201, message: "Call session created", data: await svc.createCall(bid(req), req.body) });
});
export const get = asyncHandler(async (req, res) => {
  sendSuccess(res, { message: "Call session", data: await svc.getCall(bid(req), id(req)) });
});
export const update = asyncHandler(async (req, res) => {
  sendSuccess(res, { message: "Call session updated", data: await svc.updateCall(bid(req), id(req), req.body) });
});
export const end = asyncHandler(async (req, res) => {
  if (!req.auth) throw ApiError.unauthorized();
  const data = await svc.requestCallEnd(req.auth.businessId, id(req), req.auth.id);
  sendSuccess(res, { statusCode: 202, message: "Call end requested", data });
});
export const appendMessage = asyncHandler(async (req, res) => {
  sendSuccess(res, { statusCode: 201, message: "Message added", data: await svc.appendMessage(bid(req), id(req), req.body) });
});
export const transcript = asyncHandler(async (req, res) => {
  sendSuccess(res, { message: "Transcript", data: await svc.getTranscript(bid(req), id(req)) });
});
