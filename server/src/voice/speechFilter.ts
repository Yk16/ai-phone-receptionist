function normalize(text: string) {
  return text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

/** Per-call state. Only microphone turns pass through this filter. */
export class SpeechFilter {
  private lastInput = "";
  private inputAt = -Infinity;
  private recentOutput: { text: string; at: number }[] = [];

  sentAudio(text: string, at = performance.now()) {
    this.recentOutput = [...this.recentOutput.slice(-3), { text: normalize(text), at }];
  }

  check(text: string, receivedAt: number) {
    const line = normalize(text);
    if (!line) return "silence";
    if (/\bsubscribe\b/.test(line) && /\b(like|comment|channel|watching|bell)\b/.test(line)) return "outro";
    if (/^(thanks|thank you) for (watching|listening)( everyone)?$/.test(line)) return "outro";

    // Ignore repeated phrases wrapped in fillers. Keep digits and short confirmations.
    const core = line.replace(/^(?:(?:yeah|ah|oh|uh|um) )+|(?: (?:yeah|ah|oh|uh|um))+$/g, "");
    // A pause can split a filler loop into separate, high-confidence fragments.
    if (/^(?:(?:we|they) did (?:that|it))(?: (?:we|they) did (?:that|it))*$/.test(core) ||
        /^(?:ah|uh|um|oh)(?: (?:ah|uh|um|oh))*$/.test(line)) return "filler";
    if (/^([a-z]+(?: [a-z]+){2,7})(?: \1)+$/.test(core) &&
        (core !== line || core.split(" ").length >= 9)) return "repetition";

    const words = line.split(" ").length;
    if (words >= 4 && this.recentOutput.some(output =>
      receivedAt >= output.at && receivedAt - output.at < 15_000 &&
      (" " + output.text + " ").includes(" " + line + " "))) return "echo";
    if (words >= 3 && line === this.lastInput && receivedAt - this.inputAt < 2200) return "duplicate";
    this.lastInput = line;
    this.inputAt = receivedAt;
    return undefined;
  }
}
