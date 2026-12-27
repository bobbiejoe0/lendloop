"use client";

import { useQuery } from "convex/react";
import { api } from "@convex/_generated/api";
import { RequireProfile } from "@/components/auth/RequireProfile";
import { LoanSections } from "@/components/loans/LoanSections";
import { PageHeader } from "@/components/ui/primitives";

export default function IncomingRequestsPage() {
  return (
    <>
      <PageHeader
        title="Incoming requests"
        description="Neighbours asking to borrow your tools. Approve, decline, and mark things returned."
      />
      <RequireProfile>{() => <Incoming />}</RequireProfile>
    </>
  );
}

function Incoming() {
  const loans = useQuery(api.loans.incoming);
  return (
    <LoanSections
      loans={loans}
      perspective="owner"
      emptyTitle="No requests for your tools yet"
      emptyHint="When someone asks to borrow one of your listings, it shows up here."
    />
  );
}
