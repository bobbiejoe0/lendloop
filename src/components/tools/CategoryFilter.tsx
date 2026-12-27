"use client";

import { CATEGORIES, CATEGORY_LABELS, type Category } from "@convex/lib/domain";
import { cx } from "@/components/ui/primitives";

export function CategoryFilter({
  value,
  onChange,
}: {
  value: Category | undefined;
  onChange: (category: Category | undefined) => void;
}) {
  const options: { key: Category | undefined; label: string }[] = [
    { key: undefined, label: "All" },
    ...CATEGORIES.map((category) => ({ key: category, label: CATEGORY_LABELS[category] })),
  ];
  return (
    <div role="group" aria-label="Filter by category" className="flex flex-wrap gap-2">
      {options.map((option) => {
        const selected = option.key === value;
        return (
          <button
            key={option.label}
            type="button"
            aria-pressed={selected}
            onClick={() => onChange(option.key)}
            className={cx(
              "rounded-full border px-3 py-1.5 text-sm",
              selected
                ? "border-brand bg-brand text-brand-contrast"
                : "border-line bg-surface text-muted hover:text-text",
            )}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
