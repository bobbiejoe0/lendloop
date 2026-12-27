import { ConvexError } from "convex/values";

/**
 * Typed application errors. The `code` is stable for the UI and tests; the
 * `message` is safe to show to the user (it never leaks other users' data).
 */
export type AppErrorCode =
  | "UNAUTHENTICATED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "CONFLICT"
  | "INVALID";

export type AppErrorData = { code: AppErrorCode; message: string };

export function appError(code: AppErrorCode, message: string) {
  return new ConvexError<AppErrorData>({ code, message });
}
