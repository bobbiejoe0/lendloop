// n8n Code node: "Sign request for Convex" (mode: run once for each item)
//
// Expects the previous node to output `{ convexRequest: { ...json body } }`.
// Produces the exact body string plus HMAC headers for the HTTP Request node,
// which sends `body` unchanged so the signature matches byte for byte.
// The key comes from LENDLOOP_N8N_TO_CONVEX_SECRET (environment variable).
const crypto = require('crypto');

const secret = $env.LENDLOOP_N8N_TO_CONVEX_SECRET;
if (!secret) throw new Error('LENDLOOP_N8N_TO_CONVEX_SECRET is not configured');
if (!$json.convexRequest) throw new Error('Nothing to sign: missing convexRequest');

const body = JSON.stringify($json.convexRequest);
const timestamp = String(Math.floor(Date.now() / 1000));
const signature =
  'v1=' + crypto.createHmac('sha256', secret).update(`${timestamp}.${body}`).digest('hex');

return { json: { body, timestamp, signature } };
