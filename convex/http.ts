import { httpRouter } from "convex/server";
import { z } from "zod";
import { internal } from "./_generated/api";
import { env, httpAction } from "./_generated/server";
import { toIsoDate } from "./lib/dates";
import { SIGNATURE_HEADER, TIMESTAMP_HEADER, verifySignature } from "./lib/hmac";

/**
 * HTTP endpoints called by n8n. Every request must carry a valid HMAC
 * signature made with N8N_TO_CONVEX_SECRET (see lib/hmac.ts). Bodies are
 * parsed with strict zod schemas: unknown fields are rejected.
 */

const json = (status: number, data: unknown) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });

const MAX_BODY_BYTES = 16 * 1024;

/** Verify the signature and parse the body, or return the error response to send. */
async function readSignedJson<T>(
  request: Request,
  schema: z.ZodType<T>,
): Promise<{ data: T } | { response: Response }> {
  const secret = env.N8N_TO_CONVEX_SECRET;
  if (!secret) return { response: json(503, { error: "automation_not_configured" }) };

  const body = await request.text();
  if (body.length > MAX_BODY_BYTES) return { response: json(413, { error: "body_too_large" }) };

  const verified = await verifySignature({
    secret,
    body,
    timestamp: request.headers.get(TIMESTAMP_HEADER),
    signature: request.headers.get(SIGNATURE_HEADER),
  });
  // Same response for every signature failure, so callers learn nothing useful.
  if (!verified.ok) return { response: json(401, { error: "invalid_signature" }) };

  let raw: unknown;
  try {
    raw = JSON.parse(body);
  } catch {
    return { response: json(400, { error: "invalid_json" }) };
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    return { response: json(400, { error: "invalid_body", issues: z.flattenError(parsed.error).fieldErrors }) };
  }
  return { data: parsed.data };
}

const isoDateTimeToMs = z.iso.datetime({ offset: true }).transform((value) => Date.parse(value));
const idempotencyKey = z.string().regex(/^[a-z_]+:[A-Za-z0-9:_-]{1,180}$/, "bad idempotency key");

const overdueRequestSchema = z.strictObject({
  limit: z.number().int().min(1).max(100).default(50),
});

const activitySchema = z.strictObject({
  idempotencyKey,
  loanId: z.string().min(1).max(64),
  kind: z.enum(["notification", "reminder"]),
  status: z.enum(["sent", "failed"]),
  channel: z.string().max(40).optional(),
  detail: z.string().max(300).optional(),
  occurredAt: isoDateTimeToMs.optional(),
});

const failureSchema = z.strictObject({
  idempotencyKey,
  workflow: z.string().min(1).max(120),
  executionId: z.string().min(1).max(64),
  node: z.string().max(120).optional(),
  message: z.string().min(1).max(500),
  occurredAt: isoDateTimeToMs.optional(),
});

const http = httpRouter();

/** n8n daily schedule: which loans need a reminder today? (POST so the request body is signed.) */
http.route({
  path: "/automation/overdue-loans",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const result = await readSignedJson(request, overdueRequestSchema);
    if ("response" in result) return result.response;
    const asOf = toIsoDate(Date.now()); // the server decides what "today" is
    const loans = await ctx.runQuery(internal.automation.listOverdue, {
      today: asOf,
      limit: result.data.limit,
    });
    return json(200, { asOf, count: loans.length, loans });
  }),
});

/** n8n write-back: a notification or reminder was sent (or failed). Idempotent. */
http.route({
  path: "/automation/activity",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const result = await readSignedJson(request, activitySchema);
    if ("response" in result) return result.response;
    const outcome = await ctx.runMutation(internal.automation.recordActivity, result.data);
    if (!outcome.ok) return json(404, { error: outcome.error });
    return json(outcome.duplicate ? 200 : 201, outcome);
  }),
});

/** n8n error workflow: record a failed execution so it shows up in the admin view. */
http.route({
  path: "/automation/failures",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const result = await readSignedJson(request, failureSchema);
    if ("response" in result) return result.response;
    const outcome = await ctx.runMutation(internal.automation.recordFailure, result.data);
    return json(outcome.duplicate ? 200 : 201, outcome);
  }),
});

export default http;
