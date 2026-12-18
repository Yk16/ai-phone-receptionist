import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client.js";

/**
 * Idempotent seed: running it twice must not duplicate data.
 *
 * It creates one demo business with settings, weekday hours, a couple of
 * services and FAQs, all with deterministic ids. Users are intentionally not
 * seeded: password hashing arrives in Phase 3, and seed credentials in a repo
 * are a habit worth avoiding.
 *
 * Run with:  npm run db:seed
 */
const databaseUrl = process.env.DATABASE_URL;

if (!databaseUrl) {
  throw new Error("DATABASE_URL is not set; cannot run the seed script.");
}

const BUSINESS_ID = "biz_demo_receptionist";

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: databaseUrl }),
});

const DEMO_HOURS = [
  { dayOfWeek: 0, openTime: "00:00", closeTime: "00:00", isClosed: true },
  { dayOfWeek: 1, openTime: "09:00", closeTime: "18:00", isClosed: false },
  { dayOfWeek: 2, openTime: "09:00", closeTime: "18:00", isClosed: false },
  { dayOfWeek: 3, openTime: "09:00", closeTime: "18:00", isClosed: false },
  { dayOfWeek: 4, openTime: "09:00", closeTime: "18:00", isClosed: false },
  { dayOfWeek: 5, openTime: "09:00", closeTime: "18:00", isClosed: false },
  { dayOfWeek: 6, openTime: "10:00", closeTime: "14:00", isClosed: false },
] as const;

async function main(): Promise<void> {
  const business = await prisma.business.upsert({
    where: { id: BUSINESS_ID },
    update: {
      name: "Demo Clinic",
      description: "Demo business used for local development and testing.",
      email: "hello@demo-clinic.example",
      phone: "+91 90000 00000",
      address: "12 MG Road, Bengaluru, Karnataka 560001",
      timezone: "Asia/Kolkata",
    },
    create: {
      id: BUSINESS_ID,
      name: "Demo Clinic",
      description: "Demo business used for local development and testing.",
      email: "hello@demo-clinic.example",
      phone: "+91 90000 00000",
      address: "12 MG Road, Bengaluru, Karnataka 560001",
      timezone: "Asia/Kolkata",
    },
  });

  await prisma.businessSettings.upsert({
    where: { businessId: business.id },
    update: {
      appointmentDuration: 30,
      bufferMinutes: 5,
      maxAdvanceDays: 30,
      greetingMessage:
        "Thank you for calling Demo Clinic. How can I help you today?",
      afterHoursMessage:
        "Demo Clinic is currently closed. I can still help you book an appointment.",
    },
    create: {
      businessId: business.id,
      appointmentDuration: 30,
      bufferMinutes: 5,
      maxAdvanceDays: 30,
      greetingMessage:
        "Thank you for calling Demo Clinic. How can I help you today?",
      afterHoursMessage:
        "Demo Clinic is currently closed. I can still help you book an appointment.",
    },
  });

  for (const hour of DEMO_HOURS) {
    await prisma.businessHour.upsert({
      where: {
        businessId_dayOfWeek: {
          businessId: business.id,
          dayOfWeek: hour.dayOfWeek,
        },
      },
      update: {
        openTime: hour.openTime,
        closeTime: hour.closeTime,
        isClosed: hour.isClosed,
      },
      create: {
        businessId: business.id,
        dayOfWeek: hour.dayOfWeek,
        openTime: hour.openTime,
        closeTime: hour.closeTime,
        isClosed: hour.isClosed,
      },
    });
  }

  const services = [
    {
      id: "svc_demo_consultation",
      name: "General Consultation",
      description: "A 30 minute consultation with a doctor.",
      durationMinutes: 30,
      priceInPaise: 50_000,
    },
    {
      id: "svc_demo_followup",
      name: "Follow-up Visit",
      description: "A short follow-up visit for existing patients.",
      durationMinutes: 15,
      priceInPaise: 25_000,
    },
  ];

  for (const service of services) {
    await prisma.service.upsert({
      where: { id: service.id },
      update: {
        name: service.name,
        description: service.description,
        durationMinutes: service.durationMinutes,
        priceInPaise: service.priceInPaise,
      },
      create: { ...service, businessId: business.id },
    });
  }

  const faqs = [
    {
      id: "faq_demo_hours",
      question: "What are your opening hours?",
      answer:
        "We are open Monday to Friday from 9 AM to 6 PM, and Saturday from 10 AM to 2 PM. We are closed on Sundays.",
      sortOrder: 1,
    },
    {
      id: "faq_demo_address",
      question: "Where are you located?",
      answer: "We are at 12 MG Road, Bengaluru, Karnataka 560001.",
      sortOrder: 2,
    },
    {
      id: "faq_demo_walkin",
      question: "Do I need an appointment?",
      answer:
        "Appointments are recommended, but walk-ins are welcome when slots are available.",
      sortOrder: 3,
    },
  ];

  for (const faq of faqs) {
    await prisma.faq.upsert({
      where: { id: faq.id },
      update: {
        question: faq.question,
        answer: faq.answer,
        sortOrder: faq.sortOrder,
      },
      create: { ...faq, businessId: business.id },
    });
  }

  const counts = {
    services: await prisma.service.count({ where: { businessId: business.id } }),
    faqs: await prisma.faq.count({ where: { businessId: business.id } }),
    businessHours: await prisma.businessHour.count({
      where: { businessId: business.id },
    }),
  };

  console.log(`Seeded "${business.name}" (${business.id})`, counts);
}

main()
  .catch((error: unknown) => {
    console.error("Seed failed:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
