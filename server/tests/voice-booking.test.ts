import { describe, expect, it } from "vitest";
import {
  buildSlotListReply,
  claimsBookingConfirmation,
  findSlotForTime,
  formatLocalSlot,
  getLocalTimeParts,
  isAvailabilityRequest,
  isDateFollowUp,
  refersToAvailability,
  wantsAnotherDay,
  addDays,
  isBookingRequest,
  matchSlotChoice,
  parseCallerDetails,
  parseDateInText,
  parseTimeInText,
  type AvailabilityInfo,
} from "../src/voice/bookingIntent.js";

const now = new Date("2026-12-25T12:00:00.000Z"); // 2026-12-25 17:30 Asia/Kolkata
const tz = "Asia/Kolkata";

const availability: AvailabilityInfo = {
  date: "2026-12-26",
  timezone: tz,
  slots: [
    { startTime: "2026-12-26T04:30:00.000Z", endTime: "2026-12-26T05:00:00.000Z", available: true }, // 10:00 AM
    { startTime: "2026-12-26T05:00:00.000Z", endTime: "2026-12-26T05:30:00.000Z", available: true }, // 10:30 AM
    { startTime: "2026-12-26T05:30:00.000Z", endTime: "2026-12-26T06:00:00.000Z", available: true }, // 11:00 AM
    { startTime: "2026-12-26T06:00:00.000Z", endTime: "2026-12-26T06:30:00.000Z", available: true }, // 11:30 AM
  ],
};

describe("voice booking intent parsing", () => {
  it("resolves the closed Sunday and the next Monday in Kolkata", () => {
    const saturday = new Date("2026-12-25T19:00:00Z");
    const sunday = parseDateInText("tomorrow", saturday, tz)!;
    expect(sunday).toBe("2026-12-27");
    expect(addDays(sunday, 1)).toBe("2026-12-28");
    expect(parseDateInText("What about Monday?", saturday, tz)).toBe("2026-12-28");
    expect(parseDateInText("January 2nd, 2027", saturday, tz)).toBe("2027-01-02");
    expect(parseDateInText("2nd January 2027", saturday, tz)).toBe("2027-01-02");
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
  });

  it("distinguishes follow-ups, time choices and availability promises", () => {
    expect(isAvailabilityRequest("available or not")).toBe(true);
    expect(parseTimeInText("2026-12-28 11 am")).toEqual({ hour: 11, minute: 0 });
    expect(isAvailabilityRequest("the second slot")).toBe(false);
    expect(isDateFollowUp("What about Monday?")).toBe(true);
    expect(isDateFollowUp("28th December 2026")).toBe(true);
    expect(wantsAnotherDay("Get another.", true)).toBe(true);
    expect(wantsAnotherDay("Get another.", false)).toBe(false);
    expect(wantsAnotherDay("Check another day", false)).toBe(true);
    expect(refersToAvailability("Let me check availability for 28th December 2026.")).toBe(true);
    expect(refersToAvailability("I will check availability for you.")).toBe(true);
    expect(refersToAvailability("We have available slots at 3 pm.")).toBe(true);
    expect(refersToAvailability("Our reception desk is on the left.")).toBe(false);
  });

  it("parses natural-language dates in the business timezone", () => {
    expect(parseDateInText("book on 26 december", now, tz)).toBe("2026-12-26");
    expect(parseDateInText("book on December 26th", now, tz)).toBe("2026-12-26");
    expect(parseDateInText("what about 2026-12-28?", now, tz)).toBe("2026-12-28");
    expect(parseDateInText("tomorrow", now, tz)).toBe("2026-12-26");
    expect(parseDateInText("today", now, tz)).toBe("2026-12-25");
    expect(parseDateInText("next monday", now, tz)).toBe("2026-12-28");
  });

  it("parses times without confusing phone numbers for times", () => {
    expect(parseTimeInText("11 am")).toEqual({ hour: 11, minute: 0 });
    expect(parseTimeInText("11:30 am on 26 december")).toEqual({ hour: 11, minute: 30 });
    expect(parseTimeInText("2 pm")).toEqual({ hour: 14, minute: 0 });
    expect(parseTimeInText("my name is testuser and phone number is 1234567890 at 11 am")).toEqual({ hour: 11, minute: 0 });
    expect(parseTimeInText("call 1234567890")).toBeNull();
    expect(parseTimeInText("I am available 12")).toEqual({ hour: 12, minute: 0 });
  });

  it("extracts caller name and phone", () => {
    expect(parseCallerDetails("my name is testuser and phone number is 1234567890")).toEqual({
      name: "testuser",
      phone: "1234567890",
    });
    expect(parseCallerDetails("phone 9876543210", { name: "testuser", phone: null })).toEqual({
      name: "testuser",
      phone: "9876543210",
    });
  });

  it.each(["test001", "test 001", "Test 01", "Test 0 0 1", "Anand", "José 02"])(
    "keeps %s as the caller name without changing the selected time",
    name => {
      const text = `My name is ${name} and my phone number is 123-654-1230.`;
      expect(parseCallerDetails(text)).toEqual({ name, phone: "123-654-1230" });
      expect(parseTimeInText(text)).toBeNull();
      expect(parseTimeInText(`My name is ${name} at 12 pm`)).toEqual({ hour: 12, minute: 0 });
    },
  );

  it("keeps the phone across turns and separates it from a name", () => {
    const first = parseCallerDetails("My phone number is 123-654-1230.");
    expect(parseCallerDetails("I am calling for an appointment", first)).toEqual(first);
    expect(parseCallerDetails("My name is test 001.", first)).toEqual({ name: "test 001", phone: "123-654-1230" });
    expect(parseCallerDetails("My name is Mira 123-654-1230")).toEqual({ name: "Mira", phone: "123-654-1230" });
  });

  it("matches slot choices against real availability", () => {
    expect(matchSlotChoice("11 am", availability)?.slot.startTime).toBe("2026-12-26T05:30:00.000Z");
    expect(matchSlotChoice("the second slot", availability)?.slot.startTime).toBe("2026-12-26T05:00:00.000Z");
    expect(matchSlotChoice("11:30", availability)?.slot.startTime).toBe("2026-12-26T06:00:00.000Z");
    expect(matchSlotChoice("3 pm", availability)).toBeNull();
    expect(findSlotForTime(availability, { hour: 11, minute: 0 })?.slot.startTime).toBe("2026-12-26T05:30:00.000Z");
  });

  it("formats local slots and slot lists in the business timezone", () => {
    expect(formatLocalSlot("2026-12-26T05:30:00.000Z", tz)).toMatch(/11:00\s*AM/i);
    expect(getLocalTimeParts("2026-12-26T05:30:00.000Z", tz)).toEqual({ hour: 11, minute: 0 });
    expect(buildSlotListReply("2026-12-26", tz, availability.slots)).toMatch(/11:00\s*am/i);
  });

  it("classifies availability and booking requests", () => {
    expect(isAvailabilityRequest("what slots are available on 26 december")).toBe(true);
    expect(isBookingRequest("i want to book an appointment on 26 december")).toBe(true);
  });

  it("detects unsupported confirmation claims", () => {
    expect(claimsBookingConfirmation("Your appointment has been confirmed for 11:00 AM on December 26th.")).toBe(true);
    expect(claimsBookingConfirmation("I will confirm your appointment for 11:00 AM.")).toBe(true);
    expect(claimsBookingConfirmation("We have slots at 10:00 AM and 11:00 AM. Which would you like?")).toBe(false);
  });
});
