import { test } from "node:test";
import assert from "node:assert/strict";
import { listen, pcmFrame, Playback } from "../src/components/voice/hands-free.ts";

test("encodes signed, clipped little-endian PCM", () => {
  assert.deepEqual([...Buffer.from(pcmFrame(Float32Array.of(-2, 0, 2)), "base64")], [0, 128, 0, 0, 255, 127]);
});

test("plays in order, discards interrupted audio and recovers from blocked playback", async () => {
  const started = [];
  globalThis.Audio = class {
    constructor(src) { this.src = src; }
    async play() {
      started.push(this);
      if (this.src.endsWith("blocked")) throw Error("blocked");
      this.onplaying();
    }
    pause() { this.paused = true; }
  };
  let active, errors = 0;
  const queue = new Playback(value => active = value, () => errors++);
  queue.push("first");
  queue.push("second");
  queue.push("third");
  assert.equal(started.length, 1);
  started[0].onended();
  assert.match(started[1].src, /second$/);
  queue.stop();
  started[1].onended();
  assert.equal(started.length, 2);
  assert.ok(started[1].paused);
  assert.equal(active, false);
  queue.push("blocked");
  await Promise.resolve();
  assert.equal(errors, 1);
  queue.push("next");
  assert.equal(active, true);
  queue.stop();
});

test("buffers quiet frames, ignores misfires, and cancels unfinished speech on hang-up", async () => {
  let callbacks, destroyed = false, stopped = false, resets = 0;
  globalThis.document = { createElement: () => ({}), head: { appendChild: script => script.onload() } };
  globalThis.window = { vad: { MicVAD: { new: async options => {
    callbacks = options;
    return { listening: true, start: async () => {}, pause: async () => { resets++; }, destroy: async () => { destroyed = true; } };
  } } } };
  const track = { stop: () => { stopped = true; } };
  navigator.mediaDevices = { getUserMedia: async () => ({ getTracks: () => [track], getAudioTracks: () => [track] }) };
  const events = [];
  const socket = { readyState: WebSocket.OPEN, send: data => events.push(JSON.parse(data)) };
  const controller = new AbortController();
  let id = 0;
  let playing = false, review;
  await listen(socket, controller.signal, () => ++id, () => {}, assert.fail, {
    playbackActive: () => playing, reviewEnabled: () => true, onReview: samples => { review = samples; },
  });
  const frame = (level = 0, isSpeech = 0.99) => callbacks.onFrameProcessed({ isSpeech },
    Float32Array.from({ length: 512 }, (_, i) => i % 2 ? level : -level));
  for (let i = 0; i < 40; i++) frame();
  callbacks.onSpeechRealStart();
  assert.equal(events.length, 0);
  await callbacks.onVADMisfire();
  for (let i = 0; i < 12; i++) frame();
  for (let i = 0; i < 6; i++) frame(0.05);
  assert.equal(events.length, 0);
  callbacks.onSpeechRealStart();
  assert.equal(events.length, 19);
  frame();
  await callbacks.onSpeechEnd();
  assert.equal(resets, 2);
  assert.equal(stopped, false);
  assert.deepEqual(events.at(-1), { type: "audio_end", seq: 19, turn: 1 });
  assert.equal(review.length, 19 * 512);
  assert.equal(review[12 * 512], -1638);
  playing = true;
  for (let i = 0; i < 10; i++) frame(0.006);
  callbacks.onSpeechRealStart();
  assert.equal(id, 1);
  playing = false;
  frame();
  assert.equal(id, 1);
  playing = true;
  for (let i = 0; i < 3; i++) frame(0.05, 0.88);
  assert.equal(id, 1);
  frame(0.05, 0.88);
  assert.equal(id, 2);
  controller.abort();
  frame();
  assert.equal(events.at(-1).type, "audio_cancel");
  assert.equal(review.length, 19 * 512);
  assert.ok(stopped && destroyed);
});
