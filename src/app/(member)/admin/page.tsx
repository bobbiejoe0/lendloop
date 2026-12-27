"use client";

import { useMutation, useQuery } from "convex/react";
import Link from "next/link";
import { useState } from "react";
import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import { RequireProfile } from "@/components/auth/RequireProfile";
import { LoanCard } from "@/components/loans/LoanCard";
import { TrustedBadge } from "@/components/tools/TrustedBadge";
import { Alert, Badge, Button, Card, EmptyState, Loading, PageHeader } from "@/components/ui/primitives";
import { errorMessage } from "@/lib/errors";
import { timeAgo } from "@/lib/format";

export default function AdminPage() {
  return (
    <>
      <PageHeader
        title="Admin"
        description="Every loan, member trust, and the health of the n8n automations."
      />
      <RequireProfile adminOnly>
        {() => (
          <div className="flex flex-col gap-10">
            <AutomationHealth />
            <Members />
            <AllLoans />
          </div>
        )}
      </RequireProfile>
    </>
  );
}

function AutomationHealth() {
  const health = useQuery(api.automation.health);
  return (
    <section aria-labelledby="health-heading">
      <h2 id="health-heading" className="mb-3 text-lg font-semibold">
        Automation health
      </h2>
      {health === undefined ? (
        <Loading />
      ) : health.deliveries.length === 0 && health.failures.length === 0 ? (
        <Card>
          <p className="text-sm">All webhook deliveries succeeded and no n8n run has failed.</p>
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          <Card>
            <h3 className="mb-2 font-medium">Webhooks not yet delivered to n8n</h3>
            {health.deliveries.length === 0 ? (
              <p className="text-sm text-muted">None.</p>
            ) : (
              <ul className="flex flex-col gap-2 text-sm">
                {health.deliveries.map((d) => (
                  <li key={d._id} className="flex flex-col">
                    <span className="flex items-center gap-2">
                      <Badge tone={d.status === "failed" ? "danger" : d.status === "pending" ? "info" : "warn"}>
                        {d.status}
                      </Badge>
                      {d.eventType} · {d.attempts} {d.attempts === 1 ? "attempt" : "attempts"} · {timeAgo(d.createdAt)}
                    </span>
                    {d.lastError && <span className="text-muted">{d.lastError}</span>}
                  </li>
                ))}
              </ul>
            )}
          </Card>
          <Card>
            <h3 className="mb-2 font-medium">Failed n8n executions</h3>
            {health.failures.length === 0 ? (
              <p className="text-sm text-muted">None reported.</p>
            ) : (
              <ul className="flex flex-col gap-2 text-sm">
                {health.failures.map((f) => (
                  <li key={f._id} className="flex flex-col">
                    <span className="font-medium">
                      {f.workflow} {f.node && <span className="font-normal text-muted">at {f.node}</span>}
                    </span>
                    <span className="text-muted">
                      {f.message} · execution {f.executionId} · {timeAgo(f.occurredAt)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      )}
    </section>
  );
}

function Members() {
  const members = useQuery(api.users.listForAdmin);
  const setTrusted = useMutation(api.users.setTrustedLender);
  const [error, setError] = useState<string | null>(null);

  async function toggle(userId: Id<"users">, trusted: boolean) {
    setError(null);
    try {
      await setTrusted({ userId, trusted });
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  return (
    <section aria-labelledby="members-heading">
      <h2 id="members-heading" className="mb-3 text-lg font-semibold">
        Members
      </h2>
      {error && <Alert>{error}</Alert>}
      {members === undefined ? (
        <Loading />
      ) : (
        <Card className="p-0 sm:p-0">
          <ul className="divide-y divide-line">
            {members.map((member) => (
              <li key={member._id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                <span className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{member.name}</span>
                  {member.role === "admin" && <Badge>Admin</Badge>}
                  {member.isTrustedLender && <TrustedBadge />}
                </span>
                <Button
                  variant={member.isTrustedLender ? "ghost" : "secondary"}
                  onClick={() => toggle(member._id, !member.isTrustedLender)}
                  aria-label={`${member.isTrustedLender ? "Remove Trusted Lender from" : "Mark as Trusted Lender:"} ${member.name}`}
                >
                  {member.isTrustedLender ? "Remove trusted" : "Mark trusted"}
                </Button>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </section>
  );
}

function AllLoans() {
  const loans = useQuery(api.loans.listAllForAdmin);
  return (
    <section aria-labelledby="loans-heading">
      <h2 id="loans-heading" className="mb-1 text-lg font-semibold">
        All loans
      </h2>
      <p className="mb-3 text-sm text-muted">
        To remove a listing, use the Remove listing button on the{" "}
        <Link href="/tools" className="underline">
          tool board
        </Link>
        .
      </p>
      {loans === undefined ? (
        <Loading />
      ) : loans.length === 0 ? (
        <EmptyState title="No loans yet" />
      ) : (
        <ul className="grid gap-4 md:grid-cols-2">
          {loans.map((loan) => (
            <li key={loan._id}>
              <LoanCard loan={loan} perspective="admin" ownerName={loan.owner.name} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
