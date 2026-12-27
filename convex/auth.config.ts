import type { AuthConfig } from "convex/server";
import { env } from "./_generated/server";

/**
 * Convex validates the Clerk session JWT on every request.
 *
 * We use the `customJwt` provider so the app also runs with Clerk keyless
 * (development) instances, where the session token has no "convex" audience.
 * In production, enable the Clerk Convex integration and set
 * CLERK_JWT_AUDIENCE=convex so tokens are also checked for the right audience.
 */
const issuer = env.CLERK_JWT_ISSUER_DOMAIN.replace(/\/$/, "");
const audience = env.CLERK_JWT_AUDIENCE;

export default {
  providers: [
    {
      type: "customJwt",
      issuer,
      jwks: `${issuer}/.well-known/jwks.json`,
      algorithm: "RS256",
      ...(audience ? { applicationID: audience } : {}),
    },
  ],
} satisfies AuthConfig;
