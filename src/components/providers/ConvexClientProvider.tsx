"use client";

import { useAuth } from "@clerk/nextjs";
import { ConvexProviderWithAuth, ConvexReactClient } from "convex/react";
import { useCallback, useMemo, type ReactNode } from "react";
import { EnsureProfile } from "./EnsureProfile";

const convexUrl = process.env.NEXT_PUBLIC_CONVEX_URL;
if (!convexUrl) throw new Error("Missing NEXT_PUBLIC_CONVEX_URL. Run `npx convex dev` first.");
const convex = new ConvexReactClient(convexUrl);

/**
 * Hands the Clerk session JWT to Convex, which verifies it (convex/auth.config.ts).
 *
 * We request the default session token rather than a "convex" JWT template so
 * this also works with Clerk keyless development instances. With the Clerk
 * Convex integration enabled, that same session token carries aud="convex".
 */
function useAuthFromClerk() {
  const { isLoaded, isSignedIn, getToken, sessionId } = useAuth();
  const fetchAccessToken = useCallback(
    async ({ forceRefreshToken }: { forceRefreshToken: boolean }) => {
      try {
        return await getToken({ skipCache: forceRefreshToken });
      } catch {
        return null;
      }
    },
    // A new session should trigger a new token fetch.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [sessionId],
  );
  return useMemo(
    () => ({ isLoading: !isLoaded, isAuthenticated: isSignedIn ?? false, fetchAccessToken }),
    [isLoaded, isSignedIn, fetchAccessToken],
  );
}

export function ConvexClientProvider({ children }: { children: ReactNode }) {
  return (
    <ConvexProviderWithAuth client={convex} useAuth={useAuthFromClerk}>
      <EnsureProfile />
      {children}
    </ConvexProviderWithAuth>
  );
}
