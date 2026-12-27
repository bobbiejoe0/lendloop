import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";
import {
  activityKindValidator,
  activityStatusValidator,
  categoryValidator,
  conditionValidator,
  loanEventTypeValidator,
  loanStatusValidator,
  roleValidator,
} from "./lib/domain";

export default defineSchema({
  /** One row per Clerk user. Role and trust flags live here, never in the client. */
  users: defineTable({
    tokenIdentifier: v.string(),
    name: v.string(),
    // Only stored when Clerk puts a verified email claim in the session token.
    email: v.optional(v.string()),
    role: roleValidator,
    isTrustedLender: v.boolean(),
  }).index("by_token", ["tokenIdentifier"]),

  /** A tool a neighbour is willing to lend. Removal is a soft delete so loan history stays intact. */
  tools: defineTable({
    ownerId: v.id("users"),
    name: v.string(),
    category: categoryValidator,
    condition: conditionValidator,
    description: v.string(),
    status: v.union(v.literal("listed"), v.literal("removed")),
    removedAt: v.optional(v.number()),
    removedBy: v.optional(v.id("users")),
  })
    .index("by_owner", ["ownerId"])
    .index("by_status_category", ["status", "category"]),

  /** A borrow request. It becomes a loan once approved. Dates are ISO "YYYY-MM-DD". */
  loans: defineTable({
    toolId: v.id("tools"),
    ownerId: v.id("users"), // denormalised from the tool for indexed "incoming" lookups
    borrowerId: v.id("users"),
    startDate: v.string(),
    endDate: v.string(),
    note: v.optional(v.string()),
    status: loanStatusValidator,
    decidedAt: v.optional(v.number()),
    returnedAt: v.optional(v.number()),
    cancelledAt: v.optional(v.number()),
  })
    .index("by_tool_status", ["toolId", "status"])
    .index("by_owner", ["ownerId"])
    .index("by_borrower", ["borrowerId"])
    .index("by_status_end", ["status", "endDate"]),

  /**
   * Outbox for Convex -> n8n webhooks. Stores the exact minimal payload so that
   * retries resend the same event (same eventId = this row's _id).
   */
  webhookDeliveries: defineTable({
    loanId: v.id("loans"),
    eventType: loanEventTypeValidator,
    payload: v.object({
      type: loanEventTypeValidator,
      occurredAt: v.string(),
      loan: v.object({
        id: v.string(),
        status: loanStatusValidator,
        startDate: v.string(),
        endDate: v.string(),
      }),
      tool: v.object({ name: v.string() }),
      recipient: v.object({
        id: v.string(),
        name: v.string(),
        email: v.union(v.string(), v.null()),
      }),
    }),
    status: v.union(
      v.literal("pending"),
      v.literal("delivered"),
      v.literal("failed"),
      v.literal("skipped"),
    ),
    attempts: v.number(),
    lastError: v.optional(v.string()),
    deliveredAt: v.optional(v.number()),
  }).index("by_status", ["status"]),

  /**
   * Automation activity written back by n8n ("Reminder sent", "Owner notified").
   * `idempotencyKey` is unique (enforced in the write-back mutation), so retries never duplicate.
   */
  automationEvents: defineTable({
    loanId: v.id("loans"),
    kind: activityKindValidator,
    status: activityStatusValidator,
    idempotencyKey: v.string(),
    channel: v.optional(v.string()),
    detail: v.optional(v.string()),
    occurredAt: v.number(),
  })
    .index("by_key", ["idempotencyKey"])
    .index("by_loan", ["loanId", "occurredAt"]),

  /** Failed n8n executions reported by the n8n error workflow, so failures are never silent. */
  automationFailures: defineTable({
    idempotencyKey: v.string(),
    workflow: v.string(),
    executionId: v.string(),
    node: v.optional(v.string()),
    message: v.string(),
    occurredAt: v.number(),
  }).index("by_key", ["idempotencyKey"]),
});
