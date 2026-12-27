import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../_generated/api";
import { SIGNATURE_HEADER, TIMESTAMP_HEADER, signRequest, verifySignature } from "../lib/hmac";
import { TEST_SECRETS, isoDay, listTool, setup, signUp, type TestBackend } from "./test.setup";

/**
 * The n8n integration contract, tested from the Convex side:
 *  - HTTP endpoints reject anything not signed with N8N_TO_CONVEX_SECRET
 *  - overdue list returns only what a reminder needs
 *  - write-backs are idempotent, so n8n retries never duplicate records
 *  - outgoing webhooks are signed, minimal, and retried on failure
 */

const NOW = new Date("2026-12-27T09:00:00Z");

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  vi.stubEnv("N8N_TO_CONVEX_SECRET", TEST_SECRETS.n8nToConvex);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

async function signedPost(t: TestBackend, path: string, payload: unknown, secret = TEST_SECRETS.n8nToConvex) {
  const body = JSON.stringify(payload);
  return await t.fetch(path, {
    method: "POST",
    headers: { "content-type": "application/json", ...(await signRequest(secret, body)) },
    body,
  });
}

/** An approved loan that ended `daysAgo` days ago and was never returned. */
async function overdueLoan(t: TestBackend) {
  const alice = await signUp(t, "alice");
  const bob = await signUp(t, "bob");
  const toolId = await listTool(alice.as, "Extension ladder");
  const loanId = await bob.as.mutation(api.loans.request, { toolId, startDate: isoDay(0), endDate: isoDay(1) });
  await alice.as.mutation(api.loans.approve, { loanId });
  // Travel forward in time so the loan is now 3 days overdue.
  vi.setSystemTime(new Date(NOW.getTime() + 4 * 86_400_000));
  return { loanId, bob };
}

describe("HTTP endpoints: signature checks", () => {
  it("rejects unsigned requests", async () => {
    const t = setup();
    const res = await t.fetch("/automation/overdue-loans", { method: "POST", body: "{}" });
    expect(res.status).toBe(401);
  });

  it("rejects requests signed with the wrong secret", async () => {
    const t = setup();
    const res = await signedPost(t, "/automation/overdue-loans", {}, "wrong-secret-0123456789abcdef0123456");
    expect(res.status).toBe(401);
  });

  it("rejects a replayed request outside the time window", async () => {
    const t = setup();
    const body = "{}";
    const headers = await signRequest(TEST_SECRETS.n8nToConvex, body, NOW.getTime() - 10 * 60_000);
    const res = await t.fetch("/automation/overdue-loans", { method: "POST", headers, body });
    expect(res.status).toBe(401);
  });

  it("rejects a body that was changed after signing", async () => {
    const t = setup();
    const headers = await signRequest(TEST_SECRETS.n8nToConvex, '{"limit":5}');
    const res = await t.fetch("/automation/overdue-loans", { method: "POST", headers, body: '{"limit":99}' });
    expect(res.status).toBe(401);
  });

  it("returns 503 when the shared secret is not configured", async () => {
    vi.stubEnv("N8N_TO_CONVEX_SECRET", "");
    const t = setup();
    const res = await signedPost(t, "/automation/overdue-loans", {});
    expect(res.status).toBe(503);
  });

  it("rejects unknown fields (strict schemas)", async () => {
    const t = setup();
    const res = await signedPost(t, "/automation/overdue-loans", { limit: 5, sql: "drop table" });
    expect(res.status).toBe(400);
  });
});

