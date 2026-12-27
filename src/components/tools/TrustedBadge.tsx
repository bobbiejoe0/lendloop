import { Badge } from "@/components/ui/primitives";

export function TrustedBadge() {
  return (
    <Badge tone="info">
      <span aria-hidden className="mr-1">
        ★
      </span>
      Trusted Lender
    </Badge>
  );
}
