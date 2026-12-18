import type { Request, Response } from "express";
import { asyncHandler } from "../utils/asyncHandler.js";
import { sendSuccess } from "../utils/ApiResponse.js";
import { ApiError } from "../utils/ApiError.js";
import * as svc from "../services/handoff.service.js";

const bid = (req: Request) => { if (!req.auth) throw ApiError.unauthorized(); return req.auth.businessId; };
const id = (req: Request) => (req.validatedParams as { id: string }).id;

export const list = asyncHandler(async (req, res) => {
  const result = await svc.listHandoffs(bid(req), req.validatedQuery ?? req.query);
  sendSuccess(res, { message: "Handoff requests", data: result.items, meta: result.meta });
});
export const create = asyncHandler(async (req, res) => {
  sendSuccess(res, { statusCode: 201, message: "Handoff request created", data: await svc.createHandoff(bid(req), req.body) });
});
export const get = asyncHandler(async (req, res) => {
  sendSuccess(res, { message: "Handoff request", data: await svc.getHandoff(bid(req), id(req)) });
});
export const update = asyncHandler(async (req, res) => {
  sendSuccess(res, { message: "Handoff request updated", data: await svc.updateHandoff(bid(req), id(req), req.body) });
});
