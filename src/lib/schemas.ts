import { z } from "zod";
import { CATEGORIES, CONDITIONS, LIMITS } from "@convex/lib/domain";

/**
 * Client-side form schemas. They mirror the server rules for fast, friendly
 * feedback. The server re-validates everything: these are not a security boundary.
 */

export const toolFormSchema = z.object({
  name: z.string().trim().min(1, "Give the tool a name.").max(LIMITS.toolName),
  category: z.enum(CATEGORIES),
  condition: z.enum(CONDITIONS),
  description: z
    .string()
    .trim()
    .min(1, "Add a short description.")
    .max(LIMITS.toolDescription),
});
export type ToolFormValues = z.infer<typeof toolFormSchema>;

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a date.");

export const requestFormSchema = z
  .object({
    startDate: isoDate,
    endDate: isoDate,
    note: z.string().trim().max(LIMITS.requestNote).optional(),
  })
  .refine((value) => value.endDate >= value.startDate, {
    message: "The end date must be on or after the start date.",
    path: ["endDate"],
  });
export type RequestFormValues = z.infer<typeof requestFormSchema>;

/** First error message from a failed parse, for a single inline alert. */
export function firstIssue(error: z.ZodError): string {
  return error.issues[0]?.message ?? "Please check the form.";
}
