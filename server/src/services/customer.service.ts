import { prisma } from "../config/database.js";
import { ApiError } from "../utils/ApiError.js";
import { buildPaginationMeta, parsePagination } from "../utils/pagination.js";

export async function listCustomers(businessId: string, query: any) {
  const { page, pageSize, skip, take } = parsePagination(query);
  const where = {
    businessId,
    ...(query.search
      ? {
          OR: [
            { name: { contains: query.search, mode: "insensitive" as const } },
            { email: { contains: query.search, mode: "insensitive" as const } },
            { phone: { contains: query.search, mode: "insensitive" as const } },
          ],
        }
      : {}),
  };
  const [total, items] = await Promise.all([
    prisma.customer.count({ where }),
    prisma.customer.findMany({ where, orderBy: { createdAt: "desc" }, skip, take }),
  ]);
  return { items, meta: buildPaginationMeta(total, page, pageSize) };
}

export async function createCustomer(businessId: string, data: any) {
  return prisma.customer.create({ data: { ...data, businessId } });
}

export async function getCustomer(businessId: string, id: string) {
  const customer = await prisma.customer.findFirst({
    where: { id, businessId },
    include: {
      appointments: { orderBy: { startTime: "desc" }, take: 10 },
      callSessions: { orderBy: { startedAt: "desc" }, take: 10 },
    },
  });
  if (!customer) throw ApiError.notFound("Customer not found");
  return customer;
}

export async function updateCustomer(businessId: string, id: string, data: any) {
  const existing = await prisma.customer.findFirst({ where: { id, businessId }, select: { id: true } });
  if (!existing) throw ApiError.notFound("Customer not found");
  return prisma.customer.update({ where: { id }, data });
}

export async function deleteCustomer(businessId: string, id: string) {
  const existing = await prisma.customer.findFirst({ where: { id, businessId }, select: { id: true } });
  if (!existing) throw ApiError.notFound("Customer not found");
  await prisma.customer.delete({ where: { id } });
}
