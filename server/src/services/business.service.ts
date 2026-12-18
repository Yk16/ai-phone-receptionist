import { prisma } from "../config/database.js";
import { ApiError } from "../utils/ApiError.js";

export async function getBusiness(businessId: string) {
  const business = await prisma.business.findUnique({
    where: { id: businessId },
    include: { settings: true, businessHours: { orderBy: { dayOfWeek: "asc" } } },
  });
  if (!business) throw ApiError.notFound("Business not found");
  return business;
}

export async function updateBusiness(businessId: string, data: Record<string, unknown>) {
  await getBusiness(businessId);
  return prisma.business.update({ where: { id: businessId }, data });
}

export async function updateSettings(businessId: string, data: Record<string, unknown>) {
  await getBusiness(businessId);
  return prisma.businessSettings.upsert({
    where: { businessId },
    update: data,
    create: { businessId, ...(data as object) },
  });
}

export async function replaceHours(
  businessId: string,
  hours: Array<{ dayOfWeek: number; openTime: string; closeTime: string; isClosed: boolean }>,
) {
  await getBusiness(businessId);
  const seen = new Set<number>();
  for (const h of hours) {
    if (seen.has(h.dayOfWeek)) throw ApiError.badRequest("Duplicate dayOfWeek in hours");
    seen.add(h.dayOfWeek);
    if (!h.isClosed && h.openTime >= h.closeTime) {
      throw ApiError.badRequest(`openTime must be before closeTime for day ${h.dayOfWeek}`);
    }
  }
  await prisma.$transaction(
    hours.map((h) =>
      prisma.businessHour.upsert({
        where: { businessId_dayOfWeek: { businessId, dayOfWeek: h.dayOfWeek } },
        update: { openTime: h.openTime, closeTime: h.closeTime, isClosed: h.isClosed },
        create: { businessId, ...h },
      }),
    ),
  );
  return prisma.businessHour.findMany({ where: { businessId }, orderBy: { dayOfWeek: "asc" } });
}

export async function listServices(businessId: string) {
  return prisma.service.findMany({ where: { businessId }, orderBy: { name: "asc" } });
}
export async function createService(businessId: string, data: any) {
  return prisma.service.create({ data: { ...data, businessId } });
}
export async function updateService(businessId: string, id: string, data: any) {
  const existing = await prisma.service.findFirst({ where: { id, businessId } });
  if (!existing) throw ApiError.notFound("Service not found");
  return prisma.service.update({ where: { id }, data });
}
export async function deleteService(businessId: string, id: string) {
  const existing = await prisma.service.findFirst({ where: { id, businessId } });
  if (!existing) throw ApiError.notFound("Service not found");
  await prisma.service.delete({ where: { id } });
}

export async function listFaqs(businessId: string) {
  return prisma.faq.findMany({ where: { businessId }, orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }] });
}
export async function createFaq(businessId: string, data: any) {
  return prisma.faq.create({ data: { ...data, businessId } });
}
export async function updateFaq(businessId: string, id: string, data: any) {
  const existing = await prisma.faq.findFirst({ where: { id, businessId } });
  if (!existing) throw ApiError.notFound("FAQ not found");
  return prisma.faq.update({ where: { id }, data });
}
export async function deleteFaq(businessId: string, id: string) {
  const existing = await prisma.faq.findFirst({ where: { id, businessId } });
  if (!existing) throw ApiError.notFound("FAQ not found");
  await prisma.faq.delete({ where: { id } });
}
