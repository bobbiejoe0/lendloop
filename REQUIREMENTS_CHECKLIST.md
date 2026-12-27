# Requirements checklist

Every line of the brief, where it is implemented, and how it was checked.

Status key: **Done** = implemented and verified as described. **Partial** =
implemented, but the verification has a gap that is stated plainly.

Test files: `convex/lib/permissions.test.ts`, `convex/lib/hmac.test.ts`,
`convex/tests/rbac.test.ts`, `convex/tests/automation.test.ts` (66 tests,
all passing) and `e2e/happy-path.spec.ts` (2 Playwright tests, passing).
"Live n8n" means real n8n 2.50.20 (npm, Node 24.24.0) running the exported
workflows against the local Convex backend on 27 Dec 2026; execution numbers
refer to that instance (see README, "Tests and how this was verified").

## Stack

| Requirement | Where | How verified | Status |
| --- | --- | --- | --- |
| Next.js (App Router) | `src/app/` | `next dev` serves the app; e2e runs against it | Done |
| Clerk for authentication | `src/app/layout.tsx`, `src/proxy.ts`, `src/app/sign-in`, `convex/auth.config.ts` | e2e signs two users in and out through Clerk | Done |
| Convex for data + backend logic | `convex/` | 66 convex-test tests; e2e uses the local Convex backend | Done |
| n8n for workflow automation | `n8n/workflows/*.json`, `docker-compose.yml` | Imported, published and run live in n8n 2.50.20 (executions 2 to 7) | Done |
| TypeScript | whole repo, strict | `npm run typecheck` clean | Done |

## Public page

| Requirement | Where | How verified | Status |
| --- | --- | --- | --- |
| Company name LendLoop | `src/app/page.tsx`, `src/components/layout/SiteHeader.tsx` | e2e page snapshot | Done |
| Short tagline | `src/app/page.tsx` ("Borrow what you need. Lend what you don't.") | Manual check | Done |
| Read-only list of available tools, name and category only, no owner details, from Convex | `convex/tools.ts` `listPublic`, `src/components/tools/PublicToolList.tsx` | rbac.test "returns only name and category, and only tools available now"; e2e asserts the new tool shows with "Garden" and without the owner's name | Done |
| "Sign in to lend or borrow" button wired to Clerk | `src/app/page.tsx` | e2e asserts the button is visible | Done |

## Authenticated experience

| Requirement | Where | How verified | Status |
| --- | --- | --- | --- |
| Only signed-in users can use these features | `convex/lib/viewer.ts` (`requireViewer`) in every function; `src/app/(member)/layout.tsx` | rbac.test "rejects every protected function when signed out"; e2e "signed-out visitors are redirected" | Done |
| List a tool: name, category, condition, short description | `convex/tools.ts` `create`, `src/components/tools/ToolForm.tsx`, `src/app/(member)/listings/page.tsx` | e2e step 1; rbac.test "rejects invalid input on the server" | Done |
| Request to borrow for a date range | `convex/loans.ts` `request`, `src/components/tools/RequestForm.tsx` | e2e step 3; rbac.test "rejects invalid date ranges" | Done |
| Approve or decline requests on own tools | `convex/loans.ts` `approve` / `decline`, `src/components/loans/LoanCard.tsx` | e2e step 4 (approve); rbac.test "only the owner can approve, decline or mark returned" | Done |
| Mark a loan as returned | `convex/loans.ts` `markReturned` | e2e steps 4 and 5; rbac.test happy path | Done |
| All tools with availability status | `convex/tools.ts` `browse`, `convex/lib/availability.ts`, `src/components/tools/AvailabilityBadge.tsx` | e2e page shows "Available"; convex tests | Done |
| Filterable by category | `src/components/tools/CategoryFilter.tsx`, `src/app/(member)/tools/page.tsx` | e2e clicks the "Garden" filter | Done |
| "My listings" view | `src/app/(member)/listings/page.tsx`, `tools.myListings` | e2e step 1 | Done |
| "My requests" view | `src/app/(member)/requests/page.tsx`, `loans.myRequests` | e2e steps 3 and 5 | Done |
| "Incoming requests" view | `src/app/(member)/incoming/page.tsx`, `loans.incoming` | e2e step 4 | Done |
| Nice, minimal layout | `src/components/ui/primitives.tsx`, Tailwind | Manual review; accessible landmarks and labels (the e2e uses roles and labels throughout) | Done |

## Roles and rules

| Requirement | Where | How verified | Status |
| --- | --- | --- | --- |
| Two roles, admin and user | `convex/schema.ts` (`users.role`), `convex/lib/domain.ts` | rbac.test "new users always start with the user role" | Done |
| Admin: remove any listing | `convex/tools.ts` `remove`, `canRemoveTool` | rbac.test "an admin can remove any listing, which cancels pending requests" | Done |
| Admin: view all loans | `convex/loans.ts` `listAllForAdmin`, `src/app/(member)/admin/page.tsx` | rbac.test "views only show your own side; admins see all loans" | Done |
| Admin: mark a lender as Trusted Lender | `convex/users.ts` `setTrustedLender`, admin page, `TrustedBadge.tsx` | rbac.test "only admins can mark a lender as trusted" | Done |
| User: create, edit, delete only own listings | `convex/tools.ts` `create` / `update` / `remove`, `canEditTool` | rbac.test "a user cannot edit or delete someone else's listing", "the owner can edit and remove their own listing" | Done |
| User: act only on requests involving own tools or own borrowing | `convex/lib/permissions.ts` `checkLoanAction`, `convex/loans.ts` `transition` | rbac.test "only the owner can approve...", "only the borrower can cancel", "you cannot borrow your own tool"; permissions.test | Done |
| RBAC enforced in Convex functions, not only the UI | every public function in `convex/tools.ts`, `loans.ts`, `users.ts`, `automation.ts` | The rbac tests call the Convex functions directly as other users, bypassing the UI | Done |

