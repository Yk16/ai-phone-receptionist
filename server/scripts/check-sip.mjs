// A loopback-only SIP/PCMU probe for Docker Desktop. This creates one real
// Phone call in the selected workspace, sends silence and waits for speech.
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createSocket } from "node:dgram";
import { once } from "node:events";
import { isIPv4 } from "node:net";
import { setTimeout as wait } from "node:timers/promises";

const extension = process.argv[2];
if (!extension || !/^[1-9]\d{2,7}$/.test(extension)) {
  throw new Error("Usage: npm --prefix server run sip:check -- <extension>");
}
const host = "127.0.0.1";
// The bridge needs Docker's address for the host in the SDP return path.
const address = execFileSync("docker", [
  "compose", "exec", "-T", "redis", "getent", "ahostsv4", "host.docker.internal",
], { cwd: new URL("../../", import.meta.url), encoding: "utf8", windowsHide: true }).trim().split(/\s+/)[0];
if (!isIPv4(address)) throw new Error("Docker Desktop could not resolve host.docker.internal.");

const sip = createSocket("udp4");
const rtp = createSocket("udp4");
const id = randomUUID();
const uri = "sip:" + extension + "@" + host + ":5060";
let to = "<" + uri + ">";
let target = uri;
let mediaPort;
let audioFrames = 0;
let failure;
let timer;
let answered = false;
let hungUp = false;

function send(method, body = "") {
  const contact = "sip:5550123@" + address + ":" + sip.address().port;
  const headers = [
    method + " " + target + " SIP/2.0",
    "Via: SIP/2.0/UDP " + address + ":" + sip.address().port + ";rport;branch=z9hG4bK" + randomUUID(),
    "From: <sip:5550123@" + address + ">;tag=" + id,
    "To: " + to,
    "Call-ID: " + id,
    "CSeq: " + (method === "BYE" ? 2 : 1) + " " + method,
    "Contact: <" + contact + ">",
    "Max-Forwards: 70",
  ];
  if (body) headers.push("Content-Type: application/sdp");
  sip.send([...headers, "Content-Length: " + body.length, "", body].join("\r\n"), 5060, host);
}

sip.on("message", (packet, remote) => {
  const reply = packet.toString();
  if (remote.address !== host || remote.port !== 5060 || !reply.includes(id)) return;
  if (/^SIP\/2.0 [3456]/.test(reply)) {
    failure = "SIP rejected the call with status " + reply.slice(8, 11);
    return;
  }
  if (!reply.startsWith("SIP/2.0 200")) return;
  if (/^CSeq: 2 BYE/im.test(reply)) {
    hungUp = true;
    return;
  }
  if (!/^CSeq: 1 INVITE/im.test(reply)) return;
  to = reply.match(/^To:\s*(.+)/im)?.[1]?.trim() ?? to;
  target = reply.match(/^Contact:\s*<([^>]+)/im)?.[1] ?? uri;
  send("ACK");
  answered = true;
  const port = Number(reply.match(/^m=audio (\d+) RTP\/AVP 0\b/im)?.[1]);
  if (!(port >= 24000 && port <= 24019)) failure = "Unexpected local RTP port or codec.";
  else mediaPort = port;
});

rtp.on("message", packet => {
  if (!answered || packet[0] >> 6 !== 2 || (packet[1] & 127) !== 0) return;
  // Ignore silence and very quiet samples in G.711 mu-law.
  if (packet.subarray(12).some(sample => (sample & 127) < 90)) audioFrames++;
});

try {
  for (const socket of [sip, rtp]) {
    socket.bind(0, host);
    await once(socket, "listening");
  }
  console.log("Calling %s locally. A Phone entry will appear in Calls.", uri);
  send("INVITE", [
    "v=0", "o=probe 1 1 IN IP4 " + address, "s=probe", "c=IN IP4 " + address,
    "t=0 0", "m=audio " + rtp.address().port + " RTP/AVP 0", "a=rtpmap:0 PCMU/8000",
    "a=sendrecv", "a=ptime:20", "",
  ].join("\r\n"));
  let sequence = 0;
  timer = setInterval(() => {
    if (!mediaPort) return;
    const packet = Buffer.alloc(172, 255);
    packet[0] = 128;
    packet[1] = 0;
    packet.writeUInt16BE(sequence, 2);
    packet.writeUInt32BE(sequence++ * 160, 4);
    packet.writeUInt32BE(12345, 8);
    rtp.send(packet, mediaPort, host);
  }, 20);
  const deadline = Date.now() + 35_000;
  while (!failure && audioFrames < 20 && Date.now() < deadline) await wait(100);
  if (failure) throw new Error(failure);
  if (!answered) throw new Error("No SIP answer. Check sip:up and the extension.");
  if (audioFrames < 20) throw new Error("No greeting audio. Check sip:agent, Kokoro and Docker Desktop.");
  console.log("Received greeting audio over RTP.");
} finally {
  clearInterval(timer);
  if (answered) {
    send("BYE");
    for (let i = 0; !hungUp && i < 25; i++) await wait(100);
  }
  sip.close();
  rtp.close();
}
if (!hungUp) throw new Error("The bridge did not acknowledge hang-up.");
console.log("Hang-up acknowledged.");
