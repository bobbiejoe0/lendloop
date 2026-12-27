import { describe, expect, it } from "vitest";
import type { Id } from "../_generated/dataModel";
import type { LoanStatus } from "./domain";
import {
  canEditTool,
  canRemoveTool,
  canRequestTool,
  canViewLoan,
  checkLoanAction,
  type LoanAction,
  type Viewer,
} from "./permissions";

const id = (value: string) => value as Id<"users">;
const owner: Viewer = { _id: id("owner"), role: "user" };
const borrower: Viewer = { _id: id("borrower"), role: "user" };
const stranger: Viewer = { _id: id("stranger"), role: "user" };
const admin: Viewer = { _id: id("admin"), role: "admin" };

const tool = { ownerId: owner._id };
const loan = (status: LoanStatus) => ({ ownerId: owner._id, borrowerId: borrower._id, status });

describe("listing permissions", () => {
  it("only the owner can edit a listing (not even an admin)", () => {
    expect(canEditTool(owner, tool)).toBe(true);
    expect(canEditTool(stranger, tool)).toBe(false);
    expect(canEditTool(admin, tool)).toBe(false);
  });

  it("the owner or an admin can remove a listing", () => {
    expect(canRemoveTool(owner, tool)).toBe(true);
    expect(canRemoveTool(admin, tool)).toBe(true);
    expect(canRemoveTool(stranger, tool)).toBe(false);
  });

  it("you cannot request your own tool", () => {
    expect(canRequestTool(owner, tool)).toBe(false);
    expect(canRequestTool(borrower, tool)).toBe(true);
  });
});

describe("loan visibility", () => {
  it("owner, borrower and admins can see a loan; strangers cannot", () => {
    expect(canViewLoan(owner, loan("pending"))).toBe(true);
    expect(canViewLoan(borrower, loan("pending"))).toBe(true);
    expect(canViewLoan(admin, loan("pending"))).toBe(true);
    expect(canViewLoan(stranger, loan("pending"))).toBe(false);
  });
});

describe("loan actions", () => {
  // [action, who, status, expected]
  const people = { owner, borrower, stranger, admin };
  const cases: [LoanAction, keyof typeof people, LoanStatus, ReturnType<typeof checkLoanAction>][] = [
    ["approve", "owner", "pending", { ok: true, to: "approved" }],
    ["decline", "owner", "pending", { ok: true, to: "declined" }],
    ["markReturned", "owner", "approved", { ok: true, to: "returned" }],
    ["cancel", "borrower", "pending", { ok: true, to: "cancelled" }],

    // Wrong person
    ["approve", "borrower", "pending", { ok: false, reason: "forbidden" }],
    ["approve", "stranger", "pending", { ok: false, reason: "forbidden" }],
    ["approve", "admin", "pending", { ok: false, reason: "forbidden" }],
    ["markReturned", "borrower", "approved", { ok: false, reason: "forbidden" }],
    ["cancel", "owner", "pending", { ok: false, reason: "forbidden" }],
    ["cancel", "stranger", "pending", { ok: false, reason: "forbidden" }],

    // Wrong state
    ["approve", "owner", "approved", { ok: false, reason: "invalid_state" }],
    ["approve", "owner", "declined", { ok: false, reason: "invalid_state" }],
    ["decline", "owner", "returned", { ok: false, reason: "invalid_state" }],
    ["markReturned", "owner", "pending", { ok: false, reason: "invalid_state" }],
    ["markReturned", "owner", "returned", { ok: false, reason: "invalid_state" }],
    ["cancel", "borrower", "approved", { ok: false, reason: "invalid_state" }],
  ];

  it.each(cases)("%s by %s on a %s loan", (action, who, status, expected) => {
    expect(checkLoanAction(people[who], loan(status), action)).toEqual(expected);
  });

  it("checks identity before state, so strangers learn nothing about the loan", () => {
    expect(checkLoanAction(stranger, loan("returned"), "approve")).toEqual({
      ok: false,
      reason: "forbidden",
    });
  });
});
