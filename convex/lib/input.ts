import { LIMITS } from "./domain";
import { appError } from "./errors";

/**
 * Server-side input normalisation. Convex validators already guarantee the
 * types; these functions add business limits (length, non-empty, trimming).
 */

export function cleanText(
  value: string,
  field: string,
  { max, required }: { max: number; required: boolean },
): string {
  const trimmed = value.trim().replace(/\s+/g, " ");
  if (required && trimmed.length === 0) {
    throw appError("INVALID", `${field} is required.`);
  }
  if (trimmed.length > max) {
    throw appError("INVALID", `${field} must be ${max} characters or fewer.`);
  }
  return trimmed;
}

export function cleanToolInput(input: { name: string; description: string }) {
  return {
    name: cleanText(input.name, "Name", { max: LIMITS.toolName, required: true }),
    description: cleanText(input.description, "Description", {
      max: LIMITS.toolDescription,
      required: true,
    }),
  };
}
