# LendLoop walkthrough (study guide for the interview)

This is written for you, the author, to read before the technical interview.
It explains what was built, where each piece lives, why it was built that
way, and the questions you are most likely to get, with answers.

Read it with the code open. Suggested order: `convex/schema.ts` ->
`convex/lib/permissions.ts` -> `convex/loans.ts` -> `convex/lib/notify.ts` ->
`convex/automation.ts` -> `convex/http.ts` -> `convex/lib/hmac.ts` ->
`n8n/code/*.js` -> `src/app/`.

---

## 1. The 60 second pitch

"LendLoop is a tool-lending board for neighbours. It's Next.js with the App
Router, Clerk for sign-in and Convex as the database and backend. All the
rules, who can see and change what, live in Convex functions, so the UI can't
be used to bypass them. When a borrow request is created or changes status,
Convex writes an event to an outbox table in the same transaction, then a
background action posts it to n8n, signed with HMAC, with retries. n8n
verifies the signature, notifies the right person, and writes the result back
to Convex through a signed, idempotent endpoint. A daily n8n workflow pulls
overdue loans from Convex and sends reminders the same way. Failures go to an
error workflow that reports to Convex, and admins see them on an Admin page.
Each loan shows its automation history, like 'Reminder sent 2 days ago'."

## 2. How to demo it (10 minutes)

1. Two terminals: `npx convex dev` and `npm run dev`. Optional: `npm run seed`.
2. Signed out on http://localhost:3000: point out name, tagline, the tool list
   shows only name and category, and the "Sign in to lend or borrow" button.
3. Sign in as user A, go to My listings, add a tool. Show edit and delete.
4. Sign in as user B in a private window: Browse, filter by category, request
   the tool for some dates. Show My requests.
5. Back as A: Incoming, approve, then mark as returned.
6. If n8n is running: show the execution in n8n and the "Notification sent"
   line on the loan. Fallback without n8n: `node n8n/harness/run-workflows.mjs serve`
   with the three `LENDLOOP_*` variables set and show its log.
7. Make A an admin (`npx convex run users:setRole ...`), open Admin: all loans,
   Trusted Lender toggle, automation health (failed or skipped deliveries and
   error-workflow reports).
8. Run `npm test` (66 tests) and optionally `npm run test:e2e`.

## 3. Requirement by requirement

### Public page
- `src/app/page.tsx` renders the hero and `PublicToolList`.
- Data comes from `tools.listPublic` in `convex/tools.ts`. It builds a new
  object with only `name` and `category` for tools available today. It
  does not just hide fields in the UI; the other fields never leave the server.
- The client passes its local "today" so the list matches the visitor's day;
  the server only checks it is a valid date (`assertToday`). That is safe
  because it changes which tools count as "available", never what fields are
  returned. (Good follow-up answer: in production, clamp it to server time
  plus or minus one day.)

### Signed-in area
- Route group `src/app/(member)/` with a layout that calls `auth.protect()`.
  This is a convenience redirect only. The real protection is in Convex.
- `EnsureProfile` / `users.ensureMe` creates the `users` row on first sign-in
  from the verified token (name, verified email). Role is always `user`.
- Tools: `tools.create`, `update`, `remove`, `browse`, `myListings`.
- Loans: `loans.request`, `approve`, `decline`, `cancel`, `markReturned`,
  `myRequests`, `incoming`, `listAllForAdmin`.
- Availability: `convex/lib/availability.ts` works out "available",
  "on loan until X" and the booked ranges from approved loans.
- Category filter: `CategoryFilter.tsx` (a button group with
  `aria-pressed`), passed to `tools.browse`.

### Roles and RBAC
- `convex/lib/viewer.ts`: `getViewer` maps the Clerk token to a `users` row
  by `tokenIdentifier`; `requireViewer` and `requireAdmin` throw typed errors.
- `convex/lib/permissions.ts`: pure functions (`canEditTool`,
  `canRemoveTool`, `canRequestTool`, `canViewLoan`, `checkLoanAction`) and the
  `LOAN_TRANSITIONS` table (action -> allowed from-states, to-state, actor).
- Every mutation: get viewer -> load the document -> call the rule -> write.
- Admin promotion: `users.setRole` is an `internalMutation`, callable only
  from the CLI or dashboard.
- Design choice: admins moderate (remove, view, mark trusted) but do not
  edit other people's listings or act on their loans. Least privilege.

