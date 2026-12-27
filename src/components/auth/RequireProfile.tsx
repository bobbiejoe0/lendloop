"use client";

import { useConvexAuth, useQuery } from "convex/react";
import type { ReactNode } from "react";
import { api } from "@convex/_generated/api";
import { Alert, Loading } from "@/components/ui/primitives";

export type Me = NonNullable<ReturnType<typeof useMe>>;

export function useMe() {
  const { isAuthenticated } = useConvexAuth();
  return useQuery(api.users.me, isAuthenticated ? {} : "skip");
}

/**
 * Renders children only once Convex has verified the session and the
 * LendLoop profile exists, so protected queries never run too early.
 * `adminOnly` is a UX guard; admin queries are also enforced in Convex.
 */
export function RequireProfile({
  children,
  adminOnly = false,
}: {
  children: (me: Me) => ReactNode;
  adminOnly?: boolean;
}) {
  const { isLoading, isAuthenticated } = useConvexAuth();
  const me = useMe();

  if (isLoading) return <Loading label="Checking your session" />;
  if (!isAuthenticated) return <Alert>Please sign in to continue.</Alert>;
  if (!me) return <Loading label="Setting up your profile" />;
  if (adminOnly && me.role !== "admin") return <Alert>This page is for admins only.</Alert>;
  return <>{children(me)}</>;
}
