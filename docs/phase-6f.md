# Phase 6F · Local verification and recovery

The command below checks the running receptionist with a temporary business.
It exercises real service connections, local speech models, Chrome and
PostgreSQL. No carrier, public phone number or paid provider is required.

## Run the end-to-end check

Use Windows 11, Node 24, Windows PowerShell with System.Speech, Google Chrome,
Docker Desktop and Ollama. Install the updated server dependencies once with
the API and workers stopped. The `playwright-core` development dependency
uses the installed Chrome browser. It does not install a second browser.

```powershell
Set-Location C:\project\ai-phone-receptionist
npm --prefix server ci
docker compose up -d --wait
npm --prefix server run db:migrate:deploy
npm --prefix server run db:generate
npm --prefix server run sip:up
```

Complete the [speech setup](phase-6b.md) first. Start the services below in
separate PowerShell terminals from the repository root. Skip existing
processes if they're already running the latest build.

| Process | Command |
| --- | --- |
| API | `npm run dev:server` |
| Dashboard | `npm run dev` |
| Browser agent | `npm --prefix server run livekit:agent` |
| Phone agent | `npm --prefix server run sip:agent` |

Run the check in a separate terminal. Keep the machine awake. Avoid running
the production build at the same time as the speech tests.

```powershell
Set-Location C:\project\ai-phone-receptionist
npm --prefix server run verify:phase6
```

The check expects the dashboard at `http://localhost:3000`, API at
`http://localhost:4000`, LiveKit at `ws://127.0.0.1:7880` and a local
development database. It refuses production mode. It creates a temporary
business called Cedar Clinic with a random account and a random local SIP
extension. It removes the test route and database records on normal exit
and handled test failures. An abrupt process kill can interrupt cleanup.

## What a passing run verifies

1. The authenticated API reports the configured Ollama model, LiveKit
   server, browser agent and phone agent ready.
2. A WebSocket browser call answers a business question and ends cleanly.
3. Chrome joins LiveKit and receives audio. The test breaks the signaling
   connection while muted, waits for reconnection and checks the microphone
   is still off. It then unmutes, speaks a booking request and supplies
   “test 001” with a phone number. The check verifies the name ignoring
   spaces and hyphens, all ten phone digits, and one confirmed appointment.
4. A second Chrome tab sees the confirmation in the live transcript and
   ends the call. The test checks for microphone and playback cleanup.
5. A local SIP caller receives greeting audio and a hang-up acknowledgment.
   The final check requires three completed sessions, one per transport.

The SIP probe sends silence. The separate [Phase 6D test](phase-6d.md)
exercised two-way telephone speech and booking. This check uses synthetic
microphone input and does not evaluate the room acoustics, a physical
handset or a public telephone network.

## Recovery and troubleshooting

- **Voice services** shows the browser worker on port 8081 and the phone
  worker on 8082 independently. A worker check verifies the named agent's
  local registration. The end-to-end test verifies actual call delivery.
  Browser-only use can leave the phone worker off.
- The local workers retry registration up to 60 times after a connection
  failure, with an SDK backoff capped at ten seconds. If a worker remains
  offline, check Docker Desktop, LiveKit and that worker's terminal. Restart
  the affected worker after the underlying service is available.
- LiveKit [uses reported load when selecting a worker](https://github.com/livekit/livekit/blob/v1.14.1/pkg/service/agenthandler.go#L419-L433).
  On a local server, each idle worker advertises capacity for its first
  call even while the other one is synthesizing speech. Once it has an
  active job it uses the SDK's CPU load calculation. Extra simultaneous
  calls still require sufficient memory and CPU.
- WebSocket clients acknowledge protocol pings without speaking. The API
  pings every 20 seconds and terminates an unresponsive connection after two
  unanswered probes. It marks that call **Abandoned** with the reason
  **Connection lost**. Normal shutdown finalizes connected voice sessions.
  [Worker check-ins](phase-6e.md) handle a separate failure case where a
  worker process exits without finalizing a call.

## Regression checks

On Windows, two consecutive runs of the final end-to-end check passed.
A separate isolated test cut the connection of a temporary worker for
four seconds. It registered again after about six seconds. This exercises
a short network interruption. Full computer sleep and recovery were
not reproduced under controlled conditions.

Run these after the end-to-end check, from the repository root.

```powershell
npm --prefix server test
npm --prefix server run test:integration
npm run test:voice
python -B server/tests/test_stt.py
npm run lint
npm run build
```

For a manual audio check, use headphones and a real microphone in
[Receptionist](http://localhost:3000/receptionist). Speak over a reply,
then pause in silence. Verify that playback stops on interruption and that
silence adds no extra caller messages. To test a physical SIP client, use
the [softphone instructions](phase-6d.md).
