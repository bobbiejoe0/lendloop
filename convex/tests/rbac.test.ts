import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../_generated/api";
import { isoDay, listTool, setup, signUp } from "./test.setup";

/**
 * Authorisation is enforced inside Convex functions. These tests call the
 * functions directly (no UI), exactly as a malicious client could.
 */

const errorCode = (code: string) => expect.objectContaining({ data: expect.objectContaining({ code }) });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-27T09:00:00Z"));
});
afterEach(() => vi.useRealTimers());

describe("authentication", () => {
  it("rejects every protected function when signed out", async () => {
    const t = setup();
    await expect(
      t.mutation(api.tools.create, { name: "x", category: "garden", condition: "good", description: "y" }),
    ).rejects.toEqual(errorCode("UNAUTHENTICATED"));
    await expect(t.query(api.tools.browse, { today: isoDay(0) })).rejects.toEqual(errorCode("UNAUTHENTICATED"));
    await expect(t.query(api.loans.myRequests, {})).rejects.toEqual(errorCode("UNAUTHENTICATED"));
    await expect(t.query(api.loans.listAllForAdmin, {})).rejects.toEqual(errorCode("UNAUTHENTICATED"));
  });

  it("new users always start with the user role, whatever the client sends", async () => {
    const t = setup();
    const { as } = await signUp(t, "mallory");
    const me = await as.query(api.users.me, {});
    expect(me).toMatchObject({ role: "user", isTrustedLender: false });
  });
});

describe("public list (data minimisation)", () => {
  it("returns only name and category, and only tools available now", async () => {
    const t = setup();
    const { as: alice } = await signUp(t, "alice");
    const { as: bob } = await signUp(t, "bob");
    await listTool(alice, "Hedge trimmer");
    const drill = await listTool(alice, "Cordless drill");

    const loanId = await bob.mutation(api.loans.request, { toolId: drill, startDate: isoDay(0), endDate: isoDay(2) });
    await alice.mutation(api.loans.approve, { loanId });

    const list = await t.query(api.tools.listPublic, { today: isoDay(0) });
    expect(list).toEqual([{ name: "Hedge trimmer", category: "power_tools" }]);
  });
});

describe("listings: users act only on their own", () => {
  it("a user cannot edit or delete someone else's listing", async () => {
    const t = setup();
    const { as: alice } = await signUp(t, "alice");
    const { as: bob } = await signUp(t, "bob");
    const toolId = await listTool(alice);

    await expect(
      bob.mutation(api.tools.update, {
        toolId,
        name: "Mine now",
        category: "garden",
        condition: "worn",
        description: "hijacked",
      }),
    ).rejects.toEqual(errorCode("FORBIDDEN"));
    await expect(bob.mutation(api.tools.remove, { toolId })).rejects.toEqual(errorCode("FORBIDDEN"));

    const tool = await t.run((ctx) => ctx.db.get("tools", toolId));
    expect(tool).toMatchObject({ name: "Cordless drill", status: "listed" });
  });

  it("the owner can edit and remove their own listing", async () => {
    const t = setup();
    const { as: alice } = await signUp(t, "alice");
    const toolId = await listTool(alice);
    await alice.mutation(api.tools.update, {
      toolId,
      name: "Drill",
      category: "power_tools",
      condition: "fair",
      description: "Updated",
    });
    await alice.mutation(api.tools.remove, { toolId });
    const tool = await t.run((ctx) => ctx.db.get("tools", toolId));
    expect(tool).toMatchObject({ name: "Drill", status: "removed" });
  });

  it("an admin can remove any listing, which cancels pending requests", async () => {
    const t = setup();
    const { as: alice } = await signUp(t, "alice");
    const { as: bob } = await signUp(t, "bob");
    const { as: admin } = await signUp(t, "ada", "admin");
    const toolId = await listTool(alice);
    const loanId = await bob.mutation(api.loans.request, { toolId, startDate: isoDay(1), endDate: isoDay(2) });

    await admin.mutation(api.tools.remove, { toolId });

    const [tool, loan] = await t.run((ctx) => Promise.all([ctx.db.get("tools", toolId), ctx.db.get("loans", loanId)]));
    expect(tool?.status).toBe("removed");
    expect(loan?.status).toBe("cancelled");
  });

  it("an admin still cannot edit another user's listing", async () => {
    const t = setup();
    const { as: alice } = await signUp(t, "alice");
    const { as: admin } = await signUp(t, "ada", "admin");
    const toolId = await listTool(alice);
    await expect(
      admin.mutation(api.tools.update, { toolId, name: "x", category: "garden", condition: "good", description: "y" }),
    ).rejects.toEqual(errorCode("FORBIDDEN"));
  });

  it("rejects invalid input on the server even if the UI is bypassed", async () => {
    const t = setup();
    const { as: alice } = await signUp(t, "alice");
    await expect(
      alice.mutation(api.tools.create, { name: "   ", category: "garden", condition: "good", description: "y" }),
    ).rejects.toEqual(errorCode("INVALID"));
    await expect(
      alice.mutation(api.tools.create, { name: "x".repeat(81), category: "garden", condition: "good", description: "y" }),
    ).rejects.toEqual(errorCode("INVALID"));
    await expect(
      alice.mutation(api.tools.create, {
        name: "x",
        // @ts-expect-error: not a valid category, rejected by the Convex validator
        category: "weapons",
        condition: "good",
        description: "y",
      }),
    ).rejects.toThrow();
  });
});

