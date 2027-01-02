import { randomUUID } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import type { AudioFrame } from "@livekit/rtc-node";
import { kokoroPcm, LiveKitPlayback } from "../src/voice/livekitAudio.js";
import { parseDispatch } from "../src/voice/livekitDispatch.js";

describe("LiveKit dispatch", () => {
  const owner = { businessId: "clinic", userId: "owner" };
  const room = "voice-clinic-" + randomUUID();

  it("requires the authenticated business and the exact caller identity", () => {
    expect(parseDispatch(room, JSON.stringify(owner))).toEqual({ ...owner, roomName: room, identity: "caller-owner" });
    expect(parseDispatch(room, JSON.stringify({ ...owner, businessId: "other" }))).toBeNull();
    expect(parseDispatch(room, JSON.stringify({ ...owner, identity: "agent" }))).toBeNull();
    expect(parseDispatch(room + "-other", JSON.stringify(owner))).toBeNull();
    expect(parseDispatch(room, "malformed")).toBeNull();
    expect(parseDispatch(undefined, JSON.stringify(owner))).toBeNull();
  });
});

function wave(samples: number) {
  const wav = Buffer.alloc(44 + samples * 2);
  wav.write("RIFF");
  wav.writeUInt32LE(wav.length - 8, 4);
  wav.write("WAVEfmt ", 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(24000, 24);
  wav.writeUInt32LE(48000, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write("data", 36);
  wav.writeUInt32LE(samples * 2, 40);
  wav.fill(1, 44);
  return wav;
}

describe("LiveKit speech playback", () => {
  it("rejects damaged or incorrectly sampled audio", () => {
    const wav = wave(200);
    expect(() => kokoroPcm(wav.subarray(0, -1))).toThrow();
    wav.writeUInt32LE(16000, 24);
    expect(() => kokoroPcm(wav)).toThrow();
    expect(() => kokoroPcm(Buffer.alloc(4))).toThrow();
  });

  it("drops queued speech on interruption, then plays the next reply in 10 ms frames", async () => {
    const frames: AudioFrame[] = [];
    const source = {
      clearQueue: vi.fn(), waitForPlayout: vi.fn(async () => {}),
      captureFrame: async (frame: AudioFrame) => { frames.push(frame); },
    };
    const playback = new LiveKitPlayback(source);
    const first = playback.play(wave(2400));
    playback.clear();
    await first;
    expect(source.clearQueue).toHaveBeenCalledOnce();
    expect(source.waitForPlayout).not.toHaveBeenCalled();
    expect(frames).toHaveLength(1);
    await playback.play(wave(241));
    expect(source.waitForPlayout).toHaveBeenCalledOnce();
    expect(frames).toHaveLength(3);
    expect(frames[1]).toMatchObject({ sampleRate: 24000, channels: 1, samplesPerChannel: 240 });
    expect(frames[2]?.data[0]).toBe(257);
    expect(frames[2]?.data[1]).toBe(0);
  });
});
