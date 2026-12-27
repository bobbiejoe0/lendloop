"use client";

import { useUser } from "@clerk/nextjs";
import { useConvexAuth, useMutation } from "convex/react";
import { useEffect } from "react";
import { api } from "@convex/_generated/api";

/**
 * After sign-in, create (or refresh) the caller's LendLoop profile in Convex.
 * The display name is a convenience for showing names in the app; the user's
 * identity and role always come from the verified token and the database.
 */
export function EnsureProfile() {
  const { isAuthenticated } = useConvexAuth();
  const { user } = useUser();
  const ensureMe = useMutation(api.users.ensureMe);

  const displayName =
    user?.fullName ||
    user?.username ||
    user?.primaryEmailAddress?.emailAddress.split("@")[0] ||
    undefined;

  useEffect(() => {
    if (!isAuthenticated) return;
    ensureMe({ displayName }).catch(() => {
      // Pages show their own "setting up your profile" state; nothing to do here.
    });
  }, [isAuthenticated, displayName, ensureMe]);

  return null;
}
