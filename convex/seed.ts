import { v } from "convex/values";
import { internalMutation } from "./_generated/server";
import { DAY_MS, toIsoDate } from "./lib/dates";
import type { Category, Condition } from "./lib/domain";

/**
 * Demo data for local development: `npx convex run seed:demo`.
 * Internal only, so it can never be triggered from the browser. Safe to run twice.
 */
const DEMO_TOOLS: { name: string; category: Category; condition: Condition; description: string }[] = [
  { name: "Cordless drill", category: "power_tools", condition: "good", description: "18V drill with two batteries and a bit set." },
  { name: "Hedge trimmer", category: "garden", condition: "fair", description: "Electric trimmer, 10 m extension lead included." },
  { name: "Stand mixer", category: "kitchen", condition: "new", description: "Five litre bowl, dough hook and whisk." },
  { name: "Four person tent", category: "camping", condition: "good", description: "Pops up in ten minutes. Pegs and footprint included." },
  { name: "Extension ladder", category: "ladders", condition: "worn", description: "Reaches about 6 m. Sturdy but scuffed." },
  { name: "Carpet cleaner", category: "cleaning", condition: "good", description: "Upright deep cleaner with upholstery tool." },
];

export const demo = internalMutation({
  args: {},
  handler: async (ctx) => {
    const token = "seed|demo-neighbour";
    let owner = await ctx.db
      .query("users")
      .withIndex("by_token", (q) => q.eq("tokenIdentifier", token))
      .unique();
    if (!owner) {
      const id = await ctx.db.insert("users", {
        tokenIdentifier: token,
        name: "Sam (demo neighbour)",
        role: "user",
        isTrustedLender: true,
      });
      owner = (await ctx.db.get("users", id))!;
    }

    const existing = await ctx.db
      .query("tools")
      .withIndex("by_owner", (q) => q.eq("ownerId", owner._id))
      .take(100);
    const names = new Set(existing.map((tool) => tool.name));
    let created = 0;
    for (const tool of DEMO_TOOLS) {
      if (names.has(tool.name)) continue;
      await ctx.db.insert("tools", { ...tool, ownerId: owner._id, status: "listed" });
      created++;
    }
    return { created };
  },
});

/**
 * Test fixture for the overdue-reminders workflow: an approved loan whose end
 * date has already passed, which the normal API can never create (requests
 * cannot start in the past). Internal only:
 *   npx convex run seed:overdueLoan '{"daysOverdue":2}'
 * Borrows one of the demo neighbour's tools (run seed:demo first). The borrower
 * is `borrowerId` when given, otherwise a demo borrower.
 */
export const overdueLoan = internalMutation({
  args: {
    borrowerId: v.optional(v.id("users")),
    daysOverdue: v.optional(v.number()),
  },
  handler: async (ctx, { borrowerId, daysOverdue = 2 }) => {
    if (!Number.isInteger(daysOverdue) || daysOverdue < 1 || daysOverdue > 60) {
      throw new Error("daysOverdue must be a whole number from 1 to 60");
    }
    const owner = await ctx.db
      .query("users")
      .withIndex("by_token", (q) => q.eq("tokenIdentifier", "seed|demo-neighbour"))
      .unique();
    const tool = owner
      ? await ctx.db
          .query("tools")
          .withIndex("by_owner", (q) => q.eq("ownerId", owner._id))
          .first()
      : null;
    if (!owner || !tool) throw new Error("Run `npx convex run seed:demo` first.");

    let borrower = borrowerId ? await ctx.db.get("users", borrowerId) : null;
    if (!borrower) {
      const token = "seed|demo-borrower";
      borrower = await ctx.db
        .query("users")
        .withIndex("by_token", (q) => q.eq("tokenIdentifier", token))
        .unique();
      if (!borrower) {
        const id = await ctx.db.insert("users", {
          tokenIdentifier: token,
          name: "Robin (demo borrower)",
          role: "user",
          isTrustedLender: false,
        });
        borrower = (await ctx.db.get("users", id))!;
      }
    }

    const now = Date.now();
    const endDate = toIsoDate(now - daysOverdue * DAY_MS);
    const startDate = toIsoDate(now - (daysOverdue + 3) * DAY_MS);
    const loanId = await ctx.db.insert("loans", {
      toolId: tool._id,
      ownerId: owner._id,
      borrowerId: borrower._id,
      startDate,
      endDate,
      status: "approved",
      decidedAt: now - (daysOverdue + 4) * DAY_MS,
    });
    return { loanId, toolName: tool.name, borrower: borrower.name, endDate };
  },
});
