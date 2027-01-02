import { AudioFrame, type AudioSource } from "@livekit/rtc-node";

const rate = 24_000;

/** Kokoro produces 24 kHz mono PCM16. Skip optional RIFF chunks safely. */
export function kokoroPcm(wav: Buffer) {
  if (wav.toString("ascii", 0, 4) !== "RIFF" || wav.toString("ascii", 8, 12) !== "WAVE") {
    throw new Error("Expected WAV audio");
  }
  let valid = false;
  for (let offset = 12; offset + 8 <= wav.length;) {
    const kind = wav.toString("ascii", offset, offset + 4);
    const length = wav.readUInt32LE(offset + 4);
    offset += 8;
    if (offset + length > wav.length) break;
    if (kind === "fmt " && length >= 16) {
      valid = wav.readUInt16LE(offset) === 1 && wav.readUInt16LE(offset + 2) === 1 &&
        wav.readUInt32LE(offset + 4) === rate && wav.readUInt16LE(offset + 14) === 16;
    }
    if (kind === "data" && valid && length > 0 && length % 2 === 0) {
      return new Int16Array(wav.buffer.slice(wav.byteOffset + offset, wav.byteOffset + offset + length));
    }
    offset += length + (length % 2);
  }
  throw new Error("Expected complete 24 kHz mono PCM16 audio");
}

export class LiveKitPlayback {
  private generation = 0;

  constructor(private source: Pick<AudioSource, "captureFrame" | "clearQueue" | "waitForPlayout">) {}

  clear() {
    this.generation++;
    this.source.clearQueue();
  }

  async play(wav: Buffer) {
    const id = this.generation;
    const pcm = kokoroPcm(wav);
    // Feed 10 ms frames with backpressure. An interruption invalidates both
    // the queued samples and the rest of the current sentence.
    const size = rate / 100;
    for (let i = 0; i < pcm.length; i += size) {
      if (id !== this.generation) return;
      const frame = new Int16Array(size);
      frame.set(pcm.subarray(i, i + size));
      await this.source.captureFrame(new AudioFrame(frame, rate, 1, size));
    }
    if (id === this.generation) await this.source.waitForPlayout();
  }
}
