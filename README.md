# AI Phone Receptionist

An AI receptionist that answers browser and local SIP calls, looks up business
information and books appointments. Staff can manage customers, calls and
follow-up requests in the dashboard.

This repository contains two applications:

| App | Path | Stack | Dev URL |
| --- | --- | --- | --- |
| Web dashboard | `src/` | Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS 4 | http://localhost:3000 |
| REST API and voice WebSocket | `server/` | Node.js, Express 5, TypeScript, Prisma 7, ws | http://localhost:4000 |

**Phase 6 is complete for local development.** The receptionist supports
[WebSocket and LiveKit browser calls](docs/phase-6c.md) and
[local SIP extensions](docs/phase-6d.md). The [Phase 6 verification guide](docs/phase-6f.md)
covers all three call paths. Public phone numbers and carrier routing are
outside the local setup.

**Next up is Phase 7.** The plan covers Google Calendar integration,
staff notifications and follow-up on human handoff requests.

Each app has its own `package.json` and `node_modules`. For a fresh checkout,
follow the setup below in order. Keep both development servers running.

## Repository structure

```text
ai-phone-receptionist/
├── src/                        # Next.js frontend (dashboard, voice test page)
├── public/                     # Static frontend assets
├── server/                     # Express backend
│   ├── src/
│   │   ├── config/             # Validated env + Prisma client singleton
│   │   ├── controllers/        # Thin HTTP request handlers
│   │   ├── services/           # Business logic (reusable by AI tools)
│   │   ├── voice/              # Shared call logic, WebSocket, LiveKit and SIP workers
│   │   ├── routes/             # Express routers
│   │   ├── middleware/         # Logging, validation, 404, error handler
│   │   ├── utils/              # ApiError, response helpers, logger
│   │   ├── types/              # Global TypeScript declarations
│   │   ├── generated/prisma/   # Prisma Client (generated, not committed)
│   │   ├── app.ts              # Builds the Express app (no listener)
│   │   └── server.ts           # Starts HTTP + DB + graceful shutdown
│   ├── prisma/
│   │   ├── schema.prisma       # Full multi-tenant schema
│   │   ├── migrations/         # Versioned SQL migrations
│   │   └── seed.ts             # Idempotent demo data
│   ├── scripts/                # LiveKit setup, SIP probe and end-to-end verification
│   ├── tests/                  # Vitest + Supertest API tests
│   │   └── integration/        # Tests against the real PostgreSQL
│   ├── prisma.config.ts        # Prisma 7 CLI configuration
│   ├── .env.example
│   └── package.json
├── docs/                       # Setup, verification and recovery guides
├── docker-compose.yml          # PostgreSQL 17, Redis 7, optional LiveKit and SIP
├── .env.example                # Frontend (Next.js) env template
└── README.md
```

## Prerequisites

- Node.js 24
- npm 10+
- Docker Desktop
- PowerShell on Windows
- Python and Ollama for local voice calls
- Google Chrome for the automated Phase 6 check

## 1. Prepare the local environment

Start Docker Desktop first. These commands preserve existing environment files.

```powershell
Set-Location C:\project\ai-phone-receptionist
if (!(Test-Path .env.local)) { Copy-Item .env.example .env.local }
if (!(Test-Path server\.env)) { Copy-Item server\.env.example server\.env }
npm ci
npm --prefix server ci
docker compose up -d
docker compose ps
```

Once PostgreSQL is healthy, apply the checked-in migrations and seed Demo Clinic.
The seed does not create a user. Register through the dashboard for your own workspace.

```powershell
npm --prefix server run db:generate
npm --prefix server run db:migrate:deploy
npm --prefix server run db:seed
```

For voice, start Ollama and install the models and Python packages. The speech
workers may download additional files on first use. If using a virtual environment,
set `PYTHON_BIN` in `server/.env` to its Python executable.

```powershell
ollama pull qwen3.5:2b
python -m pip install faster-whisper kokoro soundfile numpy
```

## 2. Run the frontend and backend

From the repository root:

```powershell
npm run dev      # http://localhost:3000
```

In a second PowerShell terminal, start the API with automatic reload.

```powershell
Set-Location C:\project\ai-phone-receptionist
npm run dev:server
```

Quick verification:

```powershell
curl.exe http://localhost:4000/api/health
curl.exe http://localhost:4000/api/health/ready
```

Expected:

```json
{
  "success": true,
  "message": "AI Receptionist API is running",
  "data": { "status": "ok", "environment": "development", "...": "..." }
}
```

### Backend scripts (`server/`)