describe("overdue reminders", () => {
  it("lists overdue loans with only the fields a reminder needs", async () => {
    const t = setup();
    const { loanId } = await overdueLoan(t);
    const res = await signedPost(t, "/automation/overdue-loans", {});
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.asOf).toBe("2026-12-31");
    expect(data.loans).toEqual([
      {
        loanId,
        reminderKey: `reminder:${loanId}:2026-12-31`,
        toolName: "Extension ladder",
        endDate: "2026-12-28",
        daysOverdue: 3,
        borrower: { id: expect.any(String), name: "bob", email: null },
      },
    ]);
  });

  it("the seed:overdueLoan fixture creates a loan the overdue endpoint returns", async () => {
    const t = setup();
    await t.mutation(internal.seed.demo, {});
    const created = await t.mutation(internal.seed.overdueLoan, { daysOverdue: 2 });
    expect(created.endDate).toBe("2026-12-25"); // NOW is 2026-12-27
    const res = await signedPost(t, "/automation/overdue-loans", {});
    const data = await res.json();
    expect(data.loans).toEqual([
      expect.objectContaining({ loanId: created.loanId, daysOverdue: 2, toolName: created.toolName }),
    ]);
  });

  it("write-back is idempotent: a retried reminder is recorded once", async () => {
    const t = setup();
    const { loanId } = await overdueLoan(t);
    const writeBack = {
      idempotencyKey: `reminder:${loanId}:2026-12-31`,
      loanId,
      kind: "reminder",
      status: "sent",
      channel: "mock-email",
    };

    const first = await signedPost(t, "/automation/activity", writeBack);
    const second = await signedPost(t, "/automation/activity", writeBack);
    expect(first.status).toBe(201);
    expect(second.status).toBe(200);
    expect(await second.json()).toEqual({ ok: true, duplicate: true });

    const events = await t.run((ctx) => ctx.db.query("automationEvents").collect());
    expect(events).toHaveLength(1);
  });

  it("a loan reminded today is not returned again, so re-runs never double-remind", async () => {
    const t = setup();
    const { loanId } = await overdueLoan(t);
    await signedPost(t, "/automation/activity", {
      idempotencyKey: `reminder:${loanId}:2026-12-31`,
      loanId,
      kind: "reminder",
      status: "sent",
    });
    const res = await signedPost(t, "/automation/overdue-loans", {});
    expect((await res.json()).loans).toEqual([]);
  });

  it("a failed reminder stays listed and is upgraded in place when a retry succeeds", async () => {
    const t = setup();
    const { loanId } = await overdueLoan(t);
    const key = `reminder:${loanId}:2026-12-31`;
    await signedPost(t, "/automation/activity", { idempotencyKey: key, loanId, kind: "reminder", status: "failed" });
    expect((await (await signedPost(t, "/automation/overdue-loans", {})).json()).loans).toHaveLength(1);

    await signedPost(t, "/automation/activity", { idempotencyKey: key, loanId, kind: "reminder", status: "sent" });
    const events = await t.run((ctx) => ctx.db.query("automationEvents").collect());
    expect(events).toHaveLength(1);
    expect(events[0].status).toBe("sent");
  });

  it("shows the activity on the loan for both people involved", async () => {
    const t = setup();
    const { loanId, bob } = await overdueLoan(t);
    await signedPost(t, "/automation/activity", {
      idempotencyKey: `reminder:${loanId}:2026-12-31`,
      loanId,
      kind: "reminder",
      status: "sent",
      occurredAt: "2026-12-29T09:00:00.000Z",
    });
    const [mine] = await bob.as.query(api.loans.myRequests, {});
    expect(mine.activity).toEqual([
      expect.objectContaining({ kind: "reminder", status: "sent", occurredAt: Date.parse("2026-12-29T09:00:00Z") }),
    ]);
  });

  it("rejects write-backs for unknown loans and malformed keys", async () => {
    const t = setup();
    const unknown = await signedPost(t, "/automation/activity", {
      idempotencyKey: "reminder:nope:2026-12-31",
      loanId: "not-a-real-id",
      kind: "reminder",
      status: "sent",
    });
    expect(unknown.status).toBe(404);
    const badKey = await signedPost(t, "/automation/activity", {
      idempotencyKey: "DROP TABLE; --",
      loanId: "x",
      kind: "reminder",
      status: "sent",
    });
    expect(badKey.status).toBe(400);
  });
});

describe("error workflow write-back", () => {
  it("records each failed execution once", async () => {
    const t = setup();
    const failure = {
      idempotencyKey: "failure:exec-42",
      workflow: "LendLoop: overdue reminders",
      executionId: "exec-42",
      node: "Fetch overdue loans",
      message: "Request failed with status code 502",
    };
    expect((await signedPost(t, "/automation/failures", failure)).status).toBe(201);
    expect((await signedPost(t, "/automation/failures", failure)).status).toBe(200);
    const rows = await t.run((ctx) => ctx.db.query("automationFailures").collect());
    expect(rows).toHaveLength(1);
  });
});

