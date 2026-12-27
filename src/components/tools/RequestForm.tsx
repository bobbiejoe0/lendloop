"use client";

import { useMutation } from "convex/react";
import { useId, useState, type FormEvent } from "react";
import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import { LIMITS } from "@convex/lib/domain";
import { Alert, Button, Field, inputClass } from "@/components/ui/primitives";
import { errorMessage } from "@/lib/errors";
import { addDays, localToday } from "@/lib/format";
import { firstIssue, requestFormSchema } from "@/lib/schemas";

export function RequestForm({
  toolId,
  toolName,
  onDone,
}: {
  toolId: Id<"tools">;
  toolName: string;
  onDone: () => void;
}) {
  const id = useId();
  const today = localToday();
  const [startDate, setStartDate] = useState(today);
  const [endDate, setEndDate] = useState(addDays(today, 2));
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const request = useMutation(api.loans.request);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    const parsed = requestFormSchema.safeParse({ startDate, endDate, note: note || undefined });
    if (!parsed.success) return setError(firstIssue(parsed.error));
    setError(null);
    setSubmitting(true);
    try {
      await request({ toolId, ...parsed.data });
      onDone();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="mt-4 flex flex-col gap-3 border-t border-line pt-4" aria-label={`Request ${toolName}`}>
      <div className="grid grid-cols-2 gap-3">
        <Field label="From" htmlFor={`${id}-start`}>
          <input
            id={`${id}-start`}
            type="date"
            required
            min={today}
            max={addDays(today, LIMITS.maxAdvanceDays)}
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
            className={inputClass}
          />
        </Field>
        <Field label="Until" htmlFor={`${id}-end`}>
          <input
            id={`${id}-end`}
            type="date"
            required
            min={startDate || today}
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
            className={inputClass}
          />
        </Field>
      </div>
      <Field label="Note for the owner (optional)" htmlFor={`${id}-note`} hint={`Up to ${LIMITS.requestNote} characters.`}>
        <textarea
          id={`${id}-note`}
          rows={2}
          maxLength={LIMITS.requestNote}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          className={inputClass}
          placeholder="What is it for? When can you pick it up?"
        />
      </Field>
      {error && <Alert>{error}</Alert>}
      <div className="flex gap-2">
        <Button type="submit" disabled={submitting}>
          {submitting ? "Sending..." : "Send request"}
        </Button>
        <Button variant="ghost" onClick={onDone}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
