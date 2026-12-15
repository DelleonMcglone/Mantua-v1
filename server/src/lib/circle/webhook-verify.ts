import { createPublicKey, createVerify, type KeyObject } from "node:crypto";
import { env } from "../../env.ts";
import { logger } from "../logger.ts";

/**
 * C-015 — Circle webhook signature verification.
 *
 * Circle signs every v2 notification with ECDSA-SHA256 over the RAW body
 * (re-serializing the JSON changes the byte order and breaks the
 * signature). The key that signed it is identified by the `X-Circle-Key-Id`
 * header; its public half is fetched from `/v2/notifications/publicKey/{id}`
 * with the regular API key and is static per key id, so it is cached here.
 * https://developers.circle.com/api-reference/verify-webhook-signatures
 */

export const CIRCLE_PUBLIC_KEY_URL = "https://api.circle.com/v2/notifications/publicKey";

const keyCache = new Map<string, KeyObject>();

/**
 * SEC-006 residual — key ids Circle answered "no such key" for, with the
 * time the answer expires. Without it, a flood of random UUIDs makes one
 * API-key-authenticated fetch each. Bounded: the oldest entry is dropped
 * past NEGATIVE_CACHE_MAX. Only 4xx answers are cached; a 5xx or a network
 * error is Circle's outage, not a verdict on the id, so it is retried.
 */
const negativeCache = new Map<string, number>();
export const NEGATIVE_CACHE_TTL_MS = 5 * 60 * 1000;
export const NEGATIVE_CACHE_MAX = 256;

function rememberMiss(keyId: string, now: number): void {
  negativeCache.delete(keyId);
  negativeCache.set(keyId, now + NEGATIVE_CACHE_TTL_MS);
  while (negativeCache.size > NEGATIVE_CACHE_MAX) {
    const oldest = negativeCache.keys().next().value;
    if (oldest === undefined) break;
    negativeCache.delete(oldest);
  }
}

function knownMiss(keyId: string, now: number): boolean {
  const until = negativeCache.get(keyId);
  if (until === undefined) return false;
  if (until > now) return true;
  negativeCache.delete(keyId);
  return false;
}

/** Test seam: forget every cached key and miss. */
export function resetCircleKeyCachesForTests(): void {
  keyCache.clear();
  negativeCache.clear();
}

/**
 * SEC-006 residual — when the owner has configured the notification key id
 * (`CIRCLE_WEBHOOK_KEY_ID`), only that id is accepted; any other is refused
 * before a fetch. Unset → any well-formed id may be looked up, as before.
 */
export function webhookKeyIdAllowed(keyId: string, expected: string | undefined): boolean {
  if (expected === undefined || expected === "") return true;
  return keyId.toLowerCase() === expected.toLowerCase();
}

/**
 * Fetch (and cache) the Circle public key for a notification key id.
 * Returns null when credentials are missing or the key cannot be fetched —
 * the caller must then reject the notification (fail closed).
 */
/** SEC-006 — Circle notification key ids are UUIDs; anything else is refused unfetched. */
export const CIRCLE_KEY_ID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function circleWebhookPublicKey(
  keyId: string,
  now: number = Date.now(),
): Promise<KeyObject | null> {
  // SEC-006 — the key id comes from an unauthenticated header and is placed
  // in an API-key-authenticated URL: refuse anything that is not a UUID, so
  // a crafted id cannot walk to another Circle path or grow the key cache.
  if (!CIRCLE_KEY_ID_PATTERN.test(keyId)) {
    logger.warn("circle webhook: malformed key id refused");
    return null;
  }
  const cached = keyCache.get(keyId);
  if (cached) return cached;
  if (knownMiss(keyId, now)) return null;
  if (!env.CIRCLE_API_KEY) {
    logger.error("circle webhook: CIRCLE_API_KEY unset — cannot fetch notification public key");
    return null;
  }
  try {
    const res = await fetch(`${CIRCLE_PUBLIC_KEY_URL}/${keyId}`, {
      headers: { Authorization: `Bearer ${env.CIRCLE_API_KEY}` },
    });
    if (!res.ok) {
      logger.error({ status: res.status, keyId }, "circle webhook: public key fetch failed");
      if (res.status >= 400 && res.status < 500) rememberMiss(keyId, now);
      return null;
    }
    const { data } = (await res.json()) as { data?: { publicKey?: string } };
    if (!data?.publicKey) {
      logger.error({ keyId }, "circle webhook: public key response missing data.publicKey");
      rememberMiss(keyId, now);
      return null;
    }
    const key = createPublicKey({
      key: Buffer.from(data.publicKey, "base64"),
      format: "der",
      type: "spki",
    });
    keyCache.set(keyId, key);
    return key;
  } catch (err) {
    logger.error({ err, keyId }, "circle webhook: public key fetch threw");
    return null;
  }
}

/**
 * Verify a notification's `X-Circle-Signature` (base64 ECDSA-SHA256 over the
 * raw body) against the public key named by `X-Circle-Key-Id`. Missing
 * headers, an unfetchable key, or a bad signature all fail closed.
 */
export async function verifyCircleWebhookSignature(args: {
  rawBody: Buffer;
  signature: string | undefined;
  keyId: string | undefined;
}): Promise<boolean> {
  if (!args.signature || !args.keyId) return false;
  if (!webhookKeyIdAllowed(args.keyId, env.CIRCLE_WEBHOOK_KEY_ID)) {
    logger.warn("circle webhook: key id is not the configured CIRCLE_WEBHOOK_KEY_ID");
    return false;
  }
  const key = await circleWebhookPublicKey(args.keyId);
  if (!key) return false;
  const verifier = createVerify("SHA256");
  verifier.update(args.rawBody);
  return verifier.verify(key, args.signature, "base64");
}

/**
 * Verify a raw signature against an already-resolved key — the testable
 * seam (signature math without the network fetch).
 */
export function verifySignatureWithKey(
  rawBody: Buffer,
  signature: string,
  key: KeyObject,
): boolean {
  const verifier = createVerify("SHA256");
  verifier.update(rawBody);
  return verifier.verify(key, signature, "base64");
}
