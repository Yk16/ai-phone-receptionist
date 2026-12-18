import type { Request, Response } from "express";
import { asyncHandler } from "../utils/asyncHandler.js";
import { sendSuccess } from "../utils/ApiResponse.js";
import { ApiError } from "../utils/ApiError.js";
import * as svc from "../services/business.service.js";

function bid(req: Request) {
  if (!req.auth) throw ApiError.unauthorized();
  return req.auth.businessId;
}

export const getMeBusiness = asyncHandler(async (req, res) => {
  sendSuccess(res, { message: "Business", data: await svc.getBusiness(bid(req)) });
});
export const patchMeBusiness = asyncHandler(async (req, res) => {
  sendSuccess(res, { message: "Business updated", data: await svc.updateBusiness(bid(req), req.body) });
});
export const patchSettings = asyncHandler(async (req, res) => {
  sendSuccess(res, { message: "Settings updated", data: await svc.updateSettings(bid(req), req.body) });
});
export const putHours = asyncHandler(async (req, res) => {
  sendSuccess(res, { message: "Business hours updated", data: await svc.replaceHours(bid(req), req.body.hours) });
});
export const listServices = asyncHandler(async (req, res) => {
  sendSuccess(res, { message: "Services", data: await svc.listServices(bid(req)) });
});
export const createService = asyncHandler(async (req, res) => {
  sendSuccess(res, { statusCode: 201, message: "Service created", data: await svc.createService(bid(req), req.body) });
});
export const updateService = asyncHandler(async (req, res) => {
  sendSuccess(res, { message: "Service updated", data: await svc.updateService(bid(req), (req.validatedParams as {id:string}).id, req.body) });
});
export const deleteService = asyncHandler(async (req, res) => {
  await svc.deleteService(bid(req), (req.validatedParams as {id:string}).id);
  sendSuccess(res, { message: "Service deleted" });
});
export const listFaqs = asyncHandler(async (req, res) => {
  sendSuccess(res, { message: "FAQs", data: await svc.listFaqs(bid(req)) });
});
export const createFaq = asyncHandler(async (req, res) => {
  sendSuccess(res, { statusCode: 201, message: "FAQ created", data: await svc.createFaq(bid(req), req.body) });
});
export const updateFaq = asyncHandler(async (req, res) => {
  sendSuccess(res, { message: "FAQ updated", data: await svc.updateFaq(bid(req), (req.validatedParams as {id:string}).id, req.body) });
});
export const deleteFaq = asyncHandler(async (req, res) => {
  await svc.deleteFaq(bid(req), (req.validatedParams as {id:string}).id);
  sendSuccess(res, { message: "FAQ deleted" });
});
