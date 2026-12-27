import type { Availability } from "@convex/lib/availability";
import { Badge } from "@/components/ui/primitives";
import { formatDate } from "@/lib/format";

export function AvailabilityBadge({ availability }: { availability: Availability }) {
  if (availability.status === "available") return <Badge tone="brand">Available</Badge>;
  if (availability.overdue) return <Badge tone="danger">Overdue</Badge>;
  return <Badge tone="warn">On loan until {formatDate(availability.until)}</Badge>;
}
