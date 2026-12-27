import { v } from "convex/values";
import type { Doc } from "./_generated/dataModel";
import { mutation, query, type QueryCtx } from "./_generated/server";
import { getToolAvailability } from "./lib/availability";
import { isIsoDate } from "./lib/dates";
import { categoryValidator, conditionValidator, type Category } from "./lib/domain";
import { appError } from "./lib/errors";
import { cleanToolInput } from "./lib/input";
import { enqueueLoanEvent } from "./lib/notify";
import { canEditTool, canRemoveTool } from "./lib/permissions";
import { requireViewer } from "./lib/viewer";

const MAX_TOOLS = 200;

function assertToday(today: string) {
  if (!isIsoDate(today)) throw appError("INVALID", "Invalid date.");
}

async function listedTools(ctx: QueryCtx, category?: Category) {
  return await ctx.db
    .query("tools")
    .withIndex("by_status_category", (q) =>
      category ? q.eq("status", "listed").eq("category", category) : q.eq("status", "listed"),
    )
    .order("desc")
    .take(MAX_TOOLS);
}

/**
 * Public, unauthenticated list for the landing page.
 * Data minimisation: returns ONLY name and category of tools that are
 * available right now. No ids, owners, descriptions or loan details.
 */
export const listPublic = query({
  args: { today: v.string() },
  handler: async (ctx, { today }) => {
    assertToday(today);
    const tools = await listedTools(ctx);
    const result: { name: string; category: Category }[] = [];
    for (const tool of tools) {
      const { availability } = await getToolAvailability(ctx, tool._id, today);
      if (availability.status === "available") {
        result.push({ name: tool.name, category: tool.category });
      }
    }
    return result;
  },
});

/** Signed-in browse view: every listed tool with availability, filterable by category. */
export const browse = query({
  args: { today: v.string(), category: v.optional(categoryValidator) },
  handler: async (ctx, { today, category }) => {
    assertToday(today);
    const viewer = await requireViewer(ctx);
    const tools = await listedTools(ctx, category);

    return await Promise.all(
      tools.map(async (tool) => {
        const [owner, { availability, booked }, myPending] = await Promise.all([
          ctx.db.get("users", tool.ownerId),
          getToolAvailability(ctx, tool._id, today),
          ctx.db
            .query("loans")
            .withIndex("by_tool_status", (q) => q.eq("toolId", tool._id).eq("status", "pending"))
            .take(50)
            .then((loans) => loans.some((loan) => loan.borrowerId === viewer._id)),
        ]);
        return {
          ...publicToolFields(tool),
          owner: {
            name: owner?.name ?? "A neighbour",
            isTrustedLender: owner?.isTrustedLender ?? false,
          },
          isMine: tool.ownerId === viewer._id,
          availability,
          booked,
          hasPendingRequestFromMe: myPending,
        };
      }),
    );
  },
});

/** "My listings": the caller's own tools with availability and pending request counts. */
export const myListings = query({
  args: { today: v.string() },
  handler: async (ctx, { today }) => {
    assertToday(today);
    const viewer = await requireViewer(ctx);
    const tools = await ctx.db
      .query("tools")
      .withIndex("by_owner", (q) => q.eq("ownerId", viewer._id))
      .order("desc")
      .take(MAX_TOOLS);

    return await Promise.all(
      tools
        .filter((tool) => tool.status === "listed")
        .map(async (tool) => {
          const [{ availability, booked }, pending] = await Promise.all([
            getToolAvailability(ctx, tool._id, today),
            ctx.db
              .query("loans")
              .withIndex("by_tool_status", (q) =>
                q.eq("toolId", tool._id).eq("status", "pending"),
              )
              .take(50),
          ]);
          return {
            ...publicToolFields(tool),
            availability,
            booked,
            pendingRequests: pending.length,
          };
        }),
    );
  },
});

function publicToolFields(tool: Doc<"tools">) {
  return {
    _id: tool._id,
    name: tool.name,
    category: tool.category,
    condition: tool.condition,
    description: tool.description,
  };
}

const toolFields = {
  name: v.string(),
  category: categoryValidator,
  condition: conditionValidator,
  description: v.string(),
};

export const create = mutation({
  args: toolFields,
  handler: async (ctx, args) => {
    const viewer = await requireViewer(ctx);
    const { name, description } = cleanToolInput(args);
    return await ctx.db.insert("tools", {
      ownerId: viewer._id,
      name,
      description,
      category: args.category,
      condition: args.condition,
      status: "listed",
    });
  },
});

export const update = mutation({
  args: { toolId: v.id("tools"), ...toolFields },
  handler: async (ctx, { toolId, ...args }) => {
    const viewer = await requireViewer(ctx);
    const tool = await ctx.db.get("tools", toolId);
    if (!tool || tool.status !== "listed") throw appError("NOT_FOUND", "Listing not found.");
    if (!canEditTool(viewer, tool)) {
      throw appError("FORBIDDEN", "You can only edit your own listings.");
    }
    const { name, description } = cleanToolInput(args);
    await ctx.db.patch("tools", toolId, {
      name,
      description,
      category: args.category,
      condition: args.condition,
    });
  },
});

/**
 * Remove a listing (soft delete). Owners may remove their own listing when it
 * is not out on loan; admins may remove any listing (moderation).
 * Pending requests are cancelled and the borrowers are notified.
 */
export const remove = mutation({
  args: { toolId: v.id("tools") },
  handler: async (ctx, { toolId }) => {
    const viewer = await requireViewer(ctx);
    const tool = await ctx.db.get("tools", toolId);
    if (!tool || tool.status !== "listed") throw appError("NOT_FOUND", "Listing not found.");
    if (!canRemoveTool(viewer, tool)) {
      throw appError("FORBIDDEN", "You can only remove your own listings.");
    }

    const isOwner = tool.ownerId === viewer._id;
    if (isOwner) {
      const active = await ctx.db
        .query("loans")
        .withIndex("by_tool_status", (q) => q.eq("toolId", toolId).eq("status", "approved"))
        .first();
      if (active) {
        throw appError(
          "CONFLICT",
          "This tool has an approved loan. Mark it returned before removing the listing.",
        );
      }
    }

    const now = Date.now();
    await ctx.db.patch("tools", toolId, { status: "removed", removedAt: now, removedBy: viewer._id });

    const pending = await ctx.db
      .query("loans")
      .withIndex("by_tool_status", (q) => q.eq("toolId", toolId).eq("status", "pending"))
      .take(100);
    for (const loan of pending) {
      await ctx.db.patch("loans", loan._id, { status: "cancelled", cancelledAt: now });
      await enqueueLoanEvent(ctx, {
        loan: { ...loan, status: "cancelled" },
        type: "loan.cancelled",
        recipientId: loan.borrowerId,
      });
    }
  },
});
