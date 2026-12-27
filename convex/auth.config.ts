import type { AuthConfig } from "convex/server";
import { env } from "./_generated/server";

/**
 * Convex validates the Clerk session JWT (signature via Clerk's JWKS, issuer,
 * expiry) on every request. `ctx.auth.getUserIdentity()` only returns an
 * identity for tokens that pass.
 *
 * We use the `customJwt` provider so the app runs against a Clerk keyless
 * development instance, whose default session token has no "convex"
 * audience. For production, enable the Clerk Convex integration and switch to
 * the standard provider, which also pins the audience:
 *
 *   { domain: env.CLERK_JWT_ISSUER_DOMAIN, applicationID: "convex" }
 *
 * (see README, "Production changes").
 */
const issuer = env.CLERK_JWT_ISSUER_DOMAIN.replace(/\/$/, "");

export default {
  providers: [
    {
      type: "customJwt",
      issuer,
      jwks: `${issuer}/.well-known/jwks.json`,
      algorithm: "RS256",
    },
  ],
} satisfies AuthConfig;
