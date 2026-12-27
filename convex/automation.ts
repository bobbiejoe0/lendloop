import { v } from "convex/values";
import { internal } from "./_generated/api";
import {
  env,
  internalAction,
  internalMutation,
  internalQuery,
  query,
} from "./_generated/server";
import { daysBetween } from "./lib/dates";
import { activityKindValidator, activityStatusValidator } from "./lib/domain";
import { signRequest } from "./lib/hmac";
import { requireAdmin } from "./lib/viewer";

/**
 * Everything that crosses the Convex <-> n8n boundary lives here.
 *
 *  Convex -> n8n : deliverWebhook (signed POST, retried with backoff, outbox status)
 *  n8n -> Convex : listOverdue / recordActivity / recordFailure, called from
 *                  the HMAC-verified HTTP routes in http.ts
 */

/** Delays before attempts 2..5. After the last one the delivery is marked failed. */
export const RETRY_DELAYS_MS = [5_000, 30_000, 120_000, 600_000];
export const MAX_ATTEMPTS = RETRY_DELAYS_MS.length + 1;
const REQUEST_TIMEOUT_MS = 10_000;

// ---------------------------------------------------------------------------
// Convex -> n8n: request notifications
// ---------------------------------------------------------------------------

export const deliverWebhook = internalAction({
  args: { deliveryId: v.id("webhookDeliveries") },
  handler: async (ctx, { deliveryId }) => {
    const delivery = await ctx.runQuery(internal.automation.getDelivery, { deliveryId });
    // Already handled (e.g. a duplicate schedule): sending again would duplicate the notification.
    if (!delivery || delivery.status !== "pending") return;

    const url = env.N8N_REQUEST_WEBHOOK_URL;
    const secret = env.CONVEX_TO_N8N_SECRET;
    if (!url || !secret) {
      await ctx.runMutation(internal.automation.markDelivery, {
        deliveryId,
        outcome: "skipped",
        error: "n8n is not configured (N8N_REQUEST_WEBHOOK_URL / CONVEX_TO_N8N_SECRET).",
      });
      return;
    }

    // The row id doubles as a stable event id, so n8n can de-duplicate retries.
    const body = JSON.stringify({ eventId: deliveryId, ...delivery.payload });
    let error: string | null = null;
    try {
      const response = await fetch(url, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-lendloop-event-id": deliveryId,
          ...(await signRequest(secret, body)),
        },
        body,
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      if (!response.ok) error = `n8n responded ${response.status}`;
    } catch (err) {
      error = err instanceof Error ? err.message : "Network error";
    }

    if (error === null) {
      await ctx.runMutation(internal.automation.markDelivery, { deliveryId, outcome: "delivered" });
      return;
    }

    const attempts = delivery.attempts + 1;
    if (attempts < MAX_ATTEMPTS) {
      await ctx.runMutation(internal.automation.markDelivery, {
        deliveryId,
        outcome: "retry",
        error,
      });
      await ctx.scheduler.runAfter(RETRY_DELAYS_MS[attempts - 1], internal.automation.deliverWebhook, {
        deliveryId,
      });
    } else {
      console.error(`Webhook delivery ${deliveryId} failed after ${attempts} attempts: ${error}`);
      await ctx.runMutation(internal.automation.markDelivery, { deliveryId, outcome: "failed", error });
    }
  },
});

export const getDelivery = internalQuery({
  args: { deliveryId: v.id("webhookDeliveries") },
  handler: (ctx, { deliveryId }) => ctx.db.get("webhookDeliveries", deliveryId),
});

export const markDelivery = internalMutation({
  args: {
    deliveryId: v.id("webhookDeliveries"),
    outcome: v.union(
      v.literal("delivered"),
      v.literal("retry"),
      v.literal("failed"),
      v.literal("skipped"),
    ),
    error: v.optional(v.string()),
  },
  handler: async (ctx, { deliveryId, outcome, error }) => {
    const delivery = await ctx.db.get("webhookDeliveries", deliveryId);
    if (!delivery) return;
    const attempts = outcome === "skipped" ? delivery.attempts : delivery.attempts + 1;
    const lastError = error?.slice(0, 300);
    if (outcome === "delivered") {
      await ctx.db.patch("webhookDeliveries", deliveryId, {
        status: "delivered",
        attempts,
        deliveredAt: Date.now(),
      });
    } else if (outcome === "retry") {
      await ctx.db.patch("webhookDeliveries", deliveryId, { attempts, lastError });
    } else {
      await ctx.db.patch("webhookDeliveries", deliveryId, { status: outcome, attempts, lastError });
    }
  },
});

// ---------------------------------------------------------------------------
// n8n -> Convex: overdue reminders and write-backs (called from http.ts)
// ---------------------------------------------------------------------------

export const reminderKey = (loanId: string, today: string) => `reminder:${loanId}:${today}`;

/**
 * Approved loans whose end date has passed and that have not had a successful
 * reminder today. Because already-reminded loans are excluded, a retried or
 * re-run workflow never reminds the same borrower twice in one day.
 * Only the fields the reminder needs are returned.
 */
