"use client";

import { useQuery } from "convex/react";
import { useMemo } from "react";
import { api } from "@convex/_generated/api";
import { CATEGORY_LABELS } from "@convex/lib/domain";
import { Badge, EmptyState, Loading } from "@/components/ui/primitives";
import { localToday } from "@/lib/format";

/** Public, read-only list. The query only returns name and category. */
export function PublicToolList() {
  const today = useMemo(() => localToday(), []);
  const tools = useQuery(api.tools.listPublic, { today });

  if (tools === undefined) return <Loading label="Loading tools" />;
  if (tools.length === 0) {
    return <EmptyState title="Nothing listed yet">Be the first neighbour to lend something.</EmptyState>;
  }

  return (
    <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3" aria-label="Available tools">
      {tools.map((tool, index) => (
        <li
          key={`${tool.name}-${index}`}
          className="flex items-center justify-between gap-3 rounded-xl border border-line bg-surface px-4 py-3"
        >
          <span className="font-medium">{tool.name}</span>
          <Badge tone="brand">{CATEGORY_LABELS[tool.category]}</Badge>
        </li>
      ))}
    </ul>
  );
}
