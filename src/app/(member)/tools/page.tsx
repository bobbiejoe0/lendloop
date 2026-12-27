"use client";

import { useQuery } from "convex/react";
import { useMemo, useState } from "react";
import { api } from "@convex/_generated/api";
import { CATEGORY_LABELS, type Category } from "@convex/lib/domain";
import { RequireProfile } from "@/components/auth/RequireProfile";
import { CategoryFilter } from "@/components/tools/CategoryFilter";
import { ToolCard } from "@/components/tools/ToolCard";
import { EmptyState, Loading, PageHeader } from "@/components/ui/primitives";
import { localToday } from "@/lib/format";

export default function BrowsePage() {
  return (
    <>
      <PageHeader
        title="Tool board"
        description="Everything your neighbours are lending, with live availability."
      />
      <RequireProfile>{(me) => <ToolBoard isAdmin={me.role === "admin"} />}</RequireProfile>
    </>
  );
}

function ToolBoard({ isAdmin }: { isAdmin: boolean }) {
  const [category, setCategory] = useState<Category | undefined>(undefined);
  const today = useMemo(() => localToday(), []);
  const tools = useQuery(api.tools.browse, { today, category });

  return (
    <div className="flex flex-col gap-6">
      <CategoryFilter value={category} onChange={setCategory} />
      {tools === undefined ? (
        <Loading label="Loading tools" />
      ) : tools.length === 0 ? (
        <EmptyState title={category ? `No ${CATEGORY_LABELS[category].toLowerCase()} listed yet` : "No tools listed yet"}>
          Try another category, or list something of your own.
        </EmptyState>
      ) : (
        <>
          <p className="text-sm text-muted" aria-live="polite">
            {tools.length} {tools.length === 1 ? "tool" : "tools"}
            {" · "}
            {tools.filter((tool) => tool.availability.status === "available").length} available today
          </p>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {tools.map((tool) => (
              <ToolCard key={tool._id} tool={tool} isAdmin={isAdmin} />
            ))}
          </div>
        </>
      )}
    </div>
  );
}