## Automation with n8n

| Requirement | Where | How verified | Status |
| --- | --- | --- | --- |
| At least two workflows | `n8n/workflows/` (three: request notification, overdue reminders, error handler) | Imported and published in live n8n; all three executed | Done |
| Request notification: on create or status change Convex calls an n8n webhook | `convex/lib/notify.ts`, `convex/loans.ts`, `convex/automation.ts` `deliverWebhook` | automation.test "queues a minimal payload addressed to the owner...", "notifies the borrower when the owner changes the status"; live n8n: 3 events from the e2e run, executions 2 to 4 `success`, deliveries `delivered` in Convex | Done |
| Notifies the relevant user (logged mock is fine) using only the fields it needs | `n8n/code/compose-request-notification.js`, `send-mock-notification.js` | Live n8n: owner notified on request, borrower on approve and return; three `notification:<eventId>` records `sent` on the loan | Done |
| Overdue reminders: scheduled daily | `lendloop-overdue-reminders.json` (09:00 UTC schedule + manual trigger) | Schedule node in the live workflow; run on demand with `n8n execute` (the 09:00 trigger itself was not waited for) | Done |
| Fetches overdue loans from a Convex HTTP endpoint | `convex/http.ts` `/automation/overdue-loans`, `automation.listOverdue` | automation.test "lists overdue loans with only the fields a reminder needs"; live n8n execution 5 fetched the fixture loan from `seed:overdueLoan` | Done |
| Sends a reminder to each borrower | `n8n/code/send-mock-reminder.js` | Live n8n execution 5: reminder sent to the borrower of a loan 2 days overdue; overdue list then returned `count: 0` (no double reminder) | Done |
| Writes reminder status back to Convex | `/automation/activity`, `automation.recordActivity` | Live: `reminder:<loanId>:2026-12-27` recorded `sent`; automation.test "write-back is idempotent", "a failed reminder ... is upgraded in place" | Done |
| Sign webhook payloads (HMAC) and verify on the receiving side, both directions | `convex/lib/hmac.ts`, `n8n/code/verify-convex-signature.js`, `n8n/code/sign-for-convex.js`, `convex/http.ts` | hmac.test (9 tests incl. Node parity); automation.test signature checks; live: unsigned call to the n8n webhook got 401; tampered, wrong-key and stale signatures to Convex got 401 | Done |
| Secrets in env vars / n8n, never in code or exported JSON | `convex/convex.config.ts`, `$env.LENDLOOP_*` in Code nodes, `.env.example`, `.gitignore` | Full git history scanned for secrets before publishing; workflow JSON contains no secrets or credential ids | Done |
| Idempotent write-backs | `automation.recordActivity` / `recordFailure` (keyed lookups), n8n "Skip already processed events" | automation.test idempotency tests; replaying a live write-back returned `200 {"duplicate":true}` | Done |
| Retries and an error workflow, failures visible, never silent | `deliverWebhook` (5 attempts with backoff), n8n node retries, `lendloop-error-handler.json`, `automation.health`, admin page | automation.test "retries with backoff and marks the delivery failed", "marks deliveries skipped", "surfaces failures to admins only"; live n8n: forced node error (execution 6) ran the error workflow (execution 7), recorded as `failure:6` in Convex | Done |
| (Bonus) recent automation activity on each loan, e.g. "Reminder sent 2 days ago" | `src/components/loans/ActivityList.tsx`, `loans.ts` loan view | automation.test "shows the activity on the loan for both people involved" | Done |

## Deliverables

| Requirement | Where | How verified | Status |
| --- | --- | --- | --- |
| GitHub repository with the source | github.com/bobbiejoe0/lendloop | Pushed; full history scanned for secrets (clean) | Done |
| Exported n8n workflow JSON in the repo | `n8n/workflows/` | Present; regenerated by `n8n/build-workflows.mjs` | Done |
| README: local setup incl. n8n (docker-compose) | `README.md`, `docker-compose.yml`, `.github/workflows/compose-check.yml` | CI runs `docker compose config`, `up -d n8n`, waits for `/healthz`, imports the workflows with the n8n CLI. Not yet run: GitHub Actions does not start any job on this private repository (run [52152313065](https://github.com/bobbiejoe0/lendloop/actions/runs/52152313065) ended in `startup_failure`, and so did a one-line hello-world probe workflow), which points to an account-level Actions limit for private repos rather than the workflow file | Partial: compose not yet executed anywhere |
| README: environment variables | `README.md` "Environment variables", `.env.example` | Review | Done |
| README: architecture | `README.md` "Architecture" | Review | Done |
| README: security and data-minimisation decisions | `README.md` "Security decisions", "Data minimisation" | Review | Done |
| Short note on production changes | `README.md` "What I would change for production" | Review | Done |

## Gaps, stated plainly

1. `docker-compose.yml` has not been executed yet. Docker is not installed on
   the development machine, and the CI workflow that boots it
   (`.github/workflows/compose-check.yml`) cannot start while the repository
   is private on this account. It should run automatically on the next push
   once the repository is public (public repositories get free Actions
   minutes), or after the account's Actions billing for private repos is
   sorted out. The same n8n version (2.50.20) and the same environment
   variables were verified live from npm.
2. The overdue workflow ran live on demand (`n8n execute`), not by waiting
   for its 09:00 UTC schedule trigger.
