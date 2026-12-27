import { clerkMiddleware, createRouteMatcher } from "@clerk/nextjs/server";

/**
 * Route-level protection (Next.js 16 "proxy", formerly middleware).
 * This is a UX convenience only: it redirects signed-out visitors to sign in.
 * The real access control is enforced in every Convex function.
 */
const isProtectedRoute = createRouteMatcher([
  "/tools(.*)",
  "/listings(.*)",
  "/requests(.*)",
  "/incoming(.*)",
  "/admin(.*)",
]);

export default clerkMiddleware(async (auth, request) => {
  if (isProtectedRoute(request)) await auth.protect();
});

export const config = {
  matcher: [
    // Skip Next.js internals and static files, unless found in search params
    "/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)",
    "/(api|trpc)(.*)",
  ],
};
