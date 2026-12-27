"use client";

import { useMutation } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { useId, useState } from "react";
import { api } from "@convex/_generated/api";
import { CATEGORY_LABELS, CONDITION_LABELS } from "@convex/lib/domain";
import { AvailabilityBadge } from "@/components/tools/AvailabilityBadge";
import { RequestForm } from "@/components/tools/RequestForm";
import { TrustedBadge } from "@/components/tools/TrustedBadge";
import { Alert, Badge, Button, Card } from "@/components/ui/primitives";
import { errorMessage } from "@/lib/errors";
import { formatRange } from "@/lib/format";

type BrowseTool = FunctionReturnType<typeof api.tools.browse>[number];

export function ToolCard({ tool, isAdmin }: { tool: BrowseTool; isAdmin: boolean }) {
  const [requesting, setRequesting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const remove = useMutation(api.tools.remove);
  const headingId = useId();

  async function onAdminRemove() {
    if (!window.confirm(`Remove "${tool.name}" from LendLoop? Pending requests will be cancelled.`)) return;
    try {
      await remove({ toolId: tool._id });
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  return (
    <Card className="flex flex-col" labelledBy={headingId}>
      <div className="flex items-start justify-between gap-3">
        <h3 id={headingId} className="font-semibold">
          {tool.name}
        </h3>
        <AvailabilityBadge availability={tool.availability} />
      </div>
      <div className="mt-2 flex flex-wrap gap-2">
        <Badge>{CATEGORY_LABELS[tool.category]}</Badge>
        <Badge>Condition: {CONDITION_LABELS[tool.condition]}</Badge>
      </div>
      <p className="mt-3 text-sm text-muted">{tool.description}</p>
      <p className="mt-3 flex flex-wrap items-center gap-2 text-sm">
        <span className="text-muted">Lent by</span>
        <span className="font-medium">{tool.isMine ? "you" : tool.owner.name}</span>
        {tool.owner.isTrustedLender && <TrustedBadge />}
      </p>
      {tool.booked.length > 0 && (
        <p className="mt-2 text-xs text-muted">
          Booked: {tool.booked.map((range) => formatRange(range.startDate, range.endDate)).join(", ")}
        </p>
      )}

      <div className="mt-auto flex flex-wrap gap-2 pt-4">
        {tool.isMine ? (
          <span className="text-sm text-muted">This is your listing.</span>
        ) : tool.hasPendingRequestFromMe ? (
          <Badge tone="info">Request sent</Badge>
        ) : (
          !requesting && <Button onClick={() => setRequesting(true)}>Request to borrow</Button>
        )}
        {isAdmin && !tool.isMine && (
          <Button variant="danger" onClick={onAdminRemove}>
            Remove listing
          </Button>
        )}
      </div>
      {error && (
        <div className="mt-3">
          <Alert>{error}</Alert>
        </div>
      )}

      {requesting && (
        <RequestForm
          toolId={tool._id}
          toolName={tool.name}
          onDone={() => setRequesting(false)}
        />
      )}
    </Card>
  );
}
