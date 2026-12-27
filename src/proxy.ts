import { clerkMiddleware } from "@clerk/nextjs/server";

/**
 * Makes Clerk's auth state available to server components and route handlers.
 * Route protection happens where the data is: the (member) layout redirects
 * signed-out visitors, and every Convex function checks identity and role.
 */
export default clerkMiddleware();

export const config = {
  matcher: [
    // Skip Next.js internals and static files, unless found in search params
    "/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)",
    "/(api|trpc)(.*)",
  ],
};
