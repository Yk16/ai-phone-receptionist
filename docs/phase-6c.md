# Phase 6C · Dashboard voice calls

Open [Receptionist](http://localhost:3000/receptionist) after signing in. The
page selects **LiveKit** when the local server and agent checks both pass.
Choose **WebSocket** for typing, recording a single question or reviewing a
hands-free clip. End the current call before switching modes. A new call
starts a separate conversation.

## Run locally on Windows

Complete the [project setup](../README.md#1-prepare-the-local-environment)
and [voice agent setup](phase-6b.md) once. Start Docker Desktop and Ollama.
For an existing installation use the following three PowerShell terminals.
Skip processes that are already running.

**Terminal 1** starts the database, Redis, LiveKit and the API. Start LiveKit
first so that the API reads its settings from `server/.env`.

```powershell
Set-Location C:\project\ai-phone-receptionist
docker compose up -d --wait
npm --prefix server run livekit:up
npm run dev:server
```

**Terminal 2** starts the receptionist. Leave this running during calls.

```powershell
Set-Location C:\project\ai-phone-receptionist
npm --prefix server run livekit:agent
```

**Terminal 3** starts the dashboard.

```powershell
Set-Location C:\project\ai-phone-receptionist
npm run dev
```

Use `localhost` for the dashboard and sign in with the same browser tab.
Use Ctrl+C in each terminal to stop its process. See the
[LiveKit guide](phase-6a.md) for Docker shutdown and Windows media networking.

## Verify a call

1. Open **Receptionist**. Check **Voice services** and refresh after starting
   the worker. Select **LiveKit → Start call**. Allow microphone access.
   The dashboard asks for the mic before requesting a private room. Cancelling
   the permission prompt or denying access avoids starting a room.
2. Wait for the greeting. The clock starts when the receptionist connects.
   Ask “What is the name of your business?” Watch for the speaking and
   listening indicators, then look for both sides of the conversation in
   the transcript. The agent posts each turn after processing it.
3. Select **Mute** and speak. Your words should stay out of the transcript.
   Navigate to **Appointments**. Use the call bar to unmute or hang up.
   **Return to call** brings back the conversation. Refreshing the whole
   browser tab, leaving the dashboard or signing out ends the call.
4. In a test business, request a future open slot. Give a test name and phone
   number when prompted. Wait for confirmation, then select **End call**.
   Check that the microphone turns off and the timer stops. Check **Calls**
   for the transcript and **Appointments** for a single booking. Cancel the
   test appointment afterwards. A booking writes to the actual database.
5. Select **WebSocket → Start call** and type a question. The [Phase 5
   controls](phase-5b.md) remain available even with LiveKit stopped.

## Connection and audio problems

- **Browser agent offline** means the API could not confirm the named worker
  on port 8081. Check `Invoke-RestMethod http://127.0.0.1:8081/` and restart
  the agent if required. A remote LiveKit server shows **Unknown** for the
  local agent check and allows manual selection of LiveKit. **Phone agent**
  checks a separate SIP worker on port 8082. It can be offline during browser calls.
- **Ready** confirms registration at the last check. The worker can still
  be busy when the room opens. If no agent joins within 15 seconds after mic
  publication, the dashboard disconnects and releases the mic. A joined
  agent has up to 30 seconds to start. Check the agent terminal, retry, or
  use WebSocket.
- **Enable audio** resumes playback if the browser blocks the greeting.
  Use headphones to reduce echo. If the transcript moves without sound,
  check the output device and [Windows media settings](phase-6a.md).
- **Reconnecting** means LiveKit is attempting to resume the existing room.
  The controls keep the mute setting and the transcript stays visible.
  If recovery fails or exceeds 30 seconds, start a fresh call. Check the
  appointments list before repeating a booking request.

## Implementation and checks

The authenticated API issues one short-lived microphone grant. The browser
publishes audio over WebRTC and attaches the receptionist's remote audio
track. It accepts transcript and status events from the receptionist on the
`receptionist` topic. The agent runs speech detection, transcription, booking
and synthesis using the [shared voice session](phase-6b.md).

Run from the repository root with the local services available.

```powershell
npm run test:voice
python -B server/tests/test_stt.py
npm --prefix server test
npm --prefix server run test:integration
npm run lint
npm run build
```

The separate Chrome verification used a synthetic microphone and temporary
businesses. It covered a booking, blocked playback, mute across navigation,
reconnection after a signaling drop, permission denial, cancellation,
WebSocket controls and microphone cleanup. Physical microphone quality and
room echo still need a listening check on the target machine.
