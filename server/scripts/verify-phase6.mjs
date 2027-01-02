// Windows end-to-end check. Use real local services and disposable tenant data.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { randomInt, randomUUID } from "node:crypto";
import { setTimeout as wait } from "node:timers/promises";
import { promisify } from "node:util";
import { chromium } from "playwright-core";
import { RoomServiceClient } from "livekit-server-sdk";
import { prisma } from "../src/config/database.ts";
import { env } from "../src/config/env.ts";
import { register } from "../src/services/auth.service.ts";
import { cookieNames } from "../src/utils/auth.ts";
import { ensureRoute, localSipClient } from "../src/voice/sipRoute.ts";

const run = promisify(execFile);
const dashboard = "http://localhost:3000";
const api = "http://localhost:4000/api";

async function eventually(label, check, timeout = 15000) {
  const end = Date.now() + timeout;
  do {
    if (await check()) return;
    await wait(400);
  } while (Date.now() < end);
  throw new Error("Timed out waiting for " + label);
}

async function speech(sentence) {
  const { stdout } = await run("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", `
    Add-Type -AssemblyName System.Speech
    $speech = New-Object System.Speech.Synthesis.SpeechSynthesizer
    $wave = New-Object System.IO.MemoryStream
    $speech.SetOutputToWaveStream($wave)
    $speech.Speak($env:TEST_SENTENCE)
    $speech.Dispose()
    [Convert]::ToBase64String($wave.ToArray())
  `], { windowsHide: true, env: { ...process.env, TEST_SENTENCE: sentence }, timeout: 20000 });
  assert(stdout.length > 1000, "Could not generate the Windows speech sample");
  return stdout.trim();
}

async function exerciseBrowser(browser, token, where, rooms) {
  const context = await browser.newContext();
  await context.addCookies([{ name: cookieNames.ACCESS_COOKIE, value: token, url: dashboard, httpOnly: true }]);
  const page = await context.newPage();
  const staff = await context.newPage();
  const roomNames = new Set();
  page.on("response", async response => {
    if (!response.url().endsWith("/voice/livekit/token") || !response.ok()) return;
    const ticket = await response.json().catch(() => null);
    const room = ticket?.data?.roomName;
    if (room?.startsWith("voice-" + where.businessId + "-")) roomNames.add(room);
  });
  // Web Audio supplies a microphone. All encoding, VAD, transcription and
  // replies travel through the project's real browser and local agent.
  await page.addInitScript(() => {
    window.tracks = [];
    window.signals = [];
    const NativeSocket = window.WebSocket;
    window.WebSocket = class extends NativeSocket {
      constructor(...args) {
        super(...args);
        if (this.url.startsWith("ws://127.0.0.1:7880/rtc")) window.signals.push(this);
      }
    };
    navigator.mediaDevices.getUserMedia = async () => {
      const audio = window.testAudio ??= new AudioContext();
      await audio.resume();
      const destination = audio.createMediaStreamDestination();
      window.tracks.push(...destination.stream.getTracks());
      window.speak = async sample => {
        const source = audio.createBufferSource();
        source.buffer = await audio.decodeAudioData(Uint8Array.from(atob(sample), c => c.charCodeAt(0)).buffer);
        source.connect(destination);
        source.start();
      };
      return destination.stream;
    };
  });
  const click = (name, scope = page) => scope.getByRole("button", { name, exact: true }).click();
  const log = page.getByRole("log");
  try {
    const request = await speech("I want to book an appointment next Monday at twelve P M.");
    const contact = await speech("My name is test zero zero one, and my phone number is one two three, six five four, one two three zero.");
    await page.goto(dashboard + "/receptionist", { timeout: 60000 });
    await click("WebSocket");
    await click("Start call");
    await page.getByLabel("Message", { exact: true }).fill("What is the name of your business?");
    await click("Send message");
    await log.getByText("You've reached Cedar Clinic.").waitFor();
    await click("End call");
    await eventually("WebSocket hang-up", async () =>
      await prisma.callSession.count({ where: { ...where, status: "COMPLETED" } }) === 1);
    console.log("PASS  WebSocket question, reply and hang-up");

    await click("LiveKit");
    await click("Start call");
    await log.getByText(/Thank you for calling/).waitFor({ timeout: 45000 });
    await page.waitForFunction(() => document.querySelector("audio")?.currentTime > 0.1);
    await click("Mute");
    await page.waitForFunction(() => window.tracks.length && window.tracks.every(t => t.readyState === "ended"));
    await page.evaluate(() => window.signals.at(-1).close(4000, "verification"));
    await page.waitForFunction(() => window.signals.length > 1 && window.signals.at(-1).readyState === 1 &&
      document.querySelector('[role="status"]')?.innerText === "Microphone muted");
    assert(await page.evaluate(() => window.tracks.every(t => t.readyState === "ended")));
    await click("Unmute");
    await page.waitForFunction(() => window.tracks.at(-1).readyState === "live");
    await wait(900);
    console.log("PASS  LiveKit audio and reconnect while muted");
    await page.evaluate(sample => window.speak(sample), request);
    await log.getByText(/phone number/i).waitFor({ timeout: 45000 });
    // Transcript text precedes TTS playback. Give the question time to
    // finish so this turn tests recognition separately from interruption.
    await page.waitForFunction(() => document.querySelector('[role="status"]')?.innerText === "Receptionist speaking", null, { timeout: 30000 });
    await page.waitForFunction(() => document.querySelector('[role="status"]')?.innerText === "Listening");
    await wait(750);
    await page.evaluate(sample => window.speak(sample), contact);
    await log.getByText(/is confirmed/i).waitFor({ timeout: 45000 });
    assert.equal(roomNames.size, 1, "Unexpected second room");
    const appointments = await prisma.appointment.findMany({ where, include: { customer: true } });
    assert.equal(appointments.length, 1);
    assert.equal(appointments[0].status, "CONFIRMED");
    const { name, phone } = appointments[0].customer;
    assert.equal(name.toLowerCase().replace(/[\s-]/g, ""), "test001", "Unexpected synthetic caller name: " + name);
    assert.equal(phone?.replace(/\D/g, ""), "1236541230", "Unexpected synthetic phone number: " + phone);
    console.log("PASS  Spoken booking confirmed once");
    await staff.goto(dashboard + "/calls");
    await staff.getByRole("button", { name: /Live now.*1/ }).click();
    await staff.getByText("Live", { exact: true }).click();
    const dialog = staff.getByRole("dialog");
    await dialog.getByText(/is confirmed/i).first().waitFor();
    await click("End call", dialog);
    await click("Confirm end", dialog);
    await dialog.getByText("Ended by staff", { exact: true }).waitFor();
    await page.waitForFunction(() => window.tracks.every(t => t.readyState === "ended") && !document.querySelector("audio"));
    console.log("PASS  Staff transcript, remote hang-up and microphone release");
  } finally {
    await context.close();
    for (const room of roomNames) {
      if ((await rooms.listRooms([room])).length) await rooms.deleteRoom(room);
    }
  }
}

