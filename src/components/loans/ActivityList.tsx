"use client";

import { useEffect, useState } from "react";
import type { LoanView } from "@convex/loans";
import { cx } from "@/components/ui/primitives";
import { timeAgo } from "@/lib/format";

type Activity = LoanView["activity"][number];

const LABELS: Record<Activity["kind"], Record<Activity["status"], string>> = {
  notification: { sent: "Notification sent", failed: "Notification failed" },
  reminder: { sent: "Reminder sent", failed: "Reminder failed" },
};

/** Recent automation activity written back by n8n, e.g. "Reminder sent 2 days ago". */
export function ActivityList({ activity }: { activity: Activity[] }) {
  const now = useNow(60_000);
  if (activity.length === 0) return null;
  return (
    <div className="mt-4 border-t border-line pt-3">
      <h4 className="text-xs font-medium tracking-wide text-muted uppercase">Automation activity</h4>
      <ul className="mt-2 flex flex-col gap-1 text-sm">
        {activity.map((item) => (
          <li key={item._id} className="flex items-center gap-2">
            <span
              aria-hidden
              className={cx("size-2 rounded-full", item.status === "sent" ? "bg-brand" : "bg-danger")}
            />
            <span>
              {LABELS[item.kind][item.status]} {timeAgo(item.occurredAt, now)}
              {item.channel && <span className="text-muted"> via {item.channel}</span>}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Re-render periodically so relative times stay fresh. */
function useNow(intervalMs: number) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(timer);
  }, [intervalMs]);
  return now;
}
