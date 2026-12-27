import { v } from "convex/values";
import { internalMutation, internalQuery, mutation, query } from "./_generated/server";
import { LIMITS, roleValidator } from "./lib/domain";
import { appError } from "./lib/errors";
import { getViewer, requireAdmin } from "./lib/viewer";

/**
 * Create or refresh the caller's profile after sign-in.
 * New users always start with role "user". Admin is granted out of band
 * (see `setRole`), never from anything the client sends.
 */
export const ensureMe = mutation({
  args: { displayName: v.optional(v.string()) },
  handler: async (ctx, { displayName }) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw appError("UNAUTHENTICATED", "Please sign in first.");

    // Prefer claims from the verified token; fall back to the display name the
    // client offers (it is only ever shown back to people, never trusted for access).
    const name =
      (identity.name ?? displayName ?? "").trim().slice(0, LIMITS.displayName) ||
      "Neighbour";
    const email = identity.emailVerified !== false ? identity.email : undefined;

    const existing = await getViewer(ctx);
    if (existing) {
      if (existing.name !== name || existing.email !== email) {
        await ctx.db.patch("users", existing._id, { name, email });
      }
      return existing._id;
    }
    return await ctx.db.insert("users", {
      tokenIdentifier: identity.tokenIdentifier,
      name,
      email,
      role: "user",
      isTrustedLender: false,
    });
  },
});

/** The caller's own profile, or null when signed out / not yet created. */
export const me = query({
  args: {},
  handler: async (ctx) => {
    const viewer = await getViewer(ctx);
    if (!viewer) return null;
    return {
      _id: viewer._id,
      name: viewer.name,
      role: viewer.role,
      isTrustedLender: viewer.isTrustedLender,
    };
  },
});

/** Admin: list members so a lender can be marked as trusted. */
export const listForAdmin = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx);
    const users = await ctx.db.query("users").take(500);
    return users.map((user) => ({
      _id: user._id,
      name: user.name,
      role: user.role,
      isTrustedLender: user.isTrustedLender,
    }));
  },
});

/** Admin: mark (or unmark) a member as a Trusted Lender. */
export const setTrustedLender = mutation({
  args: { userId: v.id("users"), trusted: v.boolean() },
  handler: async (ctx, { userId, trusted }) => {
    await requireAdmin(ctx);
    const user = await ctx.db.get("users", userId);
    if (!user) throw appError("NOT_FOUND", "Member not found.");
    await ctx.db.patch("users", userId, { isTrustedLender: trusted });
  },
});

/**
 * Operator-only role change. Internal functions cannot be called from the
 * browser; run it from the CLI or dashboard:
 *   npx convex run users:setRole '{"userId":"<id>","role":"admin"}'
 */
export const setRole = internalMutation({
  args: { userId: v.id("users"), role: roleValidator },
  handler: async (ctx, { userId, role }) => {
    const user = await ctx.db.get("users", userId);
    if (!user) throw appError("NOT_FOUND", "Member not found.");
    await ctx.db.patch("users", userId, { role });
  },
});

/** Operator-only helper to find member ids: `npx convex run users:listMembers`. */
export const listMembers = internalQuery({
  args: {},
  handler: async (ctx) => {
    const users = await ctx.db.query("users").take(500);
    return users.map(({ _id, name, role }) => ({ _id, name, role }));
  },
});