async function exercisePhone(where) {
  const client = localSipClient();
  const extension = String(randomInt(70000000, 80000000));
  const { trunk, rule } = await ensureRoute(client, where.businessId, extension);
  try {
    const { stdout } = await run(process.execPath, ["scripts/check-sip.mjs", extension], {
      windowsHide: true, timeout: 55000,
    }).catch(error => {
      const reason = error.stderr?.match(/^Error: (.+)$/m)?.[1];
      throw new Error(reason ?? "SIP probe failed. Check the SIP bridge and phone worker logs.");
    });
    assert(stdout.includes("Hang-up acknowledged"));
    await eventually("SIP call completion", async () =>
      await prisma.callSession.count({ where: { ...where, channel: "PHONE", status: "COMPLETED" } }) === 1);
    console.log("PASS  Local SIP answer, RTP greeting and hang-up");
  } finally {
    await client.deleteSipDispatchRule(rule.sipDispatchRuleId);
    await client.deleteSipTrunk(trunk.sipTrunkId);
  }
}

async function verify() {
  if (process.platform !== "win32" || env.isProduction ||
      !["localhost", "127.0.0.1"].includes(new URL(env.databaseUrl).hostname) ||
      env.livekitUrl !== "ws://127.0.0.1:7880") {
    throw new Error("Use a local Windows development database and local LiveKit.");
  }
  const rooms = new RoomServiceClient("http://127.0.0.1:7880", env.livekitApiKey, env.livekitApiSecret);
  const browser = await chromium.launch({ channel: "chrome", headless: true, args: [
    "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream",
  ] });
  try {
    const { business, tokens } = await register({
      businessName: "Cedar Clinic", ownerName: "Phase 6 verification", timezone: "Asia/Kolkata",
      email: randomUUID() + "@example.com", password: randomUUID(),
    });
    const where = { businessId: business.id };
    try {
      const status = await fetch(api + "/voice/status", {
        headers: { Authorization: "Bearer " + tokens.accessToken },
        redirect: "error", signal: AbortSignal.timeout(12000),
      });
      assert.equal(status.status, 200, "Local voice API unavailable or mismatched database");
      const { data } = await status.json();
      for (const key of ["livekit", "livekitAgent", "sipAgent"]) assert.equal(data[key], "ready", key + " unavailable");
      assert.equal(data.ollama.ok, true, "Ollama or configured model unavailable");
      console.log("PASS  Authenticated service checks");
      await exerciseBrowser(browser, tokens.accessToken, where, rooms);
      await exercisePhone(where);
      const calls = await prisma.callSession.findMany({ where });
      assert.deepEqual(calls.map(c => c.metadata.source).sort(), ["dashboard-web-voice", "livekit", "livekit-sip"]);
      assert(calls.every(c => c.status === "COMPLETED" && c.endedAt && c.durationSeconds !== null));
      console.log("PASS  Three completed calls, each on its expected transport");
    } finally {
      await prisma.$transaction([
        prisma.appointment.deleteMany({ where }),
        prisma.customer.deleteMany({ where }),
        prisma.user.deleteMany({ where }),
        prisma.business.delete({ where: { id: business.id } }),
      ]);
      console.log("Removed temporary test business and records.");
    }
  } finally {
    await browser.close();
  }
}

try {
  await verify();
} catch (error) {
  // No response bodies, signed room URLs or credentials in the report.
  console.error("FAIL ", error.message.split("\n")[0].replace(/eyJ\S+/g, "[redacted]"));
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
