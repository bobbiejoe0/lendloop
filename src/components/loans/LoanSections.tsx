"use client";

import type { LoanView } from "@convex/loans";
import { LoanCard } from "@/components/loans/LoanCard";
import { EmptyState, Loading } from "@/components/ui/primitives";

/** Groups loans into pending, active and past, the order people usually care about. */
export function LoanSections({
  loans,
  perspective,
  emptyTitle,
  emptyHint,
}: {
  loans: LoanView[] | undefined;
  perspective: "borrower" | "owner";
  emptyTitle: string;
  emptyHint: string;
}) {
  if (loans === undefined) return <Loading label="Loading requests" />;
  if (loans.length === 0) return <EmptyState title={emptyTitle}>{emptyHint}</EmptyState>;

  const sections = [
    { title: "Pending", items: loans.filter((loan) => loan.status === "pending") },
    { title: "Approved and active", items: loans.filter((loan) => loan.status === "approved") },
    {
      title: "Past",
      items: loans.filter((loan) => !["pending", "approved"].includes(loan.status)),
    },
  ].filter((section) => section.items.length > 0);

  return (
    <div className="flex flex-col gap-8">
      {sections.map((section) => (
        <section key={section.title} aria-labelledby={`section-${section.title}`}>
          <h2 id={`section-${section.title}`} className="mb-3 font-semibold">
            {section.title} <span className="font-normal text-muted">({section.items.length})</span>
          </h2>
          <ul className="grid gap-4 md:grid-cols-2">
            {section.items.map((loan) => (
              <li key={loan._id}>
                <LoanCard loan={loan} perspective={perspective} />
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
