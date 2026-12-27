import { describe, expect, it } from "vitest";
import {
  SIGNATURE_HEADER,
  TIMESTAMP_HEADER,
  computeSignature,
  signRequest,
  timingSafeEqual,
  verifySignature,
} from "./hmac";

const SECRET = "unit-test-secret-0123456789abcdef0123";
const BODY = JSON.stringify({ hello: "world", n: 1 });
const NOW = Date.UTC(2026, 11, 27, 9, 0, 0);

async function signed(body = BODY, nowMs = NOW) {
  const headers = await signRequest(SECRET, body, nowMs);
  return { timestamp: headers[TIMESTAMP_HEADER], signature: headers[SIGNATURE_HEADER] };
}

describe("HMAC request signing", () => {
  it("produces a v1 hex signature over `${timestamp}.${body}`", async () => {
    const { timestamp, signature } = await signed();
    expect(timestamp).toBe(String(NOW / 1000));
    expect(signature).toMatch(/^v1=[0-9a-f]{64}$/);
    expect(signature).toBe(await computeSignature(SECRET, NOW / 1000, BODY));
  });

  it("matches Node's crypto.createHmac, which the n8n Code nodes use", async () => {
    // Expected value computed independently with:
    // require("crypto").createHmac("sha256", "Jefe").update("0.what do ya want for nothing?").digest("hex")
    await expect(computeSignature("Jefe", 0, "what do ya want for nothing?")).resolves.toBe(
      "v1=37f471929915ccd2cbbe79feb84ffcff4f2bb25e15fc41c2506687331ae179cc",
    );
  });

  it("verifies a valid signature", async () => {
    const { timestamp, signature } = await signed();
    await expect(
      verifySignature({ secret: SECRET, body: BODY, timestamp, signature, nowMs: NOW }),
    ).resolves.toEqual({ ok: true });
  });

  it("rejects a tampered body", async () => {
    const { timestamp, signature } = await signed();
    const result = await verifySignature({
      secret: SECRET,
      body: BODY.replace("world", "w0rld"),
      timestamp,
      signature,
      nowMs: NOW,
    });
    expect(result).toEqual({ ok: false, reason: "bad_signature" });
  });

  it("rejects a signature made with a different secret", async () => {
    const headers = await signRequest("another-secret-0123456789abcdef0123", BODY, NOW);
    const result = await verifySignature({
      secret: SECRET,
      body: BODY,
      timestamp: headers[TIMESTAMP_HEADER],
      signature: headers[SIGNATURE_HEADER],
      nowMs: NOW,
    });
    expect(result).toEqual({ ok: false, reason: "bad_signature" });
  });

  it("rejects a changed timestamp (it is part of the signed message)", async () => {
    const { signature } = await signed();
    const result = await verifySignature({
      secret: SECRET,
      body: BODY,
      timestamp: String(NOW / 1000 + 1),
      signature,
      nowMs: NOW,
    });
    expect(result).toEqual({ ok: false, reason: "bad_signature" });
  });

  it("rejects replays outside the 5 minute window, in either direction", async () => {
    const { timestamp, signature } = await signed();
    const late = await verifySignature({
      secret: SECRET,
      body: BODY,
      timestamp,
      signature,
      nowMs: NOW + 301_000,
    });
    const early = await verifySignature({
      secret: SECRET,
      body: BODY,
      timestamp,
      signature,
      nowMs: NOW - 301_000,
    });
    expect(late).toEqual({ ok: false, reason: "stale" });
    expect(early).toEqual({ ok: false, reason: "stale" });
    await expect(
      verifySignature({ secret: SECRET, body: BODY, timestamp, signature, nowMs: NOW + 299_000 }),
    ).resolves.toEqual({ ok: true });
  });

  it("rejects missing or malformed headers", async () => {
    const { timestamp, signature } = await signed();
    await expect(
      verifySignature({ secret: SECRET, body: BODY, timestamp: null, signature, nowMs: NOW }),
    ).resolves.toEqual({ ok: false, reason: "missing_headers" });
    await expect(
      verifySignature({ secret: SECRET, body: BODY, timestamp, signature: null, nowMs: NOW }),
    ).resolves.toEqual({ ok: false, reason: "missing_headers" });
    await expect(
      verifySignature({ secret: SECRET, body: BODY, timestamp: "12abc", signature, nowMs: NOW }),
    ).resolves.toEqual({ ok: false, reason: "bad_timestamp" });
    await expect(
      verifySignature({ secret: SECRET, body: BODY, timestamp, signature: "sha256=abc", nowMs: NOW }),
    ).resolves.toEqual({ ok: false, reason: "bad_signature" });
  });
});

describe("timingSafeEqual", () => {
  it("compares strings without short-circuiting on the first difference", () => {
    expect(timingSafeEqual("abc", "abc")).toBe(true);
    expect(timingSafeEqual("abc", "abd")).toBe(false);
    expect(timingSafeEqual("abc", "abcd")).toBe(false);
    expect(timingSafeEqual("", "")).toBe(true);
  });
});