export const listOverdue = internalQuery({
  args: { today: v.string(), limit: v.number() },
  handler: async (ctx, { today, limit }) => {
    const overdue = await ctx.db
      .query("loans")
      .withIndex("by_status_end", (q) => q.eq("status", "approved").lt("endDate", today))
      .take(500);

    const items = [];
    for (const loan of overdue) {
      if (items.length >= limit) break;
      const key = reminderKey(loan._id, today);
      const already = await ctx.db
        .query("automationEvents")
        .withIndex("by_key", (q) => q.eq("idempotencyKey", key))
        .unique();
      if (already?.status === "sent") continue;

      const [tool, borrower] = await Promise.all([
        ctx.db.get("tools", loan.toolId),
        ctx.db.get("users", loan.borrowerId),
      ]);
      if (!tool || !borrower) continue;
      items.push({
        loanId: loan._id,
        reminderKey: key,
        toolName: tool.name,
        endDate: loan.endDate,
        daysOverdue: daysBetween(loan.endDate, today),
        borrower: { id: borrower._id, name: borrower.name, email: borrower.email ?? null },
      });
    }
    return items;
  },
});

export type RecordActivityResult =
  | { ok: true; duplicate: boolean }
  | { ok: false; error: "unknown_loan" };

/**
 * Idempotent write-back. The idempotency key is unique: a repeated call with the
 * same key returns `duplicate: true` and changes nothing, except that a
 * "failed" record may be upgraded to "sent" when a later retry succeeds.
 * Mutations are serialisable transactions, so two racing retries cannot both insert.
 */
export const recordActivity = internalMutation({
  args: {
    idempotencyKey: v.string(),
    loanId: v.string(),
    kind: activityKindValidator,
    status: activityStatusValidator,
    channel: v.optional(v.string()),
    detail: v.optional(v.string()),
    occurredAt: v.optional(v.number()),
  },
  handler: async (ctx, args): Promise<RecordActivityResult> => {
    const loanId = ctx.db.normalizeId("loans", args.loanId);
    const loan = loanId ? await ctx.db.get("loans", loanId) : null;
    if (!loanId || !loan) return { ok: false, error: "unknown_loan" };

    const existing = await ctx.db
      .query("automationEvents")
      .withIndex("by_key", (q) => q.eq("idempotencyKey", args.idempotencyKey))
      .unique();
    const occurredAt = args.occurredAt ?? Date.now();

    if (existing) {
      if (existing.status === "failed" && args.status === "sent") {
        await ctx.db.patch("automationEvents", existing._id, {
          status: "sent",
          occurredAt,
          detail: args.detail,
        });
      }
      return { ok: true, duplicate: true };
    }

    await ctx.db.insert("automationEvents", {
      loanId,
      kind: args.kind,
      status: args.status,
      idempotencyKey: args.idempotencyKey,
      channel: args.channel,
      detail: args.detail,
      occurredAt,
    });
    return { ok: true, duplicate: false };
  },
});

/** Called by the n8n error workflow. Idempotent on the execution id. */
export const recordFailure = internalMutation({
  args: {
    idempotencyKey: v.string(),
    workflow: v.string(),
    executionId: v.string(),
    node: v.optional(v.string()),
    message: v.string(),
    occurredAt: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const existing = await ctx.db
      .query("automationFailures")
      .withIndex("by_key", (q) => q.eq("idempotencyKey", args.idempotencyKey))
      .unique();
    if (existing) return { ok: true as const, duplicate: true };
    await ctx.db.insert("automationFailures", {
      ...args,
      occurredAt: args.occurredAt ?? Date.now(),
    });
    return { ok: true as const, duplicate: false };
  },
});

// ---------------------------------------------------------------------------
// Admin visibility
// ---------------------------------------------------------------------------

/** Admin: anything that did not go smoothly, so failures are never silent. */
export const health = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx);
    const [failedDeliveries, skippedDeliveries, pendingDeliveries, failures] = await Promise.all([
      ctx.db.query("webhookDeliveries").withIndex("by_status", (q) => q.eq("status", "failed")).order("desc").take(20),
      ctx.db.query("webhookDeliveries").withIndex("by_status", (q) => q.eq("status", "skipped")).order("desc").take(5),
      ctx.db.query("webhookDeliveries").withIndex("by_status", (q) => q.eq("status", "pending")).order("desc").take(20),
      ctx.db.query("automationFailures").order("desc").take(20),
    ]);
    const deliveryView = (d: (typeof failedDeliveries)[number]) => ({
      _id: d._id,
      eventType: d.eventType,
      status: d.status,
      attempts: d.attempts,
      lastError: d.lastError ?? null,
      createdAt: d._creationTime,
    });
    return {
      deliveries: [...failedDeliveries, ...pendingDeliveries, ...skippedDeliveries].map(deliveryView),
      failures: failures.map((f) => ({
        _id: f._id,
        workflow: f.workflow,
        executionId: f.executionId,
        node: f.node ?? null,
        message: f.message,
        occurredAt: f.occurredAt,
      })),
    };
  },
});