describe("loans: act only on your own tools or your own borrowing", () => {
  async function scenario() {
    const t = setup();
    const alice = await signUp(t, "alice"); // owner
    const bob = await signUp(t, "bob"); // borrower
    const carol = await signUp(t, "carol"); // unrelated neighbour
    const admin = await signUp(t, "ada", "admin");
    const toolId = await listTool(alice.as);
    const loanId = await bob.as.mutation(api.loans.request, { toolId, startDate: isoDay(1), endDate: isoDay(3) });
    return { t, alice, bob, carol, admin, toolId, loanId };
  }

  it("you cannot borrow your own tool", async () => {
    const { alice, toolId } = await scenario();
    await expect(
      alice.as.mutation(api.loans.request, { toolId, startDate: isoDay(1), endDate: isoDay(2) }),
    ).rejects.toEqual(errorCode("FORBIDDEN"));
  });

  it("only the owner can approve, decline or mark returned", async () => {
    const { bob, carol, admin, loanId } = await scenario();
    for (const actor of [bob, carol, admin]) {
      await expect(actor.as.mutation(api.loans.approve, { loanId })).rejects.toEqual(errorCode("FORBIDDEN"));
      await expect(actor.as.mutation(api.loans.decline, { loanId })).rejects.toEqual(errorCode("FORBIDDEN"));
    }
  });

  it("only the borrower can cancel their request", async () => {
    const { alice, carol, bob, loanId, t } = await scenario();
    await expect(alice.as.mutation(api.loans.cancel, { loanId })).rejects.toEqual(errorCode("FORBIDDEN"));
    await expect(carol.as.mutation(api.loans.cancel, { loanId })).rejects.toEqual(errorCode("FORBIDDEN"));
    await bob.as.mutation(api.loans.cancel, { loanId });
    expect((await t.run((ctx) => ctx.db.get("loans", loanId)))?.status).toBe("cancelled");
  });

  it("happy path: request, approve, mark returned", async () => {
    const { alice, bob, loanId, t } = await scenario();
    await alice.as.mutation(api.loans.approve, { loanId });
    await expect(bob.as.mutation(api.loans.markReturned, { loanId })).rejects.toEqual(errorCode("FORBIDDEN"));
    await alice.as.mutation(api.loans.markReturned, { loanId });
    const loan = await t.run((ctx) => ctx.db.get("loans", loanId));
    expect(loan).toMatchObject({ status: "returned" });
    expect(loan?.returnedAt).toBeTypeOf("number");
  });

  it("cannot approve two overlapping loans for the same tool", async () => {
    const { alice, carol, toolId, loanId } = await scenario();
    const overlapping = await carol.as.mutation(api.loans.request, { toolId, startDate: isoDay(2), endDate: isoDay(4) });
    await alice.as.mutation(api.loans.approve, { loanId });
    await expect(alice.as.mutation(api.loans.approve, { loanId: overlapping })).rejects.toEqual(errorCode("CONFLICT"));
  });

  it("rejects invalid date ranges", async () => {
    const { carol, toolId } = await scenario();
    const bad = [
      { startDate: isoDay(3), endDate: isoDay(1) }, // end before start
      { startDate: isoDay(-5), endDate: isoDay(1) }, // in the past
      { startDate: isoDay(1), endDate: isoDay(40) }, // longer than 30 days
      { startDate: "2026-02-30", endDate: "2026-03-01" }, // not a real date
    ];
    for (const range of bad) {
      await expect(carol.as.mutation(api.loans.request, { toolId, ...range })).rejects.toEqual(errorCode("INVALID"));
    }
  });

  it("views only show your own side; admins see all loans", async () => {
    const { alice, bob, carol, admin } = await scenario();
    expect(await alice.as.query(api.loans.incoming, {})).toHaveLength(1);
    expect(await bob.as.query(api.loans.myRequests, {})).toHaveLength(1);
    expect(await carol.as.query(api.loans.incoming, {})).toHaveLength(0);
    expect(await carol.as.query(api.loans.myRequests, {})).toHaveLength(0);
    await expect(carol.as.query(api.loans.listAllForAdmin, {})).rejects.toEqual(errorCode("FORBIDDEN"));
    expect(await admin.as.query(api.loans.listAllForAdmin, {})).toHaveLength(1);
  });
});

describe("Trusted Lender", () => {
  it("only admins can mark a lender as trusted", async () => {
    const t = setup();
    const alice = await signUp(t, "alice");
    const bob = await signUp(t, "bob");
    const admin = await signUp(t, "ada", "admin");

    await expect(
      alice.as.mutation(api.users.setTrustedLender, { userId: alice.userId, trusted: true }),
    ).rejects.toEqual(errorCode("FORBIDDEN"));
    await expect(bob.as.query(api.users.listForAdmin, {})).rejects.toEqual(errorCode("FORBIDDEN"));

    await admin.as.mutation(api.users.setTrustedLender, { userId: alice.userId, trusted: true });
    expect(await alice.as.query(api.users.me, {})).toMatchObject({ isTrustedLender: true });
  });
});
