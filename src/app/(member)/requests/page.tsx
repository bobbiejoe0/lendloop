"use client";

import { useQuery } from "convex/react";
import { api } from "@convex/_generated/api";
import { RequireProfile } from "@/components/auth/RequireProfile";
import { LoanSections } from "@/components/loans/LoanSections";
import { PageHeader } from "@/components/ui/primitives";

export default function MyRequestsPage() {
  return (
    <>
      <PageHeader title="My requests" description="Things you have asked to borrow." />
      <RequireProfile>{() => <MyRequests />}</RequireProfile>
    </>
  );
}

function MyRequests() {
  const loans = useQuery(api.loans.myRequests);
  return (
    <LoanSections
      loans={loans}
      perspective="borrower"
      emptyTitle="No requests yet"
      emptyHint="Browse the tool board and ask to borrow something."
    />
  );
}
