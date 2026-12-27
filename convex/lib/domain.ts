import { v, type Infer } from "convex/values";

/**
 * Shared domain vocabulary. Validators live next to the TypeScript types they
 * produce so the schema, function args and UI all agree on the same values.
 */

export const CATEGORIES = [
  "power_tools",
  "hand_tools",
  "garden",
  "kitchen",
  "camping",
  "cleaning",
  "ladders",
  "other",
] as const satisfies readonly Category[];

export const CATEGORY_LABELS: Record<Category, string> = {
  power_tools: "Power tools",
  hand_tools: "Hand tools",
  garden: "Garden",
  kitchen: "Kitchen",
  camping: "Camping",
  cleaning: "Cleaning",
  ladders: "Ladders",
  other: "Other",
};

export const CONDITIONS = ["new", "good", "fair", "worn"] as const satisfies readonly Condition[];

export const CONDITION_LABELS: Record<Condition, string> = {
  new: "Like new",
  good: "Good",
  fair: "Fair",
  worn: "Well used",
};

export const LOAN_STATUSES = [
  "pending",
  "approved",
  "declined",
  "cancelled",
  "returned",
] as const satisfies readonly LoanStatus[];

export const ROLES = ["admin", "user"] as const satisfies readonly Role[];

export const categoryValidator = v.union(
  v.literal("power_tools"),
  v.literal("hand_tools"),
  v.literal("garden"),
  v.literal("kitchen"),
  v.literal("camping"),
  v.literal("cleaning"),
  v.literal("ladders"),
  v.literal("other"),
);
export const conditionValidator = v.union(
  v.literal("new"),
  v.literal("good"),
  v.literal("fair"),
  v.literal("worn"),
);
export const loanStatusValidator = v.union(
  v.literal("pending"),
  v.literal("approved"),
  v.literal("declined"),
  v.literal("cancelled"),
  v.literal("returned"),
);
export const roleValidator = v.union(v.literal("admin"), v.literal("user"));

export const activityKindValidator = v.union(
  v.literal("notification"),
  v.literal("reminder"),
);
export const activityStatusValidator = v.union(
  v.literal("sent"),
  v.literal("failed"),
);

export const loanEventTypeValidator = v.union(
  v.literal("loan.requested"),
  v.literal("loan.approved"),
  v.literal("loan.declined"),
  v.literal("loan.cancelled"),
  v.literal("loan.returned"),
);

export type Category = Infer<typeof categoryValidator>;
export type Condition = Infer<typeof conditionValidator>;
export type LoanStatus = Infer<typeof loanStatusValidator>;
export type Role = Infer<typeof roleValidator>;
export type ActivityKind = Infer<typeof activityKindValidator>;
export type ActivityStatus = Infer<typeof activityStatusValidator>;
export type LoanEventType = Infer<typeof loanEventTypeValidator>;

/** Input limits, enforced server side (and mirrored in the UI for nicer errors). */
export const LIMITS = {
  toolName: 80,
  toolDescription: 500,
  displayName: 60,
  requestNote: 300,
  maxLoanDays: 30,
  maxAdvanceDays: 180,
} as const;
