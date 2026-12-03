import crypto from "crypto";

/** Default replay window for signed webhooks, in seconds (Stripe's own default is 300). */
export const DEFAULT_WEBHOOK_TOLERANCE_SECONDS = 300;

function hmacHex(secret: string, payload: string): string {
  return crypto.createHmac("sha256", secret).update(payload, "utf8").digest("hex");
}

/** Constant-time comparison that is safe for inputs of different lengths. */
export function safeEqualHex(a: string, b: string): boolean {
  const ab = Buffer.from(a, "utf8");
  const bb = Buffer.from(b, "utf8");
  if (ab.length !== bb.length) return false;
  return crypto.timingSafeEqual(ab, bb);
}

/**
 * Verifies a Stripe-style signature header (`t=<unix>,v1=<hex>[,v1=<hex>]`) over the RAW body.
 * Fails closed: a missing header, a missing timestamp, a stale timestamp or no matching v1 all return false.
 */
export function verifyTimestampedSignature(
  rawBody: string,
  header: string | undefined,
  secret: string,
  options: { toleranceSeconds?: number; nowSeconds?: number } = {}
): boolean {
  if (!header || !secret) return false;
  const tolerance = options.toleranceSeconds ?? DEFAULT_WEBHOOK_TOLERANCE_SECONDS;
  const now = options.nowSeconds ?? Math.floor(Date.now() / 1000);

  let timestamp: string | undefined;
  const signatures: string[] = [];
  for (const part of header.split(",")) {
    const idx = part.indexOf("=");
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const value = part.slice(idx + 1).trim();
    if (key === "t") timestamp = value;
    else if (key === "v1" && value) signatures.push(value);
  }

  if (!timestamp || !/^\d+$/.test(timestamp) || signatures.length === 0) return false;
  if (Math.abs(now - Number(timestamp)) > tolerance) return false;

  const expected = hmacHex(secret, `${timestamp}.${rawBody}`);
  return signatures.some((sig) => safeEqualHex(sig, expected));
}

/** Builds a valid signature header. Used by tests and by any internal signer (e.g. n8n). */
export function signTimestamped(rawBody: string, secret: string, nowSeconds = Math.floor(Date.now() / 1000)): string {
  return `t=${nowSeconds},v1=${hmacHex(secret, `${nowSeconds}.${rawBody}`)}`;
}
