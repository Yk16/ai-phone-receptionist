import type { Request, Response } from "express";
import { asyncHandler } from "../utils/asyncHandler.js";
import { sendSuccess } from "../utils/ApiResponse.js";
import { ApiError } from "../utils/ApiError.js";
import * as svc from "../services/customer.service.js";

const bid = (req: Request) => { if (!req.auth) throw ApiError.unauthorized(); return req.auth.businessId; };
const id = (req: Request) => (req.validatedParams as { id: string }).id;

export const list = asyncHandler(async (req, res) => {
  const result = await svc.listCustomers(bid(req), req.validatedQuery ?? req.query);
  sendSuccess(res, { message: "Customers", data: result.items, meta: result.meta });
});
export const create = asyncHandler(async (req, res) => {
  sendSuccess(res, { statusCode: 201, message: "Customer created", data: await svc.createCustomer(bid(req), req.body) });
});
export const get = asyncHandler(async (req, res) => {
  sendSuccess(res, { message: "Customer", data: await svc.getCustomer(bid(req), id(req)) });
});
export const update = asyncHandler(async (req, res) => {
  sendSuccess(res, { message: "Customer updated", data: await svc.updateCustomer(bid(req), id(req), req.body) });
});
export const remove = asyncHandler(async (req, res) => {
  await svc.deleteCustomer(bid(req), id(req));
  sendSuccess(res, { message: "Customer deleted" });
});
