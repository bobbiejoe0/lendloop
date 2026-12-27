/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { api } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import schema from "../schema";

// Named with two dots so the Convex bundler skips this file (it uses import.meta).
/** All Convex function modules, for convex-test (test files and auth config excluded). */
export const modules = import.meta.glob([
  "../*.ts",
  "../lib/*.ts",
  "../_generated/*.js",
  "!../**/*.test.ts",
  "!../auth.config.ts",
]);

export const TEST_SECRETS = {
  n8nToConvex: "test-n8n-to-convex-secret-0123456789abcdef",
  convexToN8n: "test-convex-to-n8n-secret-0123456789abcdef",
};

export function setup() {
  return convexTest(schema, modules);
}

export type TestBackend = ReturnType<typeof setup>;

/** Sign in as a fresh user and create their profile. Returns a client acting as that user. */
export async function signUp(t: TestBackend, name: string, role: "user" | "admin" = "user") {
  const as = t.withIdentity({ subject: `user_${name}`, issuer: "https://test.clerk", name });
  const userId: Id<"users"> = await as.mutation(api.users.ensureMe, {});
  if (role === "admin") {
    await t.run((ctx) => ctx.db.patch("users", userId, { role: "admin" }));
  }
  return { as, userId };
}

export async function listTool(as: Awaited<ReturnType<typeof signUp>>["as"], name = "Cordless drill") {
  return await as.mutation(api.tools.create, {
    name,
    category: "power_tools",
    condition: "good",
    description: "18V with two batteries.",
  });
}

export const isoDay = (offsetDays: number, from = Date.now()) =>
  new Date(from + offsetDays * 86_400_000).toISOString().slice(0, 10);
