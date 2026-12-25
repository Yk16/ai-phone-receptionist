import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { once } from "node:events";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import path from "node:path";
import readline from "node:readline";

export interface TranscriptionResult {
  text: string;
  language?: string;
}

export interface SynthesisResult {
  wavPath: string;
}

type Pending = {
  resolve: (v: any) => void;
  reject: (e: Error) => void;
  timer: NodeJS.Timeout;
};

class JsonLineWorker {
  private child: ChildProcessWithoutNullStreams | null = null;
  private rl: readline.Interface | null = null;
  private pending: Pending[] = [];
  private ready: Promise<void> | null = null;
  private stderrBuf = "";
  private readonly name: string;
  private readonly script: string;
  private readonly args: string[];

  constructor(name: string, script: string, args: string[] = []) {
    this.name = name;
    this.script = script;
    this.args = args;
  }

  private pythonBin(): string {
    return process.env.PYTHON_BIN?.trim() || "python";
  }

  private async ensureStarted(): Promise<void> {
    if (this.child && !this.child.killed && this.ready) return this.ready;
    this.ready = this.start();
    return this.ready;
  }

  private async start(): Promise<void> {
    const child = spawn(this.pythonBin(), ["-u", this.script, ...this.args], {
      stdio: ["pipe", "pipe", "pipe"],
      windowsHide: true,
    });
    this.child = child;
    this.stderrBuf = "";

    child.stderr.on("data", (d: Buffer) => {
      this.stderrBuf = (this.stderrBuf + d.toString("utf8")).slice(-4000);
    });

    const rl = readline.createInterface({ input: child.stdout });
    this.rl = rl;
    rl.on("line", (line) => {
      const msg = line.trim();
      if (!msg) return;
      let parsed: any;
      try {
        parsed = JSON.parse(msg);
      } catch {
        return;
      }
      const pending = this.pending.shift();
      if (!pending) return;
      clearTimeout(pending.timer);
      pending.resolve(parsed);
    });

    child.on("exit", (code, signal) => {
      const err = new Error(`${this.name} worker exited (code=${code}, signal=${signal ?? "none"}): ${this.stderrBuf.trim().slice(-800)}`);
      while (this.pending.length) {
        const p = this.pending.shift()!;
        clearTimeout(p.timer);
        p.reject(err);
      }
      this.child = null;
      this.rl?.close();
      this.rl = null;
      this.ready = null;
    });

    // Wait for ready message
    const readyMsg = await this.waitForNext(120_000);
    if (!readyMsg?.ok || !readyMsg?.ready) {
      const reason = readyMsg?.error || this.stderrBuf.trim() || "unknown startup error";
      try { child.kill("SIGKILL"); } catch {}
      this.child = null;
      this.ready = null;
      throw new Error(`${this.name} worker failed to start: ${reason}`.slice(0, 1200));
    }
  }

  private waitForNext(timeoutMs: number): Promise<any> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        // remove this pending entry
        const idx = this.pending.findIndex((p) => p.resolve === resolve);
        if (idx >= 0) this.pending.splice(idx, 1);
        reject(new Error(`${this.name} worker timed out after ${timeoutMs}ms`));
      }, timeoutMs);
      // Resolver wrapper so timeout can locate it.
      const wrappedResolve = (v: any) => resolve(v);
      const wrappedReject = (e: Error) => reject(e);
      // Replace stored resolve/reject to the wrapped ones (same refs used above)
      (timer as any).__resolve = wrappedResolve;
      // push then fix refs
      const entry: Pending = { resolve: wrappedResolve, reject: wrappedReject, timer };
      this.pending.push(entry);
      // patch timer removal logic by storing actual refs
      (timer as any).entry = entry;
      // override timeout handler to remove correct entry
      clearTimeout(timer);
      entry.timer = setTimeout(() => {
        const idx = this.pending.indexOf(entry);
        if (idx >= 0) this.pending.splice(idx, 1);
        reject(new Error(`${this.name} worker timed out after ${timeoutMs}ms`));
      }, timeoutMs);
    });
  }

  async request(payload: unknown, timeoutMs = 180_000): Promise<any> {
    await this.ensureStarted();
    const child = this.child;
    if (!child || !child.stdin.writable) throw new Error(`${this.name} worker is not running`);
    const responsePromise = this.waitForNext(timeoutMs);
    child.stdin.write(JSON.stringify(payload) + "\n");
    return responsePromise;
  }
}

function tmpDir(): string {
  return process.env.VOICE_TMP_DIR?.trim() || path.join(process.cwd(), "tmp", "voice");
}

const workerDir = () => path.join(process.cwd(), "src", "voice", "python");

const sttWorker = new JsonLineWorker("stt", path.join(workerDir(), "stt_worker.py"));
const ttsWorker = new JsonLineWorker("tts", path.join(workerDir(), "tts_worker.py"));

export async function transcribeWav(wavBuffer: Buffer): Promise<TranscriptionResult> {
  const dir = tmpDir();
  await mkdir(dir, { recursive: true });
  const inputPath = path.join(dir, `in-${randomUUID()}.wav`);
  await writeFile(inputPath, wavBuffer);
  try {
    const result = await sttWorker.request({ path: inputPath }, 120_000);
    if (!result?.ok) throw new Error(result?.error || "STT failed");
    return { text: String(result.text || "").trim(), language: result.language || undefined };
  } finally {
    await rm(inputPath, { force: true }).catch(() => undefined);
  }
}

export async function synthesizeSpeech(text: string): Promise<SynthesisResult> {
  const dir = tmpDir();
  await mkdir(dir, { recursive: true });
  const outputPath = path.join(dir, `out-${randomUUID()}.wav`);
  const result = await ttsWorker.request({ text, out: outputPath }, 180_000);
  if (!result?.ok) throw new Error(result?.error || "TTS failed");
  return { wavPath: String(result.path || outputPath) };
}
