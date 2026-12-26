import { describe, it, expect } from "vitest";
import { AudioTurns, segments } from "../src/voice/turns.js";
import { parseCallerDetails, matchSlotChoice } from "../src/voice/bookingIntent.js";

const start = { type: "audio_start", turn: 1, seq: 0 } as const;
const chunk = { ...start, type: "audio_chunk", data: Buffer.alloc(1024, 1).toString("base64") } as const;
const end = { ...start, type: "audio_end", seq: 1 } as const;

describe("Streaming audio", () => {
  it("commits ordered PCM exactly once", () => {
    const stream = new AudioTurns();
    stream.accept(start);
    stream.accept(chunk);
    stream.accept({ ...chunk, seq: 1 });
    expect(stream.accept({ ...end, seq: 2 })).toEqual(Buffer.alloc(2048, 1));
    expect(() => stream.accept(end)).toThrow();
    expect(() => stream.accept(start)).toThrow();
  });

  it.each([{ ...chunk, seq: 1 }, { ...chunk, data: "abc" }, { ...chunk, data: chunk.data + "AAAA" }, end])(
    "discards incomplete or malformed turns %#", event => {
      const stream = new AudioTurns();
      stream.accept(start);
      expect(() => stream.accept(event)).toThrow();
      expect(() => stream.accept(end)).toThrow();
    });

  it("discards cancelled turns and caps continuous speech at 60 seconds", () => {
    const stream = new AudioTurns();
    stream.accept(start);
    stream.accept(chunk);
    stream.accept({ ...end, type: "audio_cancel" });
    expect(() => stream.accept(end)).toThrow();
    stream.accept({ ...start, turn: 2 });
    for (let seq = 0; seq < 1875; seq++) stream.accept({ ...chunk, seq, turn: 2 });
    expect(() => stream.accept({ ...chunk, seq: 1875, turn: 2 })).toThrow();
  });

  it("keeps all words in playback order", () => {
    const text = "Here is the list of available slots for your consultation tomorrow. Which one would you like?";
    expect(segments(text)).toHaveLength(2);
    expect(segments(text).join(" ")).toBe(text);
  });
});

it("never substitutes a nearby slot or treats an ISO date as a phone number", () => {
  expect(parseCallerDetails("book 2026-12-28").phone).toBeNull();
  expect(matchSlotChoice("11 am", { timezone: "Asia/Kolkata", date: "2026-12-28", slots: [
    { startTime: "2026-12-28T06:00:00Z", endTime: "2026-12-28T06:30:00Z" },
  ] })).toBeNull();
});
