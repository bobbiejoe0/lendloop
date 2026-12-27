import type { Id } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";

export type Availability =
  | { status: "available" }
  | { status: "on_loan"; until: string; overdue: boolean };

export type BookedRange = { startDate: string; endDate: string };

/**
 * Availability is derived from approved (not yet returned) loans rather than
 * stored, so it can never drift out of sync with the loans themselves.
 */
export async function getToolAvailability(
  ctx: QueryCtx,
  toolId: Id<"tools">,
  today: string,
): Promise<{ availability: Availability; booked: BookedRange[] }> {
  const approved = await ctx.db
    .query("loans")
    .withIndex("by_tool_status", (q) => q.eq("toolId", toolId).eq("status", "approved"))
    .take(50);

  const current = approved.find((loan) => loan.startDate <= today);
  const booked = approved
    .filter((loan) => loan.endDate >= today)
    .map(({ startDate, endDate }) => ({ startDate, endDate }))
    .sort((a, b) => a.startDate.localeCompare(b.startDate));

  const availability: Availability = current
    ? { status: "on_loan", until: current.endDate, overdue: current.endDate < today }
    : { status: "available" };
  return { availability, booked };
}
