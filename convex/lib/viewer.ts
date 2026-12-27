import type { Doc } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import { appError } from "./errors";

/**
 * Resolve the signed-in user from the verified Clerk JWT.
 * The client never sends a user id: identity always comes from `ctx.auth`.
 */
export async function getViewer(ctx: QueryCtx): Promise<Doc<"users"> | null> {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) return null;
  return await ctx.db
    .query("users")
    .withIndex("by_token", (q) => q.eq("tokenIdentifier", identity.tokenIdentifier))
    .unique();
}

/** Throws unless the caller is signed in and has a LendLoop profile. */
export async function requireViewer(ctx: QueryCtx): Promise<Doc<"users">> {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) throw appError("UNAUTHENTICATED", "Please sign in first.");
  const viewer = await getViewer(ctx);
  if (!viewer) {
    throw appError("UNAUTHENTICATED", "Your profile is still being set up. Try again.");
  }
  return viewer;
}

/** Throws unless the caller is an admin. Role is read from the database, not the token. */
export async function requireAdmin(ctx: QueryCtx): Promise<Doc<"users">> {
  const viewer = await requireViewer(ctx);
  if (viewer.role !== "admin") throw appError("FORBIDDEN", "Admins only.");
  return viewer;
}
