import { defineApp } from "convex/server";
import { v } from "convex/values";

/**
 * Typed environment variables for the Convex deployment.
 *
 * Values are set with `npx convex env set NAME value` (or the dashboard).
 * Nothing secret is ever written in source code.
 */
const app = defineApp({
  env: {
    // Clerk Frontend API URL, e.g. https://verb-noun-00.clerk.accounts.dev
    CLERK_JWT_ISSUER_DOMAIN: v.string(),
    // Expected JWT audience. Set to "convex" when the Clerk Convex integration
    // is enabled (recommended in production). Left unset for Clerk keyless dev.
    CLERK_JWT_AUDIENCE: v.optional(v.string()),

    // Convex -> n8n: where loan events are POSTed, and the HMAC key used to sign them.
    N8N_REQUEST_WEBHOOK_URL: v.optional(v.string()),
    CONVEX_TO_N8N_SECRET: v.optional(v.string()),

    // n8n -> Convex: HMAC key n8n uses to sign calls to our HTTP endpoints.
    N8N_TO_CONVEX_SECRET: v.optional(v.string()),
  },
});

export default app;
