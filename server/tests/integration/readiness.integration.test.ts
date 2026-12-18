import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { app } from "../../src/app.js";
import { prisma } from "../../src/config/database.js";

/**
 * Integration tests against the real PostgreSQL instance.
 *
 * Run with:  docker compose up -d  &&  npm run test:integration
 */
const TEST_BUSINESS_ID = "biz_integration_test";
const TEST_CUSTOMER_ID = "cus_integration_test";
const TEST_APPOINTMENT_A = "apt_integration_test_a";
const TEST_APPOINTMENT_B = "apt_integration_test_b";

async function cleanUp(): Promise<void> {
  await prisma.appointment.deleteMany({
    where: { businessId: TEST_BUSINESS_ID },
  });
  await prisma.customer.deleteMany({ where: { businessId: TEST_BUSINESS_ID } });
  await prisma.business.deleteMany({ where: { id: TEST_BUSINESS_ID } });
}

describe("GET /api/health/ready", () => {
  it("reports the database as up", async () => {
    const response = await request(app).get("/api/health/ready").expect(200);

    expect(response.body).toMatchObject({
      success: true,
      message: "Service is ready",
      data: {
        ready: true,
        checks: { database: "up" },
      },
    });
  });
});

describe("database schema", () => {
  it("has the seeded demo business", async () => {
    const business = await prisma.business.findUnique({
      where: { id: "biz_demo_receptionist" },
      include: { settings: true, businessHours: true },
    });

    expect(business).not.toBeNull();
    expect(business?.timezone).toBe("Asia/Kolkata");
    expect(business?.settings).not.toBeNull();
    expect(business?.businessHours).toHaveLength(7);
  });

  it("blocks overlapping active appointments for the same business", async () => {
    await cleanUp();

    await prisma.business.create({
      data: {
        id: TEST_BUSINESS_ID,
        name: "Integration Test Business",
      },
    });

    await prisma.customer.create({
      data: {
        id: TEST_CUSTOMER_ID,
        businessId: TEST_BUSINESS_ID,
        name: "Integration Test Customer",
      },
    });

    const firstStart = new Date("2030-01-15T09:00:00.000Z");
    const firstEnd = new Date("2030-01-15T09:30:00.000Z");

    await prisma.appointment.create({
      data: {
        id: TEST_APPOINTMENT_A,
        businessId: TEST_BUSINESS_ID,
        customerId: TEST_CUSTOMER_ID,
        title: "First appointment",
        startTime: firstStart,
        endTime: firstEnd,
        status: "CONFIRMED",
      },
    });

    // Overlaps the second half of the first appointment.
    const overlapping = prisma.appointment.create({
      data: {
        id: TEST_APPOINTMENT_B,
        businessId: TEST_BUSINESS_ID,
        customerId: TEST_CUSTOMER_ID,
        title: "Overlapping appointment",
        startTime: new Date("2030-01-15T09:15:00.000Z"),
        endTime: new Date("2030-01-15T09:45:00.000Z"),
        status: "PENDING",
      },
    });

    await expect(overlapping).rejects.toThrow();

    const appointments = await prisma.appointment.count({
      where: { businessId: TEST_BUSINESS_ID },
    });
    expect(appointments).toBe(1);
  });

  it("allows a cancelled appointment to be replaced", async () => {
    await prisma.appointment.deleteMany({
      where: { businessId: TEST_BUSINESS_ID },
    });

    await prisma.appointment.create({
      data: {
        id: TEST_APPOINTMENT_A,
        businessId: TEST_BUSINESS_ID,
        customerId: TEST_CUSTOMER_ID,
        title: "Cancelled appointment",
        startTime: new Date("2030-01-15T09:00:00.000Z"),
        endTime: new Date("2030-01-15T09:30:00.000Z"),
        status: "CANCELLED",
      },
    });

    const replacement = await prisma.appointment.create({
      data: {
        id: TEST_APPOINTMENT_B,
        businessId: TEST_BUSINESS_ID,
        customerId: TEST_CUSTOMER_ID,
        title: "Replacement appointment",
        startTime: new Date("2030-01-15T09:00:00.000Z"),
        endTime: new Date("2030-01-15T09:30:00.000Z"),
        status: "CONFIRMED",
      },
    });

    expect(replacement.id).toBe(TEST_APPOINTMENT_B);
  });
});

beforeAll(async () => {
  await cleanUp();
});

afterAll(async () => {
  await cleanUp();
  await prisma.$disconnect();
});
