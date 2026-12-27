import type { Doc } from "../_generated/dataModel";
import type { LoanStatus } from "./domain";

/**
 * Pure authorisation rules. Every Convex function that changes data calls one
 * of these before writing. Keeping them pure makes them easy to unit test and
 * easy to read in one place.
 */

export type Viewer = Pick<Doc<"users">, "_id" | "role">;
type ToolRef = Pick<Doc<"tools">, "ownerId">;
type LoanRef = Pick<Doc<"loans">, "ownerId" | "borrowerId" | "status">;

export const isAdmin = (viewer: Viewer) => viewer.role === "admin";

/** Only the owner may edit a listing. Admins moderate by removing, not editing. */
export const canEditTool = (viewer: Viewer, tool: ToolRef) =>
  tool.ownerId === viewer._id;

/** Owners remove their own listings; admins may remove any listing. */
export const canRemoveTool = (viewer: Viewer, tool: ToolRef) =>
  tool.ownerId === viewer._id || isAdmin(viewer);

/** You cannot borrow your own tool. */
export const canRequestTool = (viewer: Viewer, tool: ToolRef) =>
  tool.ownerId !== viewer._id;

/** A loan is visible to the two people involved, and to admins. */
export const canViewLoan = (viewer: Viewer, loan: LoanRef) =>
  loan.ownerId === viewer._id ||
  loan.borrowerId === viewer._id ||
  isAdmin(viewer);

export type LoanAction = "approve" | "decline" | "cancel" | "markReturned";

/** Which status each action moves a loan to, and from which statuses it is allowed. */
export const LOAN_TRANSITIONS: Record<
  LoanAction,
  { from: readonly LoanStatus[]; to: LoanStatus; actor: "owner" | "borrower" }
> = {
  approve: { from: ["pending"], to: "approved", actor: "owner" },
  decline: { from: ["pending"], to: "declined", actor: "owner" },
  cancel: { from: ["pending"], to: "cancelled", actor: "borrower" },
  markReturned: { from: ["approved"], to: "returned", actor: "owner" },
};

export type LoanActionCheck =
  | { ok: true; to: LoanStatus }
  | { ok: false; reason: "forbidden" | "invalid_state" };

/**
 * Decide whether `viewer` may perform `action` on `loan`.
 * Admins can view all loans but cannot act on other people's loans: acting is
 * reserved for the people actually lending and borrowing.
 */
export function checkLoanAction(
  viewer: Viewer,
  loan: LoanRef,
  action: LoanAction,
): LoanActionCheck {
  const rule = LOAN_TRANSITIONS[action];
  const actorId = rule.actor === "owner" ? loan.ownerId : loan.borrowerId;
  if (actorId !== viewer._id) return { ok: false, reason: "forbidden" };
  if (!rule.from.includes(loan.status)) {
    return { ok: false, reason: "invalid_state" };
  }
  return { ok: true, to: rule.to };
}