### n8n integration
- **Outbox** (`convex/lib/notify.ts`): `enqueueLoanEvent` inserts a
  `webhookDeliveries` row and schedules `automation.deliverWebhook` in the same
  mutation. Convex mutations are transactions, so the loan change and the
  event commit together or not at all.
- **Delivery** (`convex/automation.ts`): signs the body, POSTs with a 10 s
  timeout, marks `delivered`, or schedules a retry (5 s, 30 s, 2 min,
  10 min), then `failed`. Missing config gives `skipped`. All visible to
  admins via `automation.health`.
- **Signing** (`convex/lib/hmac.ts`): `v1=hex(HMAC_SHA256(secret,
  "<timestamp>.<body>"))`, 5 minute window, constant-time compare, Web Crypto
  so the same code runs in Convex. n8n's Code nodes use Node's
  `crypto.createHmac`; a unit test proves both produce the same signature.
- **Endpoints** (`convex/http.ts`): `/automation/overdue-loans`,
  `/automation/activity`, `/automation/failures`. All POST so the body is
  signed (even the "read" one). Strict zod schemas, 16 KB cap, same 401 for
  every signature problem.
- **Workflows** are generated by `n8n/build-workflows.mjs` from
  `n8n/code/*.js`, so Code node logic is real JavaScript you can lint and
  diff. The JSON in `n8n/workflows/` is the export the brief asks for.
- **Idempotency**: event ids (`eventId` = delivery row id) are de-duplicated
  in n8n; write-backs carry keys (`notification:<eventId>`,
  `reminder:<loanId>:<date>`, `failure:<executionId>`) looked up by index in
  a transaction. Same key again -> `duplicate: true`, nothing new.
- **Overdue**: `listOverdue` returns approved loans whose end date has passed
  and that have no successful reminder today, so a re-run can't double-remind.
- **Bonus**: `ActivityList.tsx` shows `automationEvents` for the loan, with
  relative time.

## 4. Key design decisions and trade-offs

| Decision | Why | Trade-off |
| --- | --- | --- |
| RBAC in pure functions | One place to read, unit testable, reused by every mutation | Slight indirection |
| Role in the database, not Clerk metadata | Convex is the source of truth for permissions; no trust in client claims | Admin set via CLI for now |
| Transactional outbox + scheduled action | No lost or phantom events; retries without blocking the user | Slight delay (milliseconds) before n8n hears about it |
| HMAC with timestamp in the signed message | Integrity, authenticity and replay window, like Stripe/GitHub | Needs clock sync (5 min tolerance) |
| Separate secret per direction | A leaked n8n-side key can't forge Convex events and vice versa | Two secrets to manage |
| Secrets via `$env`, not n8n credentials | Exported JSON stays secret-free and portable; no credential ids to wire up | Requires `N8N_BLOCK_ENV_ACCESS_IN_NODE=false`; in production n8n credentials or external secrets are the stricter option |
| POST for the overdue query | So the request is signed end to end | Not RESTful "GET" |
| Mock notifications | Brief allows it; keeps setup free of email accounts | Swap one node to go live |
| `customJwt` provider in `auth.config.ts` | Works with Clerk keyless dev instances (no "convex" audience) | Production should use the standard Clerk provider with `applicationID: "convex"` |
| Code nodes generated from `.js` files | Reviewable, lintable logic | A build step to remember |

## 5. Likely interview questions, with answers

**Why enforce permissions in Convex and not in Next.js middleware?**
Because the Convex functions are the API. Anyone can call them directly with
a valid session token, skipping our pages. Middleware only protects page
navigation. So every function checks identity and the rule itself; the layout
redirect is just UX.

**How do you know who the user is in Convex?**
Clerk issues a JWT; Convex verifies its signature (JWKS), issuer and expiry
per `auth.config.ts`. `ctx.auth.getUserIdentity()` returns the identity only
for valid tokens. We look up our `users` row by `tokenIdentifier`. We never
accept a user id from the client.

**How does someone become admin?**
Only an operator, via `npx convex run users:setRole`. It's an internal
function, so it is not exposed to browsers. New users are always `user`, and a
test checks that a client can't send a role.

