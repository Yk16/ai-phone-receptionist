import { randomBytes } from "node:crypto";
import { execFileSync } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import { networkInterfaces } from "node:os";
import { parse } from "dotenv";

// Use the API's settings for Docker. Never rotate existing credentials
// on a repeated setup or silently mix a remote URL with local credentials.
const path = new URL("../.env", import.meta.url);
const source = await readFile(path, "utf8");
const current = parse(source);
const local = {
  LIVEKIT_URL: "ws://127.0.0.1:7880",
  LIVEKIT_API_KEY: "LK" + randomBytes(12).toString("hex"),
  LIVEKIT_API_SECRET: randomBytes(32).toString("hex"),
};
const keys = Object.keys(local);
const configured = keys.filter(key => current[key]?.trim());
if (configured.length) {
  if (configured.length !== keys.length || current.LIVEKIT_URL !== local.LIVEKIT_URL ||
      current.LIVEKIT_API_SECRET.length < 32) {
    throw new Error("Existing LiveKit settings are partial or non-local. Review server/.env. No changes made.");
  }
  console.log("Keeping the existing local LiveKit settings.");
} else {
  const newline = source.includes("\r\n") ? "\r\n" : "\n";
  let updated = source;
  for (const key of keys) {
    const line = key + "=" + local[key];
    const placeholder = new RegExp("^[ \\t]*(?:export[ \\t]+)?" + key + "[ \\t]*=[^\\r\\n]*", "gm");
    if (key in current) updated = updated.replace(placeholder, line);
    else updated += (updated.endsWith("\n") ? "" : newline) + line + newline;
  }
  const result = parse(updated);
  if (keys.some(key => result[key] !== local[key])) throw new Error("Check LiveKit placeholders in server/.env.");
  await writeFile(path, updated, "utf8");
  console.log("Configured local LiveKit in server/.env. Restart the API if already running.");
}

if (process.argv.includes("--start")) {
  // Windows Chrome cannot reliably reach Docker ICE candidates on loopback.
  // WSL's private host address can change on reboot. Never auto-select Wi-Fi.
  const wsl = Object.entries(networkInterfaces()).find(([name]) => name.startsWith("vEthernet (WSL"));
  const address = wsl?.[1]?.find(item => item.family === "IPv4")?.address;
  const rtcIP = process.env.LIVEKIT_RTC_IP || address || "127.0.0.1";
  const settings = parse(await readFile(path, "utf8"));
  console.log("Local LiveKit media address:", rtcIP);
  const service = process.argv.includes("--sip") ? "sip" : "livekit";
  execFileSync("docker", ["compose", "--profile", "livekit", "up", "-d", "--wait", "--wait-timeout", "40", service], {
    cwd: new URL("../../", import.meta.url),
    windowsHide: true,
    stdio: "inherit",
    env: {
      ...process.env,
      LIVEKIT_RTC_IP: rtcIP,
      LIVEKIT_API_KEY: settings.LIVEKIT_API_KEY,
      LIVEKIT_API_SECRET: settings.LIVEKIT_API_SECRET,
    },
  });
}
