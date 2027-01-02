# Phase 6B · Local LiveKit receptionist

The worker joins rooms created by the authenticated voice API. It receives a
microphone track and publishes speech. LiveKit carries the audio. Silero,
Faster-Whisper, Ollama and Kokoro run on the local machine.

Use the [Phase 6C dashboard](phase-6c.md) to talk to this worker. The Phase 5
WebSocket connection remains available. [Phase 6D](phase-6d.md) adds a
separate worker for local SIP calls.

## Start on Windows

Complete the [project setup](../README.md#1-prepare-the-local-environment)
and [LiveKit setup](phase-6a.md). Use Node 24 on Windows x64 and start Docker
Desktop and Ollama. Install the updated backend dependencies once with the
API and worker stopped.

```powershell
Set-Location C:\project\ai-phone-receptionist
npm --prefix server ci
npm --prefix server run db:generate
docker compose up -d --wait
npm --prefix server run livekit:up
npm --prefix server run dev
```

In a second PowerShell terminal, start one worker and keep it running.
If the speech models and voice files have already been downloaded, the
optional offline setting avoids network checks while warming the models.
Omit that line on a first run that needs to download them.

```powershell
Set-Location C:\project\ai-phone-receptionist
$env:HF_HUB_OFFLINE = "1"
npm --prefix server run livekit:agent
```

Use Ctrl+C in the worker terminal to stop it. The command compiles the server
and starts the compiled agent. Restart the worker after editing the voice code.
The worker keeps one idle job process warm. Each active job also runs its own
Python speech processes, so simultaneous calls use additional memory.

## Check the stack

```powershell
Set-Location C:\project\ai-phone-receptionist
Invoke-RestMethod http://127.0.0.1:7880/
Invoke-RestMethod http://127.0.0.1:8081/
Invoke-RestMethod http://127.0.0.1:11434/api/tags
npm --prefix server run typecheck
npm --prefix server test
npm --prefix server run test:integration
npm --prefix server run build
npm run test:voice
python -B server/tests/test_stt.py
```

Port 7880 checks LiveKit Server. Port 8081 checks the agent's registration.
Both should return `OK`. Model loading can continue after registration.
The Ollama list should contain the configured model from `server/.env`.
If port 8081 is already in use, check the running worker before starting a second one.

## Call flow

1. Start the worker before requesting a new room. An authenticated client
   posts an empty body to `/api/voice/livekit/token`. Use the returned URL
   and token with the LiveKit client. Keep the token out of logs.
2. The backend requests [explicit dispatch](https://docs.livekit.io/agents/server/agent-dispatch/)
   of `local-receptionist`. The worker checks the room and business, waits for
   the expected caller and verifies the user's active business membership.
   Unused rooms create no database call. The worker stops waiting after five minutes.
3. The client subscribes to the remote audio track, attaches it for playback
   and publishes one microphone track. The agent sends reliable JSON events on
   the `receptionist` topic to that caller only. These include `ready`,
   `assistant_text`, `user_text`, `status`, `interrupted`, `error` and `ended`.
4. Server-side Silero processes 16 kHz mono audio. It requires 160 ms of
   speech, retains 320 ms of leading audio, and ends a turn after 650 ms of
   silence. New speech clears queued playback and invalidates unfinished
   synthesis. Muting discards the partial turn. Speech over 60 seconds is
   rejected so a partial request cannot trigger a booking.
5. Both transports use the same session logic for speech filtering,
   conversation history, business context, availability, bookings, changes
   and handoffs. Kokoro output is published in 10 ms frames at 24 kHz.
6. The room name identifies a browser call with `metadata.source = livekit`.
   A disconnect closes the call, releases its audio and stops its speech
   processes. The Calls dashboard can display the saved transcript.

## Windows verification

The local Chrome checks used a synthetic microphone and disposable businesses.
They covered receiving the greeting, interrupting playback, booking next Monday
at noon under `test 001`, hearing confirmation, and checking one confirmed
appointment and a completed call in PostgreSQL. A separate call covered silence,
mute and unmute, the configured business name, and an Ollama reply.

The automated backend suite checks dispatch scope, caller ownership, audio
format, interruption, transcript filtering and appointment persistence.
The Chrome checks are separate from that suite. A physical microphone,
room echo and carrier audio still need testing on the target devices.
