# Phase 6D · Local inbound SIP calls

Use a SIP softphone on this Windows machine to call a business extension.
The bridge translates telephone audio into LiveKit tracks. The phone worker
uses the same speech recognition, business settings and booking logic as
the [browser receptionist](phase-6c.md). No carrier account is required.
An ordinary mobile or landline call requires a public number and carrier
connection, which this setup does not provision.

## Start on Windows

Complete the [local setup](../README.md#1-prepare-the-local-environment)
and [speech model setup](phase-6b.md) first. Start Docker Desktop and
Ollama. Finish any active calls before the first upgrade from Phase 6C.
The upgrade restarts LiveKit so that the SIP bridge can create a separate
room for each call.

Run in PowerShell from the repository root. The example assumes the seeded
Demo Clinic exists. For an existing installation, skip services already running.

```powershell
Set-Location C:\project\ai-phone-receptionist
docker compose up -d --wait
npm --prefix server run sip:up
npm --prefix server run sip:route -- biz_demo_receptionist 1001
npm --prefix server run sip:agent
```

Leave the phone worker running. It registers as `local-phone-receptionist`
on port 8082. The browser worker runs independently on 8081. Each worker
keeps a speech process ready and additional calls use additional memory.

In a second terminal, check the worker and dial the local extension.

```powershell
Set-Location C:\project\ai-phone-receptionist
Invoke-RestMethod http://127.0.0.1:8082/
npm --prefix server run sip:check -- 1001
```

Expect `OK`, `Received greeting audio over RTP` and `Hang-up acknowledged`.
The check runs on Docker Desktop, sends silence and looks for audio on the
return path. It saves a short **Phone** call in the selected business.
It makes no booking. To inspect the transcript, start the API and dashboard
in separate terminals with `npm run dev:server` and `npm run dev`. Sign in to
the matching business, open [Calls](http://localhost:3000/calls) and filter
by **Phone**.

## Talk to the receptionist

1. Use a SIP client with direct IP dialing and a local listening port other
   than 5060. Select UDP and G.711 µ-law (PCMU, 8 kHz). No registration is
   required. Dial `sip:1001@127.0.0.1:5060`.
2. If the call connects without sound, check which address the softphone
   advertises for RTP in its SDP. Loopback inside Docker points to the
   container. For a client with an advertised media address setting, use
   the IPv4 address returned by the following command. Keep the destination
   at `127.0.0.1`.

   ```powershell
   docker compose exec -T redis getent ahostsv4 host.docker.internal
   ```

3. Ask the business name and request a future open slot. Give a test name
   and phone number when asked. A confirmation writes a real appointment.
   Hang up and check **Calls** and **Appointments**. Cancel any test booking
   when finished.

## Route another business

Run `npm --prefix server run sip:route -- <business-id> <extension>` with
the actual ID and an unused 3–8 digit extension starting with 1–9.
The command checks the business in PostgreSQL and configures the local
LiveKit server. Repeating the same mapping is safe. Conflicting trunks or
rules fail without reassigning a number. The mapping persists in Redis.

Each [inbound trunk](https://docs.livekit.io/telephony/accepting-calls/inbound-trunk/)
matches one extension. An [individual dispatch rule](https://docs.livekit.io/sip/dispatch-rule/)
invites the named phone worker into a fresh room. The worker checks the
[SIP participant kind and trunk](https://docs.livekit.io/reference/telephony/sip-participant/)
against the server-side route. The route supplies the business ID.
The worker asks for booking details instead of trusting caller ID.
The saved call has channel `PHONE`, source `livekit-sip`, extension and trunk ID.

## Stop or troubleshoot

- Use Ctrl+C in the phone worker terminal and run
  `docker compose --profile livekit --profile sip stop sip` to stop the
  bridge independently. Run `sip:up` and `sip:agent` again to resume.
- For a rejected call, verify the extension, run `sip:up` and check
  `docker compose --profile livekit --profile sip ps`. If the SIP log
  reports a missing room, confirm LiveKit picked up `room.auto_create`.
- If the call rings but the agent stays silent, check port 8082, the worker
  terminal, Docker media connectivity and local Kokoro assets.
- The published SIP ports are TCP/UDP 5060 and UDP 24000–24019 for RTP,
  all bound to loopback. This local development bridge accepts direct calls
  without authentication. Keep these ports private. SIP logs can contain
  caller details. Redact them before sharing.

## Verification

The Windows end-to-end check used a temporary business, a separate extension
and synthesized 8 kHz PCMU audio. It dialed through the SIP bridge, received
the greeting, requested a slot, supplied the caller's name and phone number
and received confirmation audio. PostgreSQL showed one confirmed appointment
and a completed Phone call after hang-up. The temporary route and business
were removed. The automated backend tests also cover route conflicts,
separation of browser and phone dispatches, and phone call persistence.
Physical handsets, third-party softphone settings and carrier audio remain
untested.
