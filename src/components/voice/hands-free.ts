import type { MicVAD } from "@ricky0123/vad-web";

const path = "/voice-assets/";
let loading: Promise<typeof MicVAD> | undefined;

function loadScript(file: string) {
  return new Promise<void>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = path + file;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error("Voice assets unavailable. Restart the dashboard."));
    document.head.appendChild(script);
  });
}

async function loadModel() {
  await loadScript("ort.wasm.min.js");
  await loadScript("bundle.min.js");
  return (window as unknown as { vad: { MicVAD: typeof MicVAD } }).vad.MicVAD;
}

export function pcmFrame(frame: Float32Array, review?: Int16Array[]) {
  const bytes = new DataView(new ArrayBuffer(frame.length * 2));
  frame.forEach((value, i) => {
    const sample = Math.max(-1, Math.min(1, value));
    bytes.setInt16(i * 2, sample * (sample < 0 ? 32768 : 32767), true);
  });
  review?.push(new Int16Array(bytes.buffer));
  return btoa(String.fromCharCode(...new Uint8Array(bytes.buffer)));
}

type CaptureOptions = {
  playbackActive?: () => boolean;
  reviewEnabled?: () => boolean;
  onReview?: (samples: Int16Array) => void;
};

function signalLevel(frame: Float32Array) {
  let sum = 0, squares = 0;
  for (const sample of frame) {
    sum += sample;
    squares += sample * sample;
  }
  return Math.sqrt(Math.max(0, squares / frame.length - (sum / frame.length) ** 2));
}

export async function listen(ws: WebSocket, signal: AbortSignal, nextId: () => number,
  speech: (active: boolean) => void, fail: (reason: string) => void, options: CaptureOptions = {}) {
  loading ??= loadModel().catch(error => { loading = undefined; throw error; });
  const VAD = await loading;
  signal.throwIfAborted();
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: false },
  });
  let detector: MicVAD | undefined = undefined;
  let turn = 0;
  let seq = 0;
  const lead: { frame: Float32Array; strong: boolean; loud: boolean; echoRisk: boolean }[] = [];
  let confirmed = false;
  let review: Int16Array[] | undefined;
  function send(type: string, data?: string) {
    if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type, turn, seq, data }));
  }
  function finish(cancel = false) {
    if (turn) send(cancel ? "audio_cancel" : "audio_end");
    if (turn && !cancel && review && options.reviewEnabled?.()) {
      const samples = new Int16Array(seq * 512);
      review.forEach((frame, i) => samples.set(frame, i * 512));
      options.onReview?.(samples);
    }
    review = undefined;
    confirmed = false;
    turn = 0;
    lead.length = 0;
    speech(false);
  }
  function cleanup() {
    finish(true);
    stream.getTracks().forEach(track => track.stop());
    void detector?.destroy().catch(() => undefined);
    detector = undefined;
  }
  if (signal.aborted) { cleanup(); return; }
  signal.addEventListener("abort", cleanup, { once: true });
  stream.getAudioTracks()[0].onended = () => fail("Microphone disconnected. Reconnect it or type.");
  function chunk(frame: Float32Array) {
    if (!turn || signal.aborted) return;
    if (ws.bufferedAmount > 256_000) return fail("Connection too slow. Please retry or type.");
    send("audio_chunk", pcmFrame(frame, review));
    // Silero v5 uses 512 samples at 16 kHz per frame.
    if (++seq >= 1875) {
      finish();
      fail("60-second limit reached. Turn sent. Enable hands-free to continue.");
    }
  }
  function tryStart() {
    if (!confirmed || turn || signal.aborted) return;
    // Require more sustained, louder speech before cutting off a playing reply.
    if (!lead.at(-1)?.strong) return;
    const strong = lead.filter(item => item.strong);
    // Very short answers can have just four high-confidence, loud frames.
    const required = strong.some(item => item.echoRisk) ? 7 : 6;
    if (strong.length < required && strong.filter(item => item.loud).length < 4) return;
    turn = nextId();
    seq = 0;
    review = options.reviewEnabled?.() ? [] : undefined;
    speech(true);
    send("audio_start");
    for (const { frame } of lead.splice(0)) chunk(frame);
  }
  async function resetAfterTurn(cancel: boolean) {
    const current = detector;
    if (!current || signal.aborted) return;
    finish(cancel);
    // Reset Silero's recurrent state between utterances. Keeping the stream
    // open avoids a second permission request and preserves short replies.
    try {
      await current.pause();
      if (!signal.aborted) await current.start();
    } catch {
      if (!signal.aborted) fail("Microphone could not resume. Enable hands-free again or type.");
    }
  }
  detector = await VAD.new({
    model: "v5", baseAssetPath: path, onnxWASMBasePath: path,
    startOnLoad: false, getStream: async () => stream,
    pauseStream: async () => {}, resumeStream: async () => stream,
    submitUserSpeechOnPause: false,
    ortConfig: ort => { ort.env.wasm.numThreads = 1; },
    minSpeechMs: 128, redemptionMs: 800, positiveSpeechThreshold: 0.75,
    negativeSpeechThreshold: 0.45,
    onFrameProcessed: ({ isSpeech }, frame) => {
      if (signal.aborted) return;
      if (turn) return chunk(frame);
      const echoRisk = options.playbackActive?.() ?? false;
      const level = signalLevel(frame);
      const strong = isSpeech >= (echoRisk ? 0.85 : 0.75) && level >= (echoRisk ? 0.009 : 0.003);
      const loud = isSpeech >= 0.85 && level >= 0.02;
      lead.push({ frame, strong, loud, echoRisk });
      if (lead.length > 18) lead.shift();
      tryStart();
    },
    onSpeechRealStart: () => {
      confirmed = true;
      tryStart();
    },
    onSpeechEnd: () => resetAfterTurn(false),
    onVADMisfire: () => resetAfterTurn(true),
  });
  if (signal.aborted) { cleanup(); return; }
  await detector.start();
  if (signal.aborted) cleanup();
  else if (!detector.listening) throw new Error("Could not start microphone. Try manual mode.");
}

export class Playback {
  private lastStop = -Infinity;

  echoRisk() {
    return !!this.current || performance.now() - this.lastStop < 120;
  }

  private queue: string[] = [];
  private current?: HTMLAudioElement;
  private playing: (active: boolean) => void;
  private failed: () => void;

  constructor(playing: (active: boolean) => void, failed: () => void) {
    this.playing = playing;
    this.failed = failed;
  }

  push(data: string) {
    this.queue.push(data);
    this.next();
  }

  stop() {
    this.queue = [];
    if (this.current) this.lastStop = performance.now();
    this.current?.pause();
    this.current = undefined;
    this.playing(false);
  }

  private next() {
    if (this.current) return;
    const data = this.queue.shift();
    if (!data) return this.playing(false);
    const audio = new Audio("data:audio/wav;base64," + data);
    this.current = audio;
    audio.onplaying = () => { if (this.current === audio) this.playing(true); };
    audio.onended = () => {
      if (this.current !== audio) return;
      this.lastStop = performance.now();
      this.current = undefined;
      this.next();
    };
    const error = () => {
      if (this.current !== audio) return;
      this.stop();
      this.failed();
    };
    audio.onerror = error;
    void audio.play().catch(error);
  }
}
