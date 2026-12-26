export type StreamEvent = {
  type: "audio_start" | "audio_chunk" | "audio_end" | "audio_cancel";
  turn: number;
  seq: number;
  data?: string;
};

// A connection owns at most one incomplete turn. v5 emits 512 mono samples per frame.
export class AudioTurns {
  private last = 0;
  private frames: Buffer[] | null = null;
  private deadline = 0;

  accept(event: StreamEvent): Buffer | undefined {
    const { type, turn, seq, data } = event;
    if (type === "audio_start" && Number.isSafeInteger(turn) && turn > this.last && seq === 0) {
      this.frames = [];
      this.last = turn;
      this.deadline = Date.now() + 65_000;
      return;
    }
    if (turn === this.last && this.frames) {
      if (type === "audio_cancel") { this.frames = null; return; }
      if (seq === this.frames.length && Date.now() <= this.deadline) {
        if (type === "audio_end" && seq > 0) {
          const audio = Buffer.concat(this.frames);
          this.frames = null;
          return audio;
        }
        if (type === "audio_chunk" && seq < 1875 && typeof data === "string" &&
            data.length === 1368 && /^[A-Za-z0-9+/]{1366}==$/.test(data)) {
          this.frames.push(Buffer.from(data, "base64"));
          return;
        }
      }
      this.frames = null;
    }
    throw new Error("Incomplete or repeated audio. Please repeat the question.");
  }
}

export function segments(text: string) {
  return text.split(/(?<=[.!?])\s+|(?<=,)\s+(?=\d{1,2}:)/).reduce<string[]>((out, part) => {
    const last = out.length - 1;
    if (last >= 0 && out[last]!.length < 55) out[last] += " " + part;
    else out.push(part);
    return out;
  }, []);
}