| Command | What it does |
| --- | --- |
| `npm run dev` | Runs `tsx watch` for auto-reload development |
| `npm run build` | Compiles TypeScript to `server/dist` |
| `npm start` | Runs the compiled build (`node dist/server.js`) |
| `npm run typecheck` | Type-checks source and tests |
| `npm test` | Runs the Vitest + Supertest suite once |
| `npm run test:watch` | Runs tests in watch mode |
| `npm run test:integration` | Runs PostgreSQL tests and a room isolation test when local LiveKit is configured |
| `npm run livekit:up` | Prepares local credentials and starts LiveKit with Redis |
| `npm run livekit:agent` | Builds and starts the local voice agent in a separate terminal |
| `npm run sip:up` | Starts the local SIP bridge, LiveKit and Redis |
| `npm run sip:route -- biz_demo_receptionist 1001` | Maps extension 1001 to the seeded Demo Clinic |
| `npm run sip:agent` | Builds and starts the phone worker on port 8082 |
| `npm run sip:check -- 1001` | Checks the local extension with a silent test call and verifies greeting audio |
| `npm run verify:phase6` | Tests WebSocket, LiveKit, staff hang-up and SIP on the running Windows stack with temporary data |
| `npm run db:generate` | Regenerates the Prisma Client |
| `npm run db:migrate` | Creates and applies a development migration |
| `npm run db:migrate:deploy` | Applies pending migrations (production) |
| `npm run db:seed` | Inserts/updates the demo business data |
| `npm run db:status` | Shows migration status |
| `npm run db:studio` | Opens Prisma Studio at http://localhost:5555 |

## 3. Local infrastructure (PostgreSQL, Redis, LiveKit and SIP)

`docker-compose.yml` defines the database and cache used by the backend.

```powershell
docker compose up -d      # start PostgreSQL and Redis in the background
docker compose ps         # check their health
# After development, run docker compose down to stop both services.
```

Local development defaults (override with shell variables or a root `.env`):

| Service | Address | Credentials |
| --- | --- | --- |
| PostgreSQL | `localhost:5433` | user `receptionist`, password `receptionist_dev_password`, db `ai_receptionist` |
| Redis | `localhost:6379` | none (local development only) |

For Phase 6A, run `npm --prefix server run livekit:up` from the repository root
before starting the API. See [LiveKit setup and checks](docs/phase-6a.md) for
Windows networking, health checks, shutdown and troubleshooting.

For [Phase 6B](docs/phase-6b.md), start the worker before requesting a room.
Run `npm --prefix server run livekit:agent` from another terminal and leave it
open. Check registration with `Invoke-RestMethod http://127.0.0.1:8081/`.
The [dashboard](docs/phase-6c.md) selects LiveKit when both the local server and
worker are ready. WebSocket works with the worker stopped.

For [local telephone calls](docs/phase-6d.md), use `sip:up` and run the
phone worker. The first upgrade from Phase 6C restarts LiveKit to enable
per-call room creation. Finish any active calls before upgrading.

> **Why 5433 and not 5432?** A native PostgreSQL Windows service commonly owns
> 5432, which would silently intercept connections meant for the container.
> Docker Postgres is therefore published on host port **5433**. Set
> `POSTGRES_PORT` before `docker compose up` to change it, and update
> `DATABASE_URL` in `server/.env` to match.
>
> Do **not** put `PORT` in a root `.env` file: Next.js reads root env files and
> would try to use that port. Frontend settings belong in `.env.local`, backend
> settings in `server/.env`.

## 4. Database (Prisma 7)

Prisma is self-contained in `server/`:

| File | Purpose |
| --- | --- |
| `server/prisma/schema.prisma` | Models, enums, relations, indexes |
| `server/prisma/migrations/` | Versioned SQL, applied in order |
| `server/prisma/seed.ts` | Idempotent demo business, hours, services, FAQs |
| `server/prisma.config.ts` | Schema/migration/seed paths and `DATABASE_URL` |
| `server/src/config/database.ts` | One shared `PrismaClient` with the `pg` driver adapter |

The schema covers: `Business`, `BusinessSettings`, `BusinessHour`, `User`,
`Customer`, `Service`, `Faq`, `Appointment`, `CallSession`,
`ConversationMessage`, `HandoffRequest`, `Notification`,
`CalendarIntegration`, `AuditLog`.

Design guarantees enforced by the database:

- Every tenant-scoped table has a `businessId`; uniqueness is scoped per business.
- Timestamps are `timestamptz` (UTC); each business stores its own `timezone`
  (default `Asia/Kolkata`).
