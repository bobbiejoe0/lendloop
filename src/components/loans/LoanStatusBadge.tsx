import type { LoanStatus } from "@convex/lib/domain";
import { Badge } from "@/components/ui/primitives";

const STATUS: Record<LoanStatus, { label: string; tone: "neutral" | "brand" | "warn" | "danger" | "info" }> = {
  pending: { label: "Pending", tone: "info" },
  approved: { label: "Approved", tone: "brand" },
  declined: { label: "Declined", tone: "neutral" },
  cancelled: { label: "Cancelled", tone: "neutral" },
  returned: { label: "Returned", tone: "neutral" },
};

export function LoanStatusBadge({ status, overdue }: { status: LoanStatus; overdue: boolean }) {
  if (overdue) return <Badge tone="danger">Overdue</Badge>;
  const { label, tone } = STATUS[status];
  return <Badge tone={tone}>{label}</Badge>;
}
