// n8n Code node: "Verify Convex signature" (mode: run once for all items)
//
// Checks the HMAC that Convex put on this webhook (see convex/lib/hmac.ts):
//   x-lendloop-signature = "v1=" + hex(HMAC_SHA256(secret, `${timestamp}.${rawBody}`))
// The secret comes from the LENDLOOP_CONVEX_TO_N8N_SECRET environment variable,
// so it never appears in this workflow or its exported JSON.
const crypto = require('crypto');
const TOLERANCE_SECONDS = 300;

const secret = $env.LENDLOOP_CONVEX_TO_N8N_SECRET;
if (!secret) throw new Error('LENDLOOP_CONVEX_TO_N8N_SECRET is not configured');

const item = $input.first();
const headers = item.json.headers || {};
const timestamp = String(headers['x-lendloop-timestamp'] || '');
const signature = String(headers['x-lendloop-signature'] || '');

// Verify against the exact bytes Convex signed (Webhook node option "Raw Body").
const binary = item.binary && item.binary.data;
const rawBody = binary
  ? Buffer.from(binary.data, 'base64').toString('utf8')
  : JSON.stringify(item.json.body);

const reject = (reason) => [{ json: { valid: false, reason } }];

if (!/^\d{1,12}$/.test(timestamp) || !signature) return reject('missing_headers');
if (Math.abs(Date.now() / 1000 - Number(timestamp)) > TOLERANCE_SECONDS) return reject('stale');

const expected =
  'v1=' + crypto.createHmac('sha256', secret).update(`${timestamp}.${rawBody}`).digest('hex');
const a = Buffer.from(expected);
const b = Buffer.from(signature);
if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return reject('bad_signature');

return [{ json: { valid: true, event: JSON.parse(rawBody) } }];