describe("Convex -> n8n request notifications", () => {
  async function requestLoan(t: TestBackend) {
    const alice = await signUp(t, "alice");
    const bob = await signUp(t, "bob");
    const toolId = await listTool(alice.as, "Stand mixer");
    const loanId = await bob.as.mutation(api.loans.request, {
      toolId,
      startDate: isoDay(1),
      endDate: isoDay(2),
      note: "For a birthday cake, my phone is 555 0101",
    });
    return { alice, bob, loanId };
  }

  async function onlyDelivery(t: TestBackend) {
    const rows = await t.run((ctx) => ctx.db.query("webhookDeliveries").collect());
    expect(rows).toHaveLength(1);
    return rows[0];
  }

  it("queues a minimal payload addressed to the owner when a request is created", async () => {
    const t = setup();
    const { alice, loanId } = await requestLoan(t);
    const delivery = await onlyDelivery(t);
    expect(delivery.payload).toEqual({
      type: "loan.requested",
      occurredAt: expect.stringMatching(/^2026-12-27T09:00:00/),
      loan: { id: loanId, status: "pending", startDate: isoDay(1), endDate: isoDay(2) },
      tool: { name: "Stand mixer" },
      recipient: { id: alice.userId, name: "alice", email: null },
    });
    // The borrower's identity and private note are never sent to n8n.
    expect(JSON.stringify(delivery.payload)).not.toContain("bob");
    expect(JSON.stringify(delivery.payload)).not.toContain("555");
  });

  it("notifies the borrower when the owner changes the status", async () => {
    const t = setup();
    const { alice, bob, loanId } = await requestLoan(t);
    await alice.as.mutation(api.loans.decline, { loanId });
    const rows = await t.run((ctx) => ctx.db.query("webhookDeliveries").collect());
    const declined = rows.find((row) => row.eventType === "loan.declined");
    expect(declined?.payload.recipient.id).toBe(bob.userId);
  });

  it("signs the outgoing request so n8n can verify it", async () => {
    vi.stubEnv("N8N_REQUEST_WEBHOOK_URL", "https://n8n.test/webhook/lendloop-request");
    vi.stubEnv("CONVEX_TO_N8N_SECRET", TEST_SECRETS.convexToN8n);
    const fetchMock = vi.fn(async () => new Response("ok", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    const t = setup();
    await requestLoan(t);
    const delivery = await onlyDelivery(t);
    await t.action(internal.automation.deliverWebhook, { deliveryId: delivery._id });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    const headers = init.headers as Record<string, string>;
    expect(url).toBe("https://n8n.test/webhook/lendloop-request");
    expect(headers["x-lendloop-event-id"]).toBe(delivery._id);
    await expect(
      verifySignature({
        secret: TEST_SECRETS.convexToN8n,
        body: init.body as string,
        timestamp: headers[TIMESTAMP_HEADER],
        signature: headers[SIGNATURE_HEADER],
      }),
    ).resolves.toEqual({ ok: true });
    expect(JSON.parse(init.body as string).eventId).toBe(delivery._id);
    expect((await onlyDelivery(t)).status).toBe("delivered");

    // Running the same delivery again does not send it twice.
    await t.action(internal.automation.deliverWebhook, { deliveryId: delivery._id });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("retries with backoff and marks the delivery failed after the last attempt", async () => {
    vi.stubEnv("N8N_REQUEST_WEBHOOK_URL", "https://n8n.test/webhook/lendloop-request");
    vi.stubEnv("CONVEX_TO_N8N_SECRET", TEST_SECRETS.convexToN8n);
    const fetchMock = vi.fn(async () => new Response("boom", { status: 502 }));
    vi.stubGlobal("fetch", fetchMock);

    const t = setup();
    await requestLoan(t);
    await t.finishAllScheduledFunctions(vi.runAllTimers);

    const delivery = await onlyDelivery(t);
    expect(fetchMock).toHaveBeenCalledTimes(5);
    expect(delivery).toMatchObject({ status: "failed", attempts: 5, lastError: "n8n responded 502" });
  });

  it("marks deliveries skipped (not lost silently) when n8n is not configured", async () => {
    const t = setup();
    await requestLoan(t);
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect((await onlyDelivery(t)).status).toBe("skipped");
  });

  it("surfaces failures to admins only", async () => {
    const t = setup();
    const admin = await signUp(t, "ada", "admin");
    const user = await signUp(t, "bob");
    await expect(user.as.query(api.automation.health, {})).rejects.toThrow();
    const health = await admin.as.query(api.automation.health, {});
    expect(health).toEqual({ deliveries: [], failures: [] });
  });
});

