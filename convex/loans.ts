import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { daysBetween, isIsoDate, rangesOverlap, toIsoDate } from "./lib/dates";
import { LIMITS, type LoanEventType } from "./lib/domain";
import { appError } from "./lib/errors";
import { cleanText } from "./lib/input";
import { enqueueLoanEvent } from "./lib/notify";
import { canRequestTool, checkLoanAction, type LoanAction } from "./lib/permissions";
import { requireAdmin, requireViewer } from "./lib/viewer";

const MAX_LOANS = 200;
const DAY_MS = 24 * 60 * 60 * 1000;

// ---------------------------------------------------------------------------
// Mutations
// ---------------------------------------------------------------------------

/** Ask to borrow someone else's tool for an inclusive date range. */
export const request = mutation({
  args: {
    toolId: v.id("tools"),
    startDate: v.string(),
    endDate: v.string(),
    note: v.optional(v.string()),
  },
  handler: async (ctx, { toolId, startDate, endDate, note }) => {
    const viewer = await requireViewer(ctx);
    validateRange(startDate, endDate, Date.now());

    const tool = await ctx.db.get("tools", toolId);
    if (!tool || tool.status !== "listed") throw appError("NOT_FOUND", "Listing not found.");
    if (!canRequestTool(viewer, tool)) {
      throw appError("FORBIDDEN", "You cannot borrow your own tool.");
    }

    const pending = await loansForTool(ctx, toolId, "pending");
    if (pending.some((loan) => loan.borrowerId === viewer._id)) {
      throw appError("CONFLICT", "You already have a pending request for this tool.");
    }
    await assertNoApprovedOverlap(ctx, toolId, { startDate, endDate });

    const cleanNote = note
      ? cleanText(note, "Note", { max: LIMITS.requestNote, required: false })
      : "";
    const loanId = await ctx.db.insert("loans", {
      toolId,
      ownerId: tool.ownerId,
      borrowerId: viewer._id,
      startDate,
      endDate,
      status: "pending",
      ...(cleanNote ? { note: cleanNote } : {}),
    });

    const loan = (await ctx.db.get("loans", loanId))!;
    await enqueueLoanEvent(ctx, { loan, type: "loan.requested", recipientId: tool.ownerId });
    return loanId;
  },
});

export const approve = mutation({
  args: { loanId: v.id("loans") },
  handler: (ctx, { loanId }) => transition(ctx, loanId, "approve"),
});

export const decline = mutation({
  args: { loanId: v.id("loans") },
  handler: (ctx, { loanId }) => transition(ctx, loanId, "decline"),
});

export const cancel = mutation({
  args: { loanId: v.id("loans") },
  handler: (ctx, { loanId }) => transition(ctx, loanId, "cancel"),
});

export const markReturned = mutation({
  args: { loanId: v.id("loans") },
  handler: (ctx, { loanId }) => transition(ctx, loanId, "markReturned"),
});

const EVENT_FOR_ACTION: Record<LoanAction, LoanEventType> = {
  approve: "loan.approved",
  decline: "loan.declined",
  cancel: "loan.cancelled",
  markReturned: "loan.returned",
};

/**
 * The single path through which a loan changes status:
 * authorise (pure rule) -> check business constraints -> write -> queue event.
 * Runs in one Convex transaction, so two owners clicking "approve" on
 * overlapping requests at once cannot both succeed.
 */
async function transition(ctx: MutationCtx, loanId: Id<"loans">, action: LoanAction) {
  const viewer = await requireViewer(ctx);
  const loan = await ctx.db.get("loans", loanId);
  if (!loan) throw appError("NOT_FOUND", "Request not found.");

  const check = checkLoanAction(viewer, loan, action);
  if (!check.ok) {
    throw check.reason === "forbidden"
      ? appError("FORBIDDEN", "You can only act on requests involving your own tools or borrowing.")
      : appError("CONFLICT", `This request is already ${loan.status}.`);
  }

  if (action === "approve") {
    await assertNoApprovedOverlap(ctx, loan.toolId, loan);
  }

  const now = Date.now();
  const timestamps =
    action === "markReturned"
      ? { returnedAt: now }
      : action === "cancel"
        ? { cancelledAt: now }
        : { decidedAt: now };
  await ctx.db.patch("loans", loanId, { status: check.to, ...timestamps });

  // Notify the other party: the borrower hears about owner decisions, the owner about cancellations.
  const recipientId = action === "cancel" ? loan.ownerId : loan.borrowerId;
  await enqueueLoanEvent(ctx, {
    loan: { ...loan, status: check.to },
    type: EVENT_FOR_ACTION[action],
    recipientId,
  });
}