- A PostgreSQL exclusion constraint (`btree_gist`) makes overlapping **active**
  appointments for the same business impossible, even under concurrent requests.
- A check constraint rejects appointments where `endTime <= startTime`.
- Money is stored as integer paise (`priceInPaise`), never floating point.

## Environment variables

Copy `server/.env.example` to `server/.env`. Variables are validated at startup with
Zod — an invalid value stops the server immediately with a clear message.

The frontend will use `.env.local` from Phase 4 onward (template: root
`.env.example`). Only variables prefixed with `NEXT_PUBLIC_` reach the browser.

| Variable | Default | Purpose |
| --- | --- | --- |
| `NODE_ENV` | `development` | `development` / `test` / `production` |
| `PORT` | `4000` | Express API port |
| `HOST` | `0.0.0.0` | Interface to bind |
| `CORS_ORIGINS` | `http://localhost:3000` | Comma-separated allowed browser origins |
| `LOG_LEVEL` | `info` | Pino log level |
| `RATE_LIMIT_WINDOW_MS` | `900000` | Global rate-limit window (15 min) |
| `RATE_LIMIT_MAX` | `300` | Requests per window per IP |
| `TRUST_PROXY` | `false` | Enable only behind a trusted reverse proxy |
| `DATABASE_URL` | local Docker credentials | PostgreSQL connection string (required) |
| `LIVEKIT_URL` | empty | Local setup sets `ws://127.0.0.1:7880` |
| `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET` | empty | Generated by `livekit:up` in the ignored `server/.env` |

Never commit `.env`. `.env.example` is the documented template and is safe to commit.

## API conventions

- REST endpoints live under `/api`. Browser calls use LiveKit or `/ws/voice`.
- Success responses: `{ "success": true, "message": "...", "data": {...}, "meta": {...} }`
- Errors: `{ "success": false, "message": "...", "error": { "code": "...", "details": ... }, "requestId": "..." }`
- Every response includes an `x-request-id` header; include it when reporting an issue.

### Health checks

| Method | Path | Description |
| --- | --- | --- |
| `GET` | `/api/health` | Public liveness probe (no dependencies) |
| `GET` | `/api/health/ready` | Readiness probe: `200` when PostgreSQL is reachable, `503` otherwise |

### Dashboard and voice

| REST path | Purpose |
| --- | --- |
| `/api/auth` | Registration, login, session refresh, logout and current user |
| `/api/business` | Profile, settings, hours, services and FAQs |
| `/api/customers`, `/api/appointments` | Customer records, availability, bookings and cancellations |
| `/api/calls`, `/api/handoffs` | Sessions, transcripts and handoff requests |
| `GET /api/calls?live=true` | Live calls for the signed-in business, with optional channel and search filters |
| `POST /api/calls/:id/end` | Request hang-up for a live call and track completion through the call details |
| `GET /api/dashboard/summary` | Business metrics |
| `GET /api/voice/status` | Authenticated Ollama, LiveKit server, browser worker, phone worker and WebSocket status |
| `GET /api/voice/livekit/health` | Authenticated LiveKit room service check |
| `POST /api/voice/livekit/token` | Creates a private room and returns a five-minute caller token. Requires login. |

## Verify local calls

After the first-time setup, start Docker Desktop and Ollama. From the project
root, start the local services before launching the API.

```powershell
docker compose up -d --wait
npm --prefix server run sip:up
```

Keep each process below running in a separate PowerShell terminal. Skip
processes that are already running with the current configuration.

| Process | Command from the project root |
| --- | --- |
| API | `npm run dev:server` |
| Dashboard | `npm run dev` |
| Browser agent | `npm --prefix server run livekit:agent` |
| Phone agent | `npm --prefix server run sip:agent` |

In another terminal, run the [end-to-end check](docs/phase-6f.md).

```powershell
npm --prefix server run verify:phase6
```

The check uses a temporary business and SIP extension. It verifies a WebSocket
conversation, a LiveKit booking and reconnect while muted, staff hang-up and
a local SIP greeting. A successful run reports three completed calls and
removes the test records. It uses synthetic speech. To check your microphone,
interrupt a reply and then pause. Playback should stop when you speak, and
silence should add no caller messages.

## Manage a call

