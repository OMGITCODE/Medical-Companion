# Medicine Companion

A caregiver app for elderly medication adherence and safety. A caregiver manages profiles
(Mom, Dad, …); each profile gets an AI assistant (LangGraph) for prescriptions, schedules,
safety questions, dose tracking and voice.

> Information only, not medical advice.

## Stack

Next.js 15 (App Router) · Tailwind 4 + shadcn/ui · Prisma 7 + PostgreSQL · Auth.js v5
(credentials, JWT sessions) · zod 4 · LangGraph.js · OpenAI · ElevenLabs · Vitest

## Setup

Requirements: Node 20+ and PostgreSQL 17 (via Docker, or Prisma's local dev server).

```bash
npm install
cp .env.example .env          # then fill in AUTH_SECRET (npx auth secret), API keys, …
```

**Database: pick one**

```bash
# A) Docker
docker compose up -d          # DATABASE_URL in .env.example already points here

# B) No Docker: Prisma's built-in local Postgres
npx prisma dev --detach --name medcompanion
# then set DATABASE_URL in .env to the TCP url it prints, e.g.
# postgres://postgres:postgres@localhost:51214/template1?sslmode=disable
# and set PG_POOL_MAX=1 (it runs PGlite, which is single-session)
```

> With `prisma dev`, `prisma migrate dev` can fail with "type … already exists" (its shadow
> database keeps old state). Generate the SQL from the live DB instead:
> `npx prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --script`,
> save it as `prisma/migrations/<timestamp>_<name>/migration.sql`, then `npx prisma migrate deploy`.

```bash
npm run db:migrate            # apply migrations
npm run db:seed               # demo user + profiles
npm run dev                   # http://localhost:3000
```

Demo login: `demo@medcompanion.test` / `demo1234`. Mom has diabetes + hypertension and takes
Metformin and Amlodipine (with 7 days of dose history). Dad has no conditions and uses Hindi.

## Scripts

| Script | What it does |
| --- | --- |
| `npm run dev` / `build` / `start` | Next.js |
| `npm run typecheck` / `lint` / `test` | tsc, ESLint, Vitest (offline: fake LLM, in-memory checkpointer) |
| `RUN_DB_TESTS=1 npm test` | Also runs the Postgres integration test (real checkpointer + Prisma) |
| `npm run db:migrate` / `db:deploy` | Prisma migrations (dev / prod) |
| `npm run db:seed` / `db:studio` | Seed data / Prisma Studio |

## Authentication

- **Web:** Auth.js credentials provider with bcrypt hashes and JWT session cookies.
  Middleware protects `/dashboard` and `/profiles/*`.
- **Mobile (Android app):** exchange email/password for a Bearer token, then send
  `Authorization: Bearer <token>` to every API route. Tokens are HS256 JWTs signed with
  `AUTH_SECRET`, valid for 30 days.

```http
POST /api/auth/token     { "email": "...", "password": "..." }  -> { token, user, expiresIn }
POST /api/auth/signup    { "name": "...", "email": "...", "password": "..." } -> 201 { token, user }
```

Every API route accepts either the session cookie or the Bearer token.

## API (so far)

| Method | Path | Notes |
| --- | --- | --- |
| GET / POST | `/api/profiles` | List (with active-med and unread-alert counts) / create |
| GET / PATCH / DELETE | `/api/profiles/[id]` | Owner only; a profile you don't own returns 404. PATCH is partial |
| POST | `/api/profiles/[id]/chat` | `{ message, threadId?, inputMode?, image?, stream? }` → agent turn |
| POST | `/api/profiles/[id]/chat/resume` | `{ threadId, decision }`: caregiver Approve / Cancel tap |
| GET | `/api/profiles/[id]/threads` | Conversations, newest first |
| GET / DELETE | `/api/profiles/[id]/threads/[threadId]` | History + pending interrupt / delete (incl. checkpoints) |

Errors are always `{ "error": { "code", "message", "details?" } }`, with codes such as
`VALIDATION_ERROR` (400), `UNAUTHORIZED` (401), `NOT_FOUND` (404), `EMAIL_TAKEN` (409),
`CONFIRMATION_PENDING` (409) and `RATE_LIMITED` (429).

### Chat protocol

`POST …/chat` streams Server-Sent Events (or one JSON body with `"stream": false`, handy on Android):

| Event | Data |
| --- | --- |
| `thread` | `{ threadId }`. Send it back to continue the conversation |
| `token` | `{ text }`: answer tokens as they are generated |
| `interrupt` | `{ interrupt }`: the agent is waiting (see below) |
| `final` | `{ text, intent, safetyFlags }`: authoritative full answer; replace streamed text with it |
| `error` | `{ code, message }` |

Interrupts:

- `missing_info` `{ question, medicineName, field }`: show the question; the user's next chat
  message (typed or spoken) is the answer. "I don't know" leaves the field for the caregiver.
- `confirm_meds` `{ meds, missing }`: show the editable confirmation card. Only
  `POST …/chat/resume` with `{ action: "approve", meds }` or `{ action: "cancel" }` continues.
  Chat messages are refused with 409 while this is pending, so approval always needs a tap.

## Agent (LangGraph)

`lib/agent/graph.ts`: `loadProfile → router → (ADD_PRESCRIPTION) extractPrescription →
askMissingInfo ⟲ → confirmWithCaregiver → buildSchedule → saveToDb → guardrail`, or
`(ASK_QUESTION / SMALL_TALK) → safetyCheck → answer → guardrail`.

- **Never guesses:** extraction returns `null` for anything not written; answers are parsed
  deterministically (`lib/agent/intake.ts`), with the LLM used only to normalise free-form or Hindi replies.
- **Deterministic schedule** (`lib/schedule/`): frequency (`1-0-1`, BD/TDS/HS, "every 8 hours",
  SOS, basic Hindi) → morning 08:00 / afternoon 14:00 / night 21:00; before food = 30 min earlier.
  Times are wall-clock in the profile's `timezone`; dose events are stored as UTC instants.
- **Persistence:** `PostgresSaver` in the `langgraph` schema of the same database
  (thread_id = `ChatThread.langgraphThreadId`). It shares one `pg` pool with Prisma.
- **Failures:** LLM calls retry, then fall back (keyword router, default precautions) or
  reply with a friendly message. Nothing is saved without the caregiver's approval.

## Safety (`lib/safety/`)

Every question goes through a **deterministic** check before the LLM sees it, and every answer
goes through a deterministic guardrail after it.

1. **Quantity parser** (`quantity-parser.ts`): "100 g of sugar", "2 glasses of wine",
   "half a plate of halwa", "sugar 100g", "दो लड्डू" → `{ amount, unit, item, grams, ml }`.
2. **Rules engine** (`rules.ts`, word lists in `lexicon.ts`):

   | Rule | Severity |
   | --- | --- |
   | Diabetes + sugar/sweets, scaled by estimated grams (≤5 g INFO, ≤25 g WARN, more or unknown ASK_DOCTOR; "sugar-free"/"diet" ignored) | INFO → ASK_DOCTOR |
   | Hypertension + salt, pickles, papad, chips (mentions the 5 g/day limit when measured) | WARN |
   | Metformin + alcohol (brands like Glycomet included) | ASK_DOCTOR |
   | Diabetes + alcohol (no metformin), paracetamol + alcohol | WARN |
   | Same active ingredient twice (Crocin + paracetamol, Dolo + Calpol, Combiflam…) | ASK_DOCTOR |
   | Allergy match, incl. drug classes (penicillin → amoxicillin/Augmentin, sulfa, NSAIDs) | ASK_DOCTOR |
   | Grapefruit + amlodipine/felodipine/nifedipine/simvastatin/atorvastatin/lovastatin | WARN |
   | Painkillers (NSAIDs) + hypertension (WARN), + kidney disease or blood thinner (ASK_DOCTOR) | WARN / ASK_DOCTOR |

   Messages are in the profile's language (English / Hindi). New prescriptions are checked
   too (duplicates, allergies, NSAIDs) and the results are saved as precautions.
3. **OpenFDA** (`openfda.ts`): reads the official US labels of their current medicines and of
   drugs named in the question (including unknown names like "Zyrtec"). If one label's
   interactions/warnings mention the other, that adds a WARN flag, and a short excerpt goes to
   the LLM as context. 5 s timeout, 24 h cache, and any failure is silent (the rules still apply).
   Also available as a LangChain tool (`createOpenFdaTool`).
4. **Guardrail** (`guardrail.ts`, node `guardrail`): detects dose-change instructions
   ("stop taking", "double the dose"; negations like "don't stop without asking" are allowed),
   diagnoses ("you probably have an infection"; restating a profile condition is allowed) and
   reassurance that would downgrade a flag ("it's perfectly safe"). A rule-breaking answer is
   rewritten once by the LLM and re-checked, otherwise a fixed safe reply is used. Then every
   WARN/ASK_DOCTOR message is appended if missing, plus "Please confirm with your doctor or
   pharmacist." So the LLM can never drop or soften a flag.

## Project layout

```
app/(auth)/        login, signup, auth server actions
app/(app)/         dashboard, profiles/new, profiles/[id], profiles/[id]/settings
app/api/           route handlers (JSON, zod-validated, cookie or Bearer auth)
lib/auth*.ts       Auth.js config (edge-safe part + Node part)
lib/http.ts        route() wrapper, requireUserId(), typed errors
lib/agent/         graph, state, prompts, nodes/, LLM + Prisma adapters, SSE runner
lib/schedule/      frequency parser, buildSchedule, timezone helpers
lib/safety/        quantity parser, rules engine + lexicon, OpenFDA client, guardrail
lib/services/      DB logic shared by API routes and server actions
lib/validation/    zod schemas
prisma/            schema, migrations, seed
tests/             Vitest (unit, graph flow with fakes, opt-in Postgres integration)
```
