import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { internal } from "../_generated/api";
import type { LoanEventType } from "./domain";

/**
 * Queue a loan event for n8n (transactional outbox).
 *
 * The delivery row and the scheduled send are committed in the same
 * transaction as the loan change: if the mutation fails, nothing is sent;
 * if it succeeds, the event is guaranteed to be attempted.
 *
 * Data minimisation: the payload carries only what the notification needs:
 * the event, the loan dates and status, the tool name and the one recipient.
 * It never includes the other party's identity, contact details or notes.
 */
export async function enqueueLoanEvent(
  ctx: MutationCtx,
  args: {
    loan: Doc<"loans">;
    type: LoanEventType;
    recipientId: Id<"users">;
  },
): Promise<void> {
  const { loan, type, recipientId } = args;
  const [tool, recipient] = await Promise.all([
    ctx.db.get("tools", loan.toolId),
    ctx.db.get("users", recipientId),
  ]);
  if (!tool || !recipient) return;

  const deliveryId = await ctx.db.insert("webhookDeliveries", {
    loanId: loan._id,
    eventType: type,
    payload: {
      type,
      occurredAt: new Date().toISOString(),
      loan: {
        id: loan._id,
        status: loan.status,
        startDate: loan.startDate,
        endDate: loan.endDate,
      },
      tool: { name: tool.name },
      recipient: {
        id: recipient._id,
        name: recipient.name,
        email: recipient.email ?? null,
      },
    },
    status: "pending",
    attempts: 0,
  });

  await ctx.scheduler.runAfter(0, internal.automation.deliverWebhook, { deliveryId });
}
