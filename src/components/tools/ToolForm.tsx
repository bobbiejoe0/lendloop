"use client";

import { useId, useState, type FormEvent } from "react";
import { CATEGORIES, CATEGORY_LABELS, CONDITIONS, CONDITION_LABELS, LIMITS } from "@convex/lib/domain";
import { Alert, Button, Field, inputClass } from "@/components/ui/primitives";
import { errorMessage } from "@/lib/errors";
import { firstIssue, toolFormSchema, type ToolFormValues } from "@/lib/schemas";

const EMPTY: ToolFormValues = { name: "", category: "power_tools", condition: "good", description: "" };

/** Shared create/edit form for a listing. */
export function ToolForm({
  initial = EMPTY,
  submitLabel,
  onSubmit,
  onCancel,
}: {
  initial?: ToolFormValues;
  submitLabel: string;
  onSubmit: (values: ToolFormValues) => Promise<unknown>;
  onCancel?: () => void;
}) {
  const id = useId();
  const [values, setValues] = useState<ToolFormValues>(initial);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const set = <K extends keyof ToolFormValues>(key: K, value: ToolFormValues[K]) =>
    setValues((current) => ({ ...current, [key]: value }));

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    const parsed = toolFormSchema.safeParse(values);
    if (!parsed.success) return setError(firstIssue(parsed.error));
    setError(null);
    setSaving(true);
    try {
      await onSubmit(parsed.data);
      if (initial === EMPTY) setValues(EMPTY);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-4">
      <Field label="Name" htmlFor={`${id}-name`}>
        <input
          id={`${id}-name`}
          required
          maxLength={LIMITS.toolName}
          value={values.name}
          onChange={(e) => set("name", e.target.value)}
          className={inputClass}
          placeholder="Cordless drill"
        />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Category" htmlFor={`${id}-category`}>
          <select
            id={`${id}-category`}
            value={values.category}
            onChange={(e) => set("category", e.target.value as ToolFormValues["category"])}
            className={inputClass}
          >
            {CATEGORIES.map((category) => (
              <option key={category} value={category}>
                {CATEGORY_LABELS[category]}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Condition" htmlFor={`${id}-condition`}>
          <select
            id={`${id}-condition`}
            value={values.condition}
            onChange={(e) => set("condition", e.target.value as ToolFormValues["condition"])}
            className={inputClass}
          >
            {CONDITIONS.map((condition) => (
              <option key={condition} value={condition}>
                {CONDITION_LABELS[condition]}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <Field label="Short description" htmlFor={`${id}-description`} hint={`Up to ${LIMITS.toolDescription} characters.`}>
        <textarea
          id={`${id}-description`}
          required
          rows={3}
          maxLength={LIMITS.toolDescription}
          value={values.description}
          onChange={(e) => set("description", e.target.value)}
          className={inputClass}
          placeholder="What is included? Anything borrowers should know?"
        />
      </Field>
      {error && <Alert>{error}</Alert>}
      <div className="flex gap-2">
        <Button type="submit" disabled={saving}>
          {saving ? "Saving..." : submitLabel}
        </Button>
        {onCancel && (
          <Button variant="ghost" onClick={onCancel}>
            Cancel
          </Button>
        )}
      </div>
    </form>
  );
}