function validateRange(startDate: string, endDate: string, nowMs: number) {
  if (!isIsoDate(startDate) || !isIsoDate(endDate)) {
    throw appError("INVALID", "Dates must be valid calendar dates.");
  }
  if (endDate < startDate) throw appError("INVALID", "The end date must be on or after the start date.");
  // One day of slack so neighbours in any time zone can pick their local "today".
  const earliest = toIsoDate(nowMs - DAY_MS);
  if (startDate < earliest) throw appError("INVALID", "The start date cannot be in the past.");
  if (daysBetween(toIsoDate(nowMs), startDate) > LIMITS.maxAdvanceDays) {
    throw appError("INVALID", `Requests can be made up to ${LIMITS.maxAdvanceDays} days ahead.`);
  }
  if (daysBetween(startDate, endDate) + 1 > LIMITS.maxLoanDays) {
    throw appError("INVALID", `A loan can last at most ${LIMITS.maxLoanDays} days.`);
  }
}

async function loansForTool(ctx: QueryCtx, toolId: Id<"tools">, status: Doc<"loans">["status"]) {
  return await ctx.db
    .query("loans")
    .withIndex("by_tool_status", (q) => q.eq("toolId", toolId).eq("status", status))
    .take(100);
}

async function assertNoApprovedOverlap(
  ctx: QueryCtx,
  toolId: Id<"tools">,
  range: { startDate: string; endDate: string },
) {
  const approved = await loansForTool(ctx, toolId, "approved");
  if (approved.some((loan) => rangesOverlap(loan, range))) {
    throw appError("CONFLICT", "Those dates overlap with an approved loan for this tool.");
  }
}

// ---------------------------------------------------------------------------
// Queries
// ---------------------------------------------------------------------------

/** "My requests": loans where the caller is the borrower. */
export const myRequests = query({
  args: {},
  handler: async (ctx) => {
    const viewer = await requireViewer(ctx);
    const loans = await ctx.db
      .query("loans")
      .withIndex("by_borrower", (q) => q.eq("borrowerId", viewer._id))
      .order("desc")
      .take(MAX_LOANS);
    return await Promise.all(loans.map((loan) => toLoanView(ctx, loan, "owner")));
  },
});

/** "Incoming requests": loans for tools the caller owns. */
export const incoming = query({
  args: {},
  handler: async (ctx) => {
    const viewer = await requireViewer(ctx);
    const loans = await ctx.db
      .query("loans")
      .withIndex("by_owner", (q) => q.eq("ownerId", viewer._id))
      .order("desc")
      .take(MAX_LOANS);
    return await Promise.all(loans.map((loan) => toLoanView(ctx, loan, "borrower")));
  },
});

/** Admin: every loan in the system, with both parties. */
export const listAllForAdmin = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx);
    const loans = await ctx.db.query("loans").order("desc").take(MAX_LOANS);
    return await Promise.all(
      loans.map(async (loan) => {
        const [view, owner] = await Promise.all([
          toLoanView(ctx, loan, "borrower"),
          ctx.db.get("users", loan.ownerId),
        ]);
        return { ...view, owner: { name: owner?.name ?? "Unknown" } };
      }),
    );
  },
});

/**
 * Shape a loan for the UI. `counterpartRole` says whose name to show:
 * borrowers see the owner, owners see the borrower. Nothing else about the
 * other person is returned.
 */
async function toLoanView(ctx: QueryCtx, loan: Doc<"loans">, counterpartRole: "owner" | "borrower") {
  const counterpartId = counterpartRole === "owner" ? loan.ownerId : loan.borrowerId;
  const [tool, counterpart, activity] = await Promise.all([
    ctx.db.get("tools", loan.toolId),
    ctx.db.get("users", counterpartId),
    ctx.db
      .query("automationEvents")
      .withIndex("by_loan", (q) => q.eq("loanId", loan._id))
      .order("desc")
      .take(5),
  ]);
  return {
    _id: loan._id,
    _creationTime: loan._creationTime,
    status: loan.status,
    startDate: loan.startDate,
    endDate: loan.endDate,
    note: loan.note ?? null,
    returnedAt: loan.returnedAt ?? null,
    tool: { name: tool?.name ?? "Removed tool", removed: tool?.status !== "listed" },
    counterpart: {
      role: counterpartRole,
      name: counterpart?.name ?? "A neighbour",
      isTrustedLender: counterpart?.isTrustedLender ?? false,
    },
    activity: activity.map(({ _id, kind, status, channel, occurredAt }) => ({
      _id,
      kind,
      status,
      channel: channel ?? null,
      occurredAt,
    })),
  };
}

export type LoanView = Awaited<ReturnType<typeof toLoanView>>;