When upgrading, finish existing calls, run `npm --prefix server run db:migrate:deploy`
and `npm --prefix server run db:generate`, then restart the API and voice workers.
Open [Calls](http://localhost:3000/calls) and select **Live now** to see the
business's current calls. Select a call to follow its transcript or end it.
**Request handoff** creates a pending item in [Handoffs](http://localhost:3000/handoffs)
for staff follow-up. The call stays connected to the AI and audio does not
transfer to a staff member. See the [Phase 6E guide](docs/phase-6e.md) for
recovery after a worker stops.

## Try a browser call

1. Open [the dashboard](http://localhost:3000) and register or sign in. Use
   `localhost` consistently for cookie authentication. Check the business hours,
   timezone and FAQs in Settings.
2. Open **Receptionist** and choose a mode before selecting **Start call**.
   With [**LiveKit**](docs/phase-6c.md), allow microphone access, wait for the
   greeting and ask about opening hours. With **WebSocket**, type a question
   or try **Speak** and **Stop & send**.
3. In a test workspace, ask for availability on a future open day. Choose an
   offered time and provide a test name and phone number. This creates real
   records. The booking flow checks availability and saves the appointment
   before confirming it. Name a configured service to use its duration. Without a service, the business default applies.
4. End the call. Check **Customers**, **Appointments** and the **Calls**
   transcript. Cancel the test appointment from the dashboard when finished.

Calls persist across dashboard navigation. Refreshing the tab closes the call.
If speech fails, check the agent and API terminals. To type, end the LiveKit
call and start a WebSocket call.
The default models are `qwen3.5:2b`, `small.en` and voice `af_heart`. Override
them with `OLLAMA_MODEL`, `WHISPER_MODEL` and `KOKORO_VOICE` in `server/.env`.

### Hands-free calls (Phase 5B)

Run `npm ci` after pulling the changes. The dev and build scripts copy Silero v5,
its audio worklet and ONNX Runtime from npm into `public/voice-assets/`.
These generated files are ignored by Git. No external inference service is needed.

During a WebSocket call, select **Enable hands-free** and allow microphone access. Speak,
pause briefly to submit, and speak again to interrupt playback. Use headphones
to limit echo. The mic stays active while navigating the dashboard. Select
**Stop hands-free** or **End call** to release it. At 60 seconds of continuous
speech the current turn is submitted and hands-free switches off.

For an accuracy check, select **Keep the latest hands-free clip in this tab
for review** before speaking. Select **Stop hands-free** to play back the
last submitted clip, including one rejected by the speech filter. Uncheck
the option or end the call to discard it. Review is off by default.

Try “Book a General Consultation next Monday” with a matching active service.
To change a booking made during this call, say “Reschedule to 11 am” or
“Cancel my appointment”. Review the date and time and say “yes” to apply
the change. Only a single active booking from this call is eligible.
Other requests create a handoff for staff verification.

### Availability follow-ups (Phase 5B.2)

Ask for an appointment on a closed day. The receptionist checks up to seven
days ahead within the booking window and offers the first date with openings.
“Available or not?” refreshes the date just offered. “Check another day”
starts from the following date. “Is 11 am available?” checks the exact time
and asks whether you want to book it. You can see each lookup in **Calls**
as a system action in the transcript.

See the [Phase 5B test report](docs/phase-5b.md) for the PowerShell verification commands and measured latency.

## Roadmap

| Phase | Scope | Status |
| --- | --- | --- |
| 1 | Backend foundation (Express, TypeScript, config, logging, errors, health) | ✅ Complete |
| 2 | PostgreSQL + Prisma schema and migrations | ✅ Complete |
| 3 | Tenant-scoped REST APIs, availability, booking and handoffs | ✅ Complete |
| 4 | Dashboard connected to the API | ✅ Complete |
| 5 | Browser WebSocket calls, local speech, booking and transcripts | ✅ Complete |
| [5B](docs/phase-5b.md) | Hands-free turns, streaming, interruptions, recovery and voice appointment changes | Implemented |
| [6A](docs/phase-6a.md) | Local LiveKit server, Redis, authenticated rooms and health checks | ✅ Complete |
| [6B](docs/phase-6b.md) | LiveKit voice agent, server-side speech detection, local AI, interruptions and booking | ✅ Complete |
| [6C](docs/phase-6c.md) | LiveKit dashboard calls, microphone controls, transcript and reconnect | ✅ Complete |
| [6D](docs/phase-6d.md) | Inbound local SIP, per-business extensions, two-way phone audio and call history | ✅ Complete |
| [6E](docs/phase-6e.md) | Live calls, transcripts, handoff requests, remote hang-up and call history | ✅ Complete |
| [6F](docs/phase-6f.md) | Local end-to-end verification, connection recovery and abandoned call cleanup | ✅ Complete |
| 7 | Google Calendar, notifications and human handoff workflow | Planned |
| 8 | Full testing, security hardening and deployment | Planned |
