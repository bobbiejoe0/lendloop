import { existsSync } from "node:fs";

/** Load .env.local (Clerk dev keys) into process.env for the test runner. */
export function loadLocalEnv() {
  if (existsSync(".env.local")) process.loadEnvFile(".env.local");
  if (!process.env.CLERK_SECRET_KEY || !process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY) {
    throw new Error("Clerk dev keys are missing. See README: Local setup.");
  }
  process.env.CLERK_PUBLISHABLE_KEY ??= process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY;
}

export const E2E_USERS = {
  lender: { email: "lendloop-lender+clerk_test@example.com", firstName: "Lena" },
  borrower: { email: "lendloop-borrower+clerk_test@example.com", firstName: "Ben" },
} as const;
