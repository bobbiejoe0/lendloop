"use client";

import { useMutation } from "convex/react";
import { useState } from "react";
import { api } from "@convex/_generated/api";
import type { LoanView } from "@convex/loans";
import { TrustedBadge } from "@/components/tools/TrustedBadge";
import { ActivityList } from "@/components/loans/ActivityList";
import { LoanStatusBadge } from "@/components/loans/LoanStatusBadge";
import { Alert, Button, Card } from "@/components/ui/primitives";
import { errorMessage } from "@/lib/errors";
import { formatRange, localToday } from "@/lib/format";

/**
 * One loan, seen from one side. `perspective` only decides which buttons to
 * show; Convex re-checks every action against the caller's real identity.
 */
export function LoanCard({
  loan,
  perspective,
  ownerName,
}: {
  loan: LoanView;
  perspective: "borrower" | "owner" | "admin";
  ownerName?: string;
}) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const approve = useMutation(api.loans.approve);
  const decline = useMutation(api.loans.decline);
  const cancel = useMutation(api.loans.cancel);
  const markReturned = useMutation(api.loans.markReturned);

  const overdue = loan.status === "approved" && loan.endDate < localToday();

  async function run(action: typeof approve) {
    setBusy(true);
    setError(null);
    try {
      await action({ loanId: loan._id });
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  const counterpartLabel = loan.counterpart.role === "owner" ? "Lender" : "Borrower";

  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="font-semibold">
            {loan.tool.name}
            {loan.tool.removed && <span className="ml-2 text-sm font-normal text-muted">(listing removed)</span>}
          </h3>
          <p className="text-sm text-muted">{formatRange(loan.startDate, loan.endDate)}</p>
        </div>
        <LoanStatusBadge status={loan.status} overdue={overdue} />
      </div>

      <dl className="mt-3 grid gap-1 text-sm">
        {perspective === "admin" && ownerName && (
          <div className="flex gap-2">
            <dt className="text-muted">Lender</dt>
            <dd className="font-medium">{ownerName}</dd>
          </div>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <dt className="text-muted">{counterpartLabel}</dt>
          <dd className="flex items-center gap-2 font-medium">
            {loan.counterpart.name}
            {loan.counterpart.role === "owner" && loan.counterpart.isTrustedLender && <TrustedBadge />}
          </dd>
        </div>
        {loan.note && perspective !== "admin" && (
          <div className="flex gap-2">
            <dt className="text-muted">Note</dt>
            <dd className="italic">&quot;{loan.note}&quot;</dd>
          </div>
        )}
      </dl>

      <ActivityList activity={loan.activity} />

      {perspective !== "admin" && (
        <div className="mt-4 flex flex-wrap gap-2">
          {perspective === "owner" && loan.status === "pending" && (
            <>
              <Button disabled={busy} onClick={() => run(approve)}>
                Approve
              </Button>
              <Button variant="secondary" disabled={busy} onClick={() => run(decline)}>
                Decline
              </Button>
            </>
          )}
          {perspective === "owner" && loan.status === "approved" && (
            <Button disabled={busy} onClick={() => run(markReturned)}>
              Mark as returned
            </Button>
          )}
          {perspective === "borrower" && loan.status === "pending" && (
            <Button variant="secondary" disabled={busy} onClick={() => run(cancel)}>
              Cancel request
            </Button>
          )}
        </div>
      )}
      {error && (
        <div className="mt-3">
          <Alert>{error}</Alert>
        </div>
      )}
    </Card>
  );
}