**Walk me through what happens when someone requests a tool.**
`loans.request` validates dates and limits, checks you're not the owner and
the tool is listed, inserts the loan as `pending`, and in the same transaction
`enqueueLoanEvent` writes an outbox row and schedules `deliverWebhook`. The
action signs the minimal payload and POSTs it to n8n. n8n verifies, replies
202, drops duplicates, composes and "sends" the message to the owner, then
signs and POSTs the outcome to `/automation/activity`. Convex stores it once
and the loan card shows "Notification sent".

**What if n8n is down?**
The delivery stays `pending` with the error recorded and is retried 4 more
times over about 13 minutes, then marked `failed`. Admins see it in the health
panel. The user's action was never blocked.

**What if n8n retries a write-back, or the workflow is re-run?**
The idempotency key is unique per logical event, so the second call returns
`duplicate: true` and creates nothing. For reminders, the overdue list
excludes loans already reminded today, so a re-run doesn't send again. A
`failed` record can be upgraded to `sent` if a later retry succeeds.

**How do you stop replay attacks?**
The timestamp is inside the signed message, and requests outside a 5 minute
window are rejected. Within the window, write-backs are idempotent, so a
replay does nothing. In production I'd also remember seen event ids.

**Why HMAC and not just a secret header or an API key?**
A static header proves who sent it but not that the body wasn't changed, and
it's replayable forever. HMAC over timestamp + raw body gives integrity,
authenticity and a replay window, without sending the secret over the wire.

**Why compare against the raw body?**
Re-serialising JSON can change whitespace or key order and break the
signature. The webhook node is set to keep the raw body, and Convex reads
`request.text()` before parsing.

**What data does n8n see? Why?**
Only what the message needs: event type, tool name, dates, status and the one
recipient's name and email. Never the other party or the request note. If n8n
or its execution logs leak, the blast radius is small. Same idea on the public
page: only name and category.

**How are failures made visible?**
Three layers: Convex delivery status (`failed` / `skipped`), failed sends
written back as `failed` activity on the loan, and the n8n error workflow
posting unhandled errors to `/automation/failures`. All shown on the Admin
page. n8n also keeps failed execution data.

**How did you test it?**
66 Vitest tests with `convex-test` that run the real Convex functions:
RBAC as different users, HMAC, endpoints, idempotency, retries. A Playwright
happy path across the whole stack with real Clerk test users. For the
integration, a live run in real n8n 2.50.20 against local Convex: the e2e run
produced three loan events that n8n verified, "sent" and wrote back; a
fixture overdue loan (`seed:overdueLoan`) got exactly one reminder; and a
forced node error went through the error workflow into Convex. Bad, stale and
wrong-key signatures all got 401. A CI workflow boots the docker-compose n8n and
imports the workflows (it runs once Actions can start on the repo). There is also a tiny runner
(`n8n/harness/run-workflows.mjs`) for checking the contract without n8n.

**What would you change for production?**
See the README section. Headline items: Clerk production + Convex integration
with audience check, secrets manager and rotation, real email provider with
preferences, rate limiting, n8n with Postgres and queue mode behind HTTPS,
alerts on failures, data retention and deletion.

**How would this apply in healthcare?** (they will likely ask)
Same patterns, stricter: minimum necessary data in every payload (send a link
or an id, not the content), signed and replay-protected integrations, audit
logs for every access and admin action, least-privilege roles enforced on the
server, encryption and retention policies, a BAA with every vendor that
touches PHI (Clerk, Convex, n8n host, email provider), and no PHI in logs or
workflow execution data.

**What was hard?**
Getting the signature to match byte for byte between Web Crypto in Convex and
Node crypto in n8n (solved by signing the raw body and a parity test), and
making retries safe (solved with the outbox plus idempotency keys).

**What would you do with more time?**
Run the full app plus n8n end to end in CI, add a pre-due reminder,
messaging between borrower and owner, pagination, and rate limiting.

## 6. Things to be upfront about

  Docker setup has a GitHub Actions check, which only starts once Actions can
  run on the repo (it cannot while private on this account).
  Docker setup is checked in GitHub Actions instead.
- The overdue workflow was started by hand (`n8n execute`), not by waiting
  for the 09:00 UTC schedule.
- Notifications are mocked, as the brief allows.
- Clerk runs as a keyless development instance; production needs real keys.
- An AI coding assistant (Claude Code) wrote much of the code, tests and docs,
  which the brief explicitly allows. It is credited in the README under
  "Contributors". Be ready to explain any file yourself; this guide is for that.
