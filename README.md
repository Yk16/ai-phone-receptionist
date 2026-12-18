# AI Phone Receptionist

An AI-powered virtual receptionist for a business: browser-based voice conversations,
customer and appointment management, human handoff, and an admin dashboard.

This repository contains two applications:

| App | Path | Stack | Dev URL |
| --- | --- | --- | --- |
| Web dashboard | `src/` | Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS 4 | http://localhost:3000 |
| REST API | `server/` | Node.js, Express 5, TypeScript, Zod, Pino | http://localhost:4000 |

Each app has its own `package.json` and `node_modules`, so backend tooling can never
break the Next.js build (and vice versa).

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
│   ├── tests/                  # Vitest + Supertest API tests
│   │   └── integration/        # Tests against the real PostgreSQL
│   ├── prisma.config.ts        # Prisma 7 CLI configuration
│   ├── .env.example
│   └── package.json
├── docker-compose.yml          # PostgreSQL 17 + Redis 7 for local development
├── .env.example                # Frontend (Next.js) env template
└── README.md
```

## Prerequisites

- Node.js 20.11+ (developed on Node 24)
- npm 10+
- Docker Desktop
- PowerShell on Windows

## 1. Run the frontend

From the repository root:

```powershell
npm install      
npm run dev      # http://localhost:3000
```

## 2. Run the backend

```powershell
cd server
Copy-Item .env.example .env   # first time only
npm install
npm run dev                   # http://localhost:4000, auto-restarts on save
```

Or from the repository root, without changing directory:

```powershell
npm run dev:server
```

Quick verification:

```powershell
curl.exe http://localhost:4000/api/health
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
| `npm run test:integration` | Runs tests against the real PostgreSQL container |
| `npm run db:generate` | Regenerates the Prisma Client |
| `npm run db:migrate` | Creates and applies a development migration |
| `npm run db:migrate:deploy` | Applies pending migrations (production) |
| `npm run db:seed` | Inserts/updates the demo business data |
| `npm run db:status` | Shows migration status |
| `npm run db:studio` | Opens Prisma Studio at http://localhost:5555 |

## 3. Local infrastructure (PostgreSQL + Redis)

`docker-compose.yml` defines the database and cache used by the backend.

```powershell
docker compose up -d      # start PostgreSQL and Redis in the background
docker compose ps         # check their health
docker compose down       # stop them (named volumes keep the data)
```

Local development defaults (override with shell variables or a root `.env`):

| Service | Address | Credentials |
| --- | --- | --- |
| PostgreSQL | `localhost:5433` | user `receptionist`, password `receptionist_dev_password`, db `ai_receptionist` |
| Redis | `localhost:6379` | none (local development only) |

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

First-time setup:

```powershell
cd server
Copy-Item .env.example .env
npm install
docker compose up -d          # from the repo root
npm run db:migrate            # create/apply migrations
npm run db:seed               # demo data (safe to run repeatedly)
npm run dev
```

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

Never commit `.env`. `.env.example` is the documented template and is safe to commit.

## API conventions

- All endpoints live under `/api`.
- Success responses: `{ "success": true, "message": "...", "data": {...}, "meta": {...} }`
- Errors: `{ "success": false, "message": "...", "error": { "code": "...", "details": ... }, "requestId": "..." }`
- Every response includes an `x-request-id` header; include it when reporting an issue.

Implemented so far:

| Method | Path | Description |
| --- | --- | --- |
| `GET` | `/api/health` | Public liveness probe (no dependencies) |
| `GET` | `/api/health/ready` | Readiness probe: `200` when PostgreSQL is reachable, `503` otherwise |

## Roadmap

| Phase | Scope | Status |
| --- | --- | --- |
| 1 | Backend foundation (Express, TypeScript, config, logging, errors, health) | ✅ Complete |
| 2 | PostgreSQL + Prisma schema and migrations | ✅ Complete |
| 3 | REST APIs (auth, customers, appointments, calls, handoffs, dashboard) | ⏳ |
| 4 | Dashboard frontend connected to the API | ⏳ |
| 5 | AI voice pipeline (Ollama, Faster-Whisper, Kokoro, Silero VAD) | ⏳ |
| 6 | LiveKit browser audio | ⏳ |
| 7 | Google Calendar, notifications, human handoff | ⏳ |
| 8 | Testing, security hardening, deployment | ⏳ |
