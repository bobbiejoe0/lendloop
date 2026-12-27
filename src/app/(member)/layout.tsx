import { auth } from "@clerk/nextjs/server";
import type { ReactNode } from "react";

/**
 * Every page in the (member) group needs a signed-in user. Unauthenticated
 * visitors are sent to sign in. This is a UX guard: the data itself is
 * protected in Convex, which re-checks identity and role on every call.
 */
export default async function MemberLayout({ children }: { children: ReactNode }) {
  await auth.protect();
  return children;
}
