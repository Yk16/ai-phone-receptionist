# Phase 6A · Local LiveKit rooms

Phase 6A lets a signed-in dashboard user request a private room on the
self-hosted LiveKit server. The [Phase 6B worker](phase-6b.md) joins these rooms
for [Phase 6C dashboard calls](phase-6c.md). The WebSocket option uses `/ws/voice`.
This setup needs no cloud account or phone number.

## Start on Windows

Complete the [project setup](../README.md#1-prepare-the-local-environment)
and start Docker Desktop. On a checkout upgraded from Phase 5, install the
new backend dependency with `npm --prefix server ci` before starting the API.

```powershell
Set-Location C:\project\ai-phone-receptionist
docker compose up -d --wait
npm --prefix server run livekit:up
docker compose --profile livekit ps
npm --prefix server run dev
```

`livekit:up` fills blank LiveKit entries in the ignored `server/.env` and
starts the optional Compose service. It preserves existing credentials and
refuses partial or non-local settings. Restart a running API after the first
setup. Use `npm --prefix server run livekit:setup` for credentials alone.
Keep the secret out of browser variables, screenshots and logs.

| Connection | Local address | Purpose |
| --- | --- | --- |
| LiveKit API and signaling | `127.0.0.1:7880` TCP | Room creation, health checks and browser signaling |
| WebRTC media | Private WSL host address, UDP 7882 and TCP 7881 | Audio and TCP fallback |
| Redis | `redis:6379` inside Docker, `127.0.0.1:6379` on Windows | LiveKit room coordination |

The start script selects the WSL virtual adapter when present and falls back
to loopback. Run it again if WSL changes address after a restart. An explicit
`$env:LIVEKIT_RTC_IP` overrides detection. Choose a private host interface
reachable from the browser. For background, see the
[LiveKit port guide](https://docs.livekit.io/transport/self-hosting/ports-firewall/).

## API behavior

Use an existing dashboard login cookie or bearer access token. The router
checks the active user and their business for every request.

| Endpoint | Result |
| --- | --- |
| `GET /api/voice/status` | Existing WebSocket mode and a LiveKit state of `disabled`, `ready` or `unavailable` |
| `GET /api/voice/livekit/health` | 200 after an authenticated room-service probe, otherwise 503 |
| `POST /api/voice/livekit/token` | 201 with `url`, `roomName`, `identity`, `token` and `expiresInSeconds` under `data` |

Send an empty body or `{}` and no query parameters. Each request creates a
fresh room for the authenticated business, with space for a caller and one
agent. A [LiveKit join token](https://docs.livekit.io/frontends/reference/tokens-grants/)
allows that caller to listen and publish microphone audio in that room.
It grants no room administration, data publishing or camera access.
The five-minute lifetime applies to joining. An unused room closes after five
minutes and an occupied room is configured to close 20 seconds after its
last participant leaves. Requesting access alone creates no database call record.

## Verify

In another PowerShell window, run the following from the project root.

```powershell
Invoke-RestMethod http://127.0.0.1:7880/
docker compose exec -T redis redis-cli ping
npm --prefix server run typecheck
npm --prefix server test
npm --prefix server run test:integration
npm --prefix server run build
```

The first two checks should return `OK` and `PONG`. The room integration
test runs only with `LIVEKIT_URL=ws://127.0.0.1:7880`. It creates two temporary
businesses, verifies the signed grants and room isolation, rejects caller
overrides, then removes the test rooms and businesses. Keep LiveKit running
for this suite when configured locally.

The HTTP probe checks signaling and credentials. Verify media separately.
In the Windows smoke test, headless Chrome loaded the project's localhost
origin, joined with the API token and published a simulated microphone.
The infrastructure-only test reported one participant and one audio track.
With the Phase 6B worker running, expect a second participant for the agent.

## Stop or troubleshoot

```powershell
docker compose --profile livekit stop livekit
```

When stopped, the LiveKit endpoints return 503 while the WebSocket receptionist
remains available. To disable LiveKit entirely, leave all three `LIVEKIT_*`
entries in `server/.env` blank and restart the API.

- **Port 6379 still in use during a Docker upgrade** — wait for Docker to release
  the previous binding and rerun `npm --prefix server run livekit:up`.
- **Healthy container but 503 from the API** — check that the API and Compose
  use the same credentials. Rerun `livekit:up` and restart the API.
- **Browser connects to signaling but media fails** — check the address printed
  by `livekit:up` against `docker compose --profile livekit ps`. On Windows,
  Chrome may fail to connect to a Docker media address of `127.0.0.1`.
