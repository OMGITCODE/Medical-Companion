# Medicine Companion

A caregiver app for elderly medication adherence and safety. A caregiver manages profiles
(Mom, Dad, …); each profile gets an AI assistant (LangGraph) for prescriptions, schedules,
safety questions, dose tracking and voice.

> Information only, not medical advice.

## Phone agent (ElevenLabs)

Inbound and outbound calls run on an ElevenLabs agent connected to the Twilio number. The app serves the agent's webhooks under `/api/voice-agent/*` and answers record questions with the same fixed rules as the IVR below. Setup steps, tool definitions and the system prompt are in [docs/elevenlabs-phone-agent.md](docs/elevenlabs-phone-agent.md).

## Incoming telephone calls (legacy Twilio IVR)

The English voice line uses Twilio Programmable Voice. It asks for speech directly. Keypad entry is only for the six digit profile PIN.

1. Apply the database migration with `npm run db:deploy` and regenerate the client with `npx prisma generate`.
2. Set `AUTH_SECRET`, `DATABASE_URL`, `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `IVR_PHONE_NUMBER` (the Twilio number in E.164 format), and `IVR_WEBHOOK_URL` (the exact public HTTPS URL ending in `/api/ivr`, without a query string). Deploy the app where Twilio can reach it.
3. In the Twilio number's voice configuration, set **A call comes in** to **Webhook**, paste that URL, and select **HTTP POST**. The app validates Twilio's signature using the configured public URL. Review Twilio's request logging and retention settings for spoken health questions and keypad input.
4. For an existing account, set a PIN in each person's **Profile settings → Telephone PIN**. Give profiles on a shared number distinct full names. After five unsuccessful PIN guesses within fifteen minutes, verification pauses for the remainder of that window.

Call from the number saved on the account. If several people share it, say the full profile name, then enter that person's PIN. A new caller can register by giving a name and entering a PIN twice. Later, **Sign up → Already registered by telephone?** links the same profile to an email and password using the registered number and PIN.

### Restarting the local Dev Tunnel setup

This checkout can run the first call using its local `.env` and a persistent development database under `.local-ivr/postgres`. From `my-app`, start the database in one terminal:

```sh
node node_modules/@electric-sql/pglite-socket/dist/scripts/server.js --db=./.local-ivr/postgres --port=59473 --host=127.0.0.1 --max-connections=5
```

In a second terminal, start the built app with `node node_modules/next/dist/bin/next start --hostname 127.0.0.1 --port 3000`. Run `node node_modules/next/dist/bin/next build` first when the source has changed. Restart the app after editing `.env`. Keep the Microsoft Dev Tunnel for port 3000 running on the same computer and allow anonymous access so Twilio can send its signed POST requests.

Try “What are my medicines?”, “What are my allergies?”, or “I have diabetes. What foods should I avoid?” Caller statements do not update diagnoses. Personal medication answers use current, active prescriptions. When asking which medicine is prescribed for a particular condition, the medication's optional `indication` field must identify that condition. Enter it in **Prescribed for (if known)** when confirming a prescription, or set it through the medication API. Older prescriptions without an indication can still be read in a general medication list.

The migration includes general dietary guidance for diabetes (NIDDK) and hypertension (NHLBI DASH). Additional condition-specific food guidance belongs in the `DiseaseGuide` table with aliases and a source. The telephone handler uses fixed responses and database lookups. It cannot select new treatments or generate an answer to an unrelated question.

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

## Deploy on Vercel (free Hobby plan)

1. Import the GitHub repo and set **Root Directory = `my-app`**, since the app isn't at the repo root.
2. Database: create a Neon (or Supabase) Postgres. Set `DATABASE_URL` to its **pooled** connection string and
   `PG_POOL_MAX=5`.
3. Environment variables: everything in `.env.example`, with a **new** `AUTH_SECRET`
   (`npx auth secret`), plus `AUTH_TRUST_HOST=true`.
4. Build command: `npx prisma migrate deploy && npm run build` (runs migrations on each deploy).
5. In GitHub, add the repo secrets `APP_URL` (your Vercel URL) and `CRON_SECRET`. The workflow in
   `.github/workflows/check-missed.yml` then runs the missed-dose job every 5 minutes.
6. Optional demo data: `DATABASE_URL=<neon url> npm run db:seed` from your machine.

## Scripts

| Script | What it does |
| --- | --- |
| `npm run dev` / `build` / `start` | Next.js |
| `npm run typecheck` / `lint` / `test` | tsc, ESLint, Vitest (offline: fake LLM, in-memory checkpointer) |
| `RUN_DB_TESTS=1 npm test` | Also runs the Postgres integration tests (agent checkpointer, dose tracking) |
| `RUN_VOICE_TESTS=1 npx vitest run tests/integration/voice-live.test.ts` | Live ElevenLabs TTS → STT round trip (uses a few credits) |
| `npm run db:migrate` / `db:deploy` | Prisma migrations (dev / prod) |
| `npm run db:seed` / `db:studio` | Seed data / Prisma Studio |
| `npm run cron` | Calls the missed-dose job every 5 min (local stand-in for a cron service) |

## Authentication

- **Web:** Auth.js credentials provider with bcrypt hashes and JWT session cookies.
  Middleware protects `/dashboard` and `/profiles/*`.
- **Mobile (Android app):** exchange email/password for a Bearer token, then send
  `Authorization: Bearer <token>` to every API route. Tokens are HS256 JWTs signed with
  `AUTH_SECRET`, valid for 30 days.

```http
POST /api/auth/token     { "email": "...", "password": "..." }  -> { token, user, expiresIn }
POST /api/auth/signup    { "name", "email", "phone", "password" } -> 201 { token, user }
```

Signup requires a **mobile number**. It is stored in E.164 format and must be unique.
Indian numbers are the default ("98765 43210", "098765-43210" and "+91 98765 43210" all become
`+919876543210`); other countries need their `+` code. A duplicate returns 409 `PHONE_TAKEN`.

Every API route accepts either the session cookie or the Bearer token.

## API

| Method | Path | Notes |
| --- | --- | --- |
| GET / POST | `/api/profiles` | List (with active-med and unread-alert counts) / create |
| GET / PATCH / DELETE | `/api/profiles/[id]` | Owner only; a profile you don't own returns 404. PATCH is partial |
| POST | `/api/profiles/[id]/chat` | `{ message, threadId?, inputMode?, image?, stream? }` → agent turn |
| POST | `/api/profiles/[id]/chat/resume` | `{ threadId, decision }`: caregiver Approve / Cancel tap |
| GET | `/api/profiles/[id]/threads` | Conversations, newest first |
| GET / DELETE | `/api/profiles/[id]/threads/[threadId]` | History + pending interrupt / delete (incl. checkpoints) |
| GET | `/api/profiles/[id]/medications` | Active medicines (`?includeInactive=1` for all) with precautions |
| POST | `/api/profiles/[id]/medications` | Add by hand (same fields as the confirmation card); schedule + 7 days of doses |
| PATCH | `/api/profiles/[id]/medications` | `{ id, ...fields }`; timing changes regenerate future doses only |
| DELETE | `/api/profiles/[id]/medications?id=…` | Deactivate (dose history kept, future doses removed) |
| GET | `/api/profiles/[id]/schedule?date=YYYY-MM-DD` | One local day's doses (default today), with effective status |
| GET | `/api/profiles/[id]/adherence?range=7d` | Per day / per medicine taken, missed, pending and % (1d–90d) |
| POST | `/api/doses/[id]/taken` | Idempotent; decrements `pillsRemaining`, runs the refill check, resolves a missed alert |
| POST | `/api/doses/[id]/snooze` | `{ minutes }` (5–120, default 15) |
| GET | `/api/alerts?unread=1&profileId=…` | Alerts across the caller's profiles |
| POST | `/api/alerts/[id]/read` | Mark read |
| GET | `/api/sync?since=…` | Offline bundle for the Android app (see below) |
| GET / POST | `/api/jobs/check-missed` | Cron job, `Authorization: Bearer <CRON_SECRET>` |
| POST | `/api/voice/transcribe` | multipart `audio` + `profileId` → `{ text, languageCode }` |
| POST | `/api/voice/speak` | `{ text, profileId }` → streamed `audio/mpeg` |
| GET | `/api/voice/config` | `{ provider: "elevenlabs" \| "browser" }` |

Errors are always `{ "error": { "code", "message", "details?" } }`, with codes such as
`VALIDATION_ERROR` (400), `UNAUTHORIZED` (401), `NOT_FOUND` (404), `EMAIL_TAKEN` /
`PHONE_TAKEN` / `CONFIRMATION_PENDING` (409), `RATE_LIMITED` (429), and for voice
`VOICE_DISABLED` (503), `VOICE_QUOTA_EXCEEDED` / `VOICE_PLAN_REQUIRED` (402) and `TIMEOUT` (504).
Voice errors carry `details.fallback = "browser"` so clients switch to basic voice mode.

### Dose tracking (`lib/tracking`, `lib/jobs`)

- A dose is **missed 30 minutes** after its time (or after its snooze ends).
- `check-missed` job, every 5 minutes. Locally run `npm run cron`. On Vercel Hobby, crons are daily only, so
  `vercel.json` runs it once a day as a backup and `.github/workflows/check-missed.yml` (repo root)
  calls it every 5 minutes; set the repo secrets `APP_URL` and `CRON_SECRET`. Any other scheduler works too:
  1. marks overdue doses MISSED and creates one MISSED_DOSE alert per dose (unique per dose,
     so re-runs never duplicate). Doses older than 24 h are marked silently, so there's no alert storm after downtime;
  2. ends courses whose `endDate` passed;
  3. refill check: `pillsRemaining <= refillThreshold` creates a REFILL alert (one open alert per medicine; refilling closes it);
  4. tops up DoseEvents so the next 7 days are always scheduled.
- Alerts call `sendPush(userId, payload)` in `lib/notify.ts`. Today that's a console stub; FCM for Android and Wear OS comes later.

### Sync (`GET /api/sync`)

Without `since`: profiles, all medicines, doses from 7 days back to 7 days ahead, precautions, and
30 days of alerts. With `since` (ISO or epoch ms): only rows changed after it. `profileIds` is always
the full list, so the app can drop deleted profiles. Medicines are never hard-deleted, only
`active: false`. Use the response's `serverTime` as the next `since`.

## Long-term memory (`lib/memory`, node `memorize`)

Each profile keeps **readings** (`HealthReading`) and **notes** (`MemoryNote`) across conversations.
They are given to the assistant on every turn, so "What was her last BP?" works in any chat.

- **Readings come from plain code, not the LLM.** "fasting sugar was 182 this morning",
  "BP 150/95", "sugar 7.8 mmol", "pulse 88", "SpO2 94%", "weight 62 kg", "temp 101 F",
  "शुगर 180 आई" are all parsed in `lib/memory/readings.ts`. It handles units (mmol→mg/dL,
  lb→kg, °C→°F), sugar context (fasting / after meal / bedtime) and "yesterday".
  Hypothetical questions ("Is 180 high?") are checked but not saved; food amounts
  ("sugar 100 g") are never read as blood sugar.
- **Range checks** (`lib/safety/vitals.ts`) use general guideline ranges:
  - sugar: low below 70, fasting target 80–130, under 180 after meals, very high above 250 / 400
  - BP: 140/90 high, 180/120 urgent with emergency signs, low below 90/60
  - also SpO2, pulse and fever

  Results go through the same flag + guardrail system and always say the doctor may set different targets.
- **Notes:** the router's existing LLM call also returns important stated facts (a fall, a hospital
  visit, a doctor's instruction, a new allergy, a preference). Notes it already has are skipped.
- **UI:** "Saved: …" chips under the reply, and a *Health memory* card with last values, reading history and
  notes. Everything can be deleted, and notes can be added by hand.
- **API:**
  - `GET /api/profiles/[id]/memory` returns `{ latest, readings, notes }`
  - `POST` with `{ type: "reading", reading }` (manual or device) or `{ type: "note", note }`
  - `DELETE …/memory/readings/[id]` or `…/memory/notes/[id]`
  - also included in `/api/sync`
- **Chat history:** the *History* button lists past conversations; open one to continue it, or delete it
  (its checkpoints are removed too). The last conversation reopens automatically.

## Voice (`lib/voice`, `hooks/use-voice.ts`)

ElevenLabs Conversational AI is **not** used: the LangGraph agent is the only brain.

`mic → /api/voice/transcribe (ElevenLabs STT, profile language as hint) → chat (inputMode "voice")
→ final answer → /api/voice/speak (ElevenLabs TTS, profile voice + speed) → audio`

- Before TTS, `sanitizeForSpeech` strips markdown, tables, emojis and URLs, expands units
  ("500mg" → "500 milligrams") and reads times naturally ("21:00" → "9 PM"; Hindi "9 बजे").
- Voice answers are at most 3 spoken sentences; WARN / ASK_DOCTOR warnings are always included.
- UI (profile page → "Ask about …"): a big push-to-talk mic with a pulsing recording state,
  max 60 s. After transcription it shows "I heard: …" for 2 s with an **Edit** button, then sends.
  Replies are read aloud if the profile has *read replies aloud* on, with Stop / Replay.
- **Basic voice mode:** with `VOICE_PROVIDER=browser`, or when ElevenLabs fails (quota, plan,
  timeout), the browser's Web Speech API is used and a small notice is shown.
- Free ElevenLabs plans can only use **premade** voices through the API. The default is
  "Sarah" (`EXAVITQu4vr4xnSDxMaL`); library voices return `VOICE_PLAN_REQUIRED`.
- Both routes are auth-protected, zod-validated, rate-limited per user (15 / 30 per minute),
  and have a 15 s timeout.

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
lib/tracking/      adherence math, missed / refill wording
lib/memory/        vital-sign readings parser (long-term memory)
lib/jobs/          check-missed job
lib/voice/         ElevenLabs client, speech sanitizer, browser Web Speech fallback
lib/notify.ts      sendPush() interface (console stub; FCM later)
components/chat/   chat panel + confirmation card;  components/voice/: mic button
lib/services/      DB logic shared by API routes and server actions
lib/validation/    zod schemas
prisma/            schema, migrations, seed
tests/             Vitest (unit, graph flow with fakes, opt-in Postgres integration)
```
