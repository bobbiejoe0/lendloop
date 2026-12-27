# LendLoop

**Borrow what you need. Lend what you don't.**

LendLoop is a neighbourhood tool-lending board. Neighbours list tools, request
to borrow them for a date range, and get notifications and overdue reminders
handled by n8n.

Stack: Next.js 16 (App Router) + TypeScript, Clerk (auth), Convex (data and
backend logic), n8n (automation).

- [Quick start](#quick-start)
- [Environment variables](#environment-variables)
- [Architecture](#architecture)
- [Security decisions](#security-decisions)
- [Data minimisation](#data-minimisation)
- [Reliability and error handling](#reliability-and-error-handling)
- [Tests and how this was verified](#tests-and-how-this-was-verified)
- [What I would change for production](#what-i-would-change-for-production)
- [Known limitations](#known-limitations)

Also in the repo: [REQUIREMENTS_CHECKLIST.md](REQUIREMENTS_CHECKLIST.md) maps
every line of the brief to the file that implements it and how it was checked.

---

## Quick start

Prerequisites: Node.js 22.12 or newer, npm, and Docker (only for n8n).
No accounts are needed to run it locally: Convex runs a local backend and
Clerk runs in keyless development mode.

```bash
npm install

# 1. Convex: starts a local backend on 127.0.0.1:3210 (HTTP actions on :3211),
#    pushes the functions and writes CONVEX_DEPLOYMENT / NEXT_PUBLIC_CONVEX_URL to .env.local.
#    Choose "run locally without an account" if asked.
npx convex dev

# 2. Next.js (second terminal). On first run Clerk keyless mode creates a
#    temporary development instance; its keys are kept in .clerk/ (git-ignored).
npm run dev
```

Then tell Convex which Clerk instance to trust (the Frontend API URL of your
Clerk development instance, shown in the Clerk dashboard / keyless banner):

```bash
npx convex env set CLERK_JWT_ISSUER_DOMAIN https://<your-instance>.clerk.accounts.dev
```

Open http://localhost:3000. Optional demo data and an admin:

```bash
npm run seed                                   # a few demo tools
npx convex run users:listMembers               # find your user id after signing in
npx convex run users:setRole '{"userId":"<id>","role":"admin"}'
```

Admin is granted only from the CLI or the Convex dashboard (an internal
function the browser cannot call). Every new account starts as `user`.

### n8n (automation)

```bash
# Two shared secrets, one per direction:
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"   # secret A
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"   # secret B

# Convex side
npx convex env set N8N_REQUEST_WEBHOOK_URL http://localhost:5678/webhook/lendloop-request
npx convex env set CONVEX_TO_N8N_SECRET <secret A>
npx convex env set N8N_TO_CONVEX_SECRET <secret B>

# n8n side: copy the n8n section of .env.example into .env.n8n (git-ignored) and fill it in
#   LENDLOOP_CONVEX_SITE_URL=http://host.docker.internal:3211
#   LENDLOOP_CONVEX_TO_N8N_SECRET=<secret A>
#   LENDLOOP_N8N_TO_CONVEX_SECRET=<secret B>
docker compose up -d
docker compose exec n8n n8n import:workflow --separate --input=/workflows
```

Open http://localhost:5678, create the n8n owner account and activate the
three **LendLoop** workflows. Use "Run now (manual test)" on *LendLoop: overdue
reminders* to run it without waiting for 09:00 UTC.

Without Docker, `npx n8n` (n8n 2.50.x; Node 24 was used here) works the same
way if you export the same `LENDLOOP_*` variables plus
`N8N_BLOCK_ENV_ACCESS_IN_NODE=false` and `NODE_FUNCTION_ALLOW_BUILTIN=crypto`,
and set `LENDLOOP_CONVEX_SITE_URL=http://127.0.0.1:3211`.

If n8n is not configured at all, the app still works: Convex marks each
notification as `skipped` and shows it to admins instead of dropping it.

### Useful scripts

| Command | What it does |
| --- | --- |
| `npm run dev` / `npm run dev:convex` | Next.js / Convex dev servers |
| `npm test` | Unit and Convex function tests (Vitest + convex-test) |
| `npm run test:e2e` | Playwright happy path against the real local stack |
| `npm run typecheck` / `npm run lint` | Strict TypeScript (app and Convex) / ESLint |
| `npm run seed` | Demo tools |
| `node n8n/build-workflows.mjs` | Rebuild `n8n/workflows/*.json` from `n8n/code/*.js` |
| `node n8n/harness/run-workflows.mjs serve` | Local stand-in that executes the exported workflows (see [Tests](#tests-and-how-this-was-verified)) |

---

## Environment variables

Nothing secret is in the source code or in the exported workflow JSON.
`.env*` files are git-ignored except `.env.example`.

**Next.js (`.env.local`)**

| Name | Purpose |
| --- | --- |
| `CONVEX_DEPLOYMENT`, `NEXT_PUBLIC_CONVEX_URL` | Written by `npx convex dev` |
| `NEXT_PUBLIC_CONVEX_SITE_URL` | Convex HTTP actions base URL |
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`, `CLERK_SECRET_KEY` | Clerk keys. Optional in keyless dev mode; required for the e2e test, which creates two test users through Clerk's Backend API |
| `NEXT_PUBLIC_CLERK_SIGN_IN_URL`, `..._SIGN_UP_URL`, `..._FALLBACK_REDIRECT_URL` | Clerk routes |

**Convex deployment** (`npx convex env set`, typed in `convex/convex.config.ts`)

| Name | Purpose |
| --- | --- |
| `CLERK_JWT_ISSUER_DOMAIN` | Clerk issuer whose JWTs Convex accepts |
| `N8N_REQUEST_WEBHOOK_URL` | n8n webhook for loan events |
| `CONVEX_TO_N8N_SECRET` | HMAC key Convex signs webhooks with |
| `N8N_TO_CONVEX_SECRET` | HMAC key Convex verifies n8n calls with |

**n8n (`.env.n8n`, read by `docker-compose.yml`)**

| Name | Purpose |
| --- | --- |
| `LENDLOOP_CONVEX_SITE_URL` | Convex HTTP actions URL, as reachable from n8n |
| `LENDLOOP_CONVEX_TO_N8N_SECRET` | Same value as `CONVEX_TO_N8N_SECRET` |
| `LENDLOOP_N8N_TO_CONVEX_SECRET` | Same value as `N8N_TO_CONVEX_SECRET` |
| `LENDLOOP_MOCK_FAIL` | `true` makes the mock sender fail, to exercise the failure path |

Two different secrets are used, one per direction, so a leak on one side does
not let an attacker forge traffic in the other direction.

---

## Architecture

```
 Browser (Next.js App Router, React)
   |  Clerk session JWT
   v
 Convex
   queries / mutations (RBAC checked in every function)
   tables: users, tools, loans,
           webhookDeliveries (outbox), automationEvents, automationFailures
   |                                          ^
   | signed POST (HMAC), retried with backoff | signed POSTs (HMAC)
   v                                          |
 n8n
   1. Request notification  ---> /automation/activity
   2. Overdue reminders     ---> /automation/overdue-loans, /automation/activity
   3. Error handler         ---> /automation/failures
```

### Code map

| Path | What lives there |
| --- | --- |
| `src/app/page.tsx` | Public landing page: name, tagline, available tools (name and category only), sign-in button |
| `src/app/(member)/*` | Signed-in area: `tools` (browse + category filter), `listings`, `requests`, `incoming`, `admin`. The group layout redirects signed-out visitors |
| `src/components/*` | Small UI pieces (`tools/`, `loans/`, `ui/primitives.tsx`) |
| `src/proxy.ts` | Clerk middleware (Next.js 16 calls middleware "proxy") |
| `convex/schema.ts` | Tables and indexes |
| `convex/tools.ts`, `convex/loans.ts`, `convex/users.ts` | Public API. Each function resolves the viewer from the verified JWT and checks a rule from `lib/permissions.ts` before reading or writing |
| `convex/lib/permissions.ts` | Pure RBAC rules and the loan state machine |
| `convex/lib/notify.ts` | Transactional outbox: queues a minimal loan event in the same transaction as the loan change |
| `convex/automation.ts` | Webhook delivery with retries, overdue query, idempotent write-backs, admin health view |
| `convex/http.ts` | HMAC-verified HTTP endpoints for n8n, strict zod bodies |
| `convex/lib/hmac.ts` | Signing and verification (Web Crypto, constant-time compare, 5 minute replay window) |
| `n8n/code/*.js` | Readable source of the n8n Code nodes |
| `n8n/build-workflows.mjs` | Generates `n8n/workflows/*.json` from that source |
| `n8n/workflows/*.json` | The exported, importable workflows |
| `n8n/harness/run-workflows.mjs` | Local stand-in runner for the exported workflows (testing only) |
| `e2e/` | Playwright happy path |

### Loan lifecycle

`pending -> approved -> returned`, or `pending -> declined` (owner) /
`pending -> cancelled` (borrower). Only the owner approves, declines and marks
returned; only the borrower cancels. Approving re-checks that the dates do not
overlap another approved loan. Every transition queues a notification for the
other party.

### Workflows

1. **LendLoop: request notification** (`n8n/workflows/lendloop-request-notification.json`)
   Webhook (raw body) -> verify HMAC and timestamp -> reject with 401 or accept
   with 202 -> drop already-seen event ids -> compose message -> send (mock,
   3 tries) -> record `sent` or `failed` -> sign -> POST `/automation/activity`.
2. **LendLoop: overdue reminders** (`lendloop-overdue-reminders.json`)
   Daily at 09:00 UTC (plus a manual trigger) -> signed POST
   `/automation/overdue-loans` -> one item per loan -> send reminder (mock) ->
   signed write-back with key `reminder:<loanId>:<date>`.
3. **LendLoop: error handler** (`lendloop-error-handler.json`)
   Set as the error workflow of the other two. Posts a short failure report to
   `/automation/failures`, which admins see on the Admin page.

The notification channel is a logged mock (`[LendLoop mock-email] ...` in the
n8n output and execution data). Swapping it for the Send Email, Slack or
Discord node does not change anything else.

---

## Security decisions

- **RBAC enforced in Convex, not the UI.** Identity comes only from
  `ctx.auth` (Clerk JWT verified by Convex). The client never sends a user id
  or role; role is read from the `users` table. Rules live in one pure module
  (`convex/lib/permissions.ts`) and are unit tested, and integration tests call
  the real functions as different users.
- **Least privilege for admins.** Admins can remove any listing, view all
  loans and set Trusted Lender. They cannot edit other people's listings or act
  on other people's loans.
- **No role escalation from the browser.** New users are always `user`;
  `setRole` is an internal function (CLI or dashboard only).
- **Signed traffic in both directions.** `x-lendloop-signature:
  v1=HMAC_SHA256(secret, "<timestamp>.<raw body>")` plus
  `x-lendloop-timestamp`. Receivers verify against the raw bytes, use a
  constant-time compare and reject anything more than 5 minutes old or ahead.
  Convex returns the same 401 for every signature failure.
- **Strict input validation.** Convex validators on every function argument;
  zod `strictObject` on HTTP bodies (unknown fields rejected); 16 KB body cap;
  length limits on all text; date range limits.
- **Secrets only in env.** Convex env vars and n8n environment variables
  (`$env.LENDLOOP_*`). The exported workflow JSON contains no secrets and no
  credential references; `build-workflows.mjs` generates it from source so it
  can be reviewed like code. The full git history was scanned for secrets
  before publishing.
- **No information leakage.** Loan actions check identity before state, so a
  stranger cannot learn whether a loan exists or what state it is in.

## Data minimisation

- **Public page:** only `name` and `category` of tools available today. No ids,
  owners, descriptions or loan data (`tools.listPublic`).
- **Signed-in browse:** the owner's display name and Trusted Lender badge, never
  email addresses.
- **Convex -> n8n payload** (`convex/lib/notify.ts`): event type, loan id,
  status and dates, tool name, and the one recipient (id, name, email). Never
  the other party's identity, contact details or the request note.
- **Overdue list:** loan id, reminder key, tool name, end date, days overdue
  and the borrower's id, name and email. Nothing about the owner.
- **Write-backs** store kind, status, channel and time only; no message bodies.
- **Error reports** carry workflow name, execution id, node and an error
  message capped at 500 characters.
- An email Clerk marks as unverified is not stored.

## Reliability and error handling

- **Transactional outbox.** A loan change and its `webhookDeliveries` row are
  written in the same Convex transaction, then a scheduled action sends it.
  No event is lost if the send fails, and none is sent for a change that
  rolled back.
- **Retries with backoff** for Convex -> n8n: 5 attempts (after 5 s, 30 s,
  2 min, 10 min). Then the delivery is marked `failed` and shown on the Admin
  page. Unconfigured n8n gives `skipped`, also visible.
- **Retries in n8n:** sends retry 3 times; HTTP write-backs retry 3 times.
- **Idempotency.** Each Convex event carries a stable `eventId`; n8n drops
  repeats. Every write-back has an idempotency key looked up through an index
  inside a serialisable Convex mutation (`notification:<eventId>`,
  `reminder:<loanId>:<date>`, `failure:<executionId>`). Replays return
  `200 {"duplicate":true}` and change nothing, except that a `failed` record
  may be upgraded to `sent`. Loans reminded today are left out of the overdue
  list, so re-running the workflow cannot double-remind.
- **No silent failures.** Failed sends are written back as `failed` and appear
  on the loan; any unhandled workflow error triggers the error workflow, which
  records it in Convex for the Admin page; n8n keeps failed execution data.
- **Bonus:** each loan shows its recent automation activity, for example
  "Reminder sent 2 days ago", to both people involved.

---

## Tests and how this was verified

| Check | Result (27 Dec 2026) |
| --- | --- |
| `npm test` (Vitest + convex-test) | 4 files, 65 tests passed: RBAC rules, every protected function as signed-out / user / other user / admin, HMAC sign and verify (including parity with Node's `crypto.createHmac`, which the n8n Code nodes use), replay window, strict bodies, idempotent write-backs, overdue selection, outbox retries and failure states |
| `npm run test:e2e` (Playwright; real Next.js + Clerk dev instance + local Convex) | 2 passed: lender lists a tool -> it shows on the public page without owner details -> borrower filters and requests -> lender approves and marks returned -> borrower sees "Returned"; signed-out visitors are redirected |
| `npm run typecheck`, `npm run lint` | Clean |
| n8n import | The three workflow files imported into n8n 2.50.20 with `n8n import:workflow` |
| Convex <-> n8n round trip | Run with `n8n/harness/run-workflows.mjs`, which executes the exported workflow JSON (same Code nodes, connections and expressions) against the live local Convex backend. Details below |

Round trip with the harness (local Convex; the e2e test created the events):

- 6 loan events (requested, approved, returned for two loans) were signed by
  Convex, verified by the workflow, turned into mock messages to the right
  person, and written back: each `POST /automation/activity` returned 201 and
  the deliveries are marked `delivered` in Convex.
- Replaying a write-back with the same key: `200 {"duplicate":true}`.
- Tampered signature to Convex: 401. Bad signature to the webhook: 401.
  Correct signature with a 10 minute old timestamp: 401.
- Overdue workflow: the signed fetch returned 200 (no loans were overdue).
- A signed event of an unknown type made "Compose notification" fail; the
  error workflow ran and Convex recorded the failure (201) for the Admin page.

The harness is not n8n. It exists so the integration contract can be checked
without Docker; a live n8n run is still the reference (see
[Known limitations](#known-limitations)).

---

## What I would change for production

- **Hosting:** Vercel (or similar) for Next.js, a Convex cloud production
  deployment, n8n Cloud or self-hosted n8n with Postgres, queue mode and
  HTTPS behind a reverse proxy.
- **Auth:** a Clerk production instance with the Convex integration, switching
  `convex/auth.config.ts` to the standard provider with `applicationID:
  "convex"` so the token audience is pinned. Manage the admin role through an
  audited admin tool or Clerk organisations instead of the CLI.
- **Secrets:** a secrets manager, rotation with two active keys (accept old
  and new during a window), separate keys per environment.
- **Real notifications:** an email provider with a verified sending domain,
  unsubscribe and per-user notification preferences.
- **Replay protection:** also remember recently seen event ids server side,
  not only the timestamp window.
- **Rate limiting** on mutations (request spam) and on the HTTP endpoints, for
  example with the Convex rate limiter component.
- **Observability:** alerts on failed deliveries and on the error workflow,
  structured logs, uptime checks on the n8n webhook.
- **Data lifecycle:** retention and deletion of old loans, activity and
  failure rows; account deletion that removes personal data; a privacy notice.
- **Scale:** paginate the browse and admin lists; denormalise availability if
  listings grow large.

## Known limitations

- **Live n8n round trip not re-run at the end.** The workflows were imported
  into n8n 2.50.20 on the development machine, but that local n8n install was
  removed during a disk-space cleanup before the final run, and Docker is not
  installed there. The final round trip used the harness instead. To confirm
  with real n8n, follow [n8n (automation)](#n8n-automation) and create a
  request in the app: the execution appears in n8n and "Notification sent"
  appears on the loan.
- `docker-compose.yml` was written but not run on the development machine.
- The overdue workflow ran live with zero overdue loans; selection, reminder
  write-back, idempotency and the failed-then-sent upgrade are covered by the
  Convex tests.
- Notifications are mocked (logged), as the brief allows.

---

Copyright (c) 2026 the author. All rights reserved. See [LICENSE](LICENSE):
provided solely for evaluation of a job application.
