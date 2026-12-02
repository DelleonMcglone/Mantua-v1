/**
 * Task 022 — encryption of account data at rest. The values that tie a
 * ledger to a person's account (the account's outside identifier and each
 * venue record id) are stored sealed with AES-256-GCM. A keyed hash
 * (HMAC-SHA-256) of a record id sits beside it so that duplicates can be
 * refused without storing the id in the clear.
 *
 * The key comes from the environment (`PORTFOLIO_DATA_KEY`: 32 random
 * bytes, base64). It is never logged, printed or stored. Node's built-in
 * `crypto` only; no package is added.
 */

import { createCipheriv, createDecipheriv, createHmac, hkdfSync, randomBytes } from "node:crypto";

export interface Vault {
  /** Encrypt a value for storage. */
  seal(text: string): string;
  /** Decrypt a stored value. */
  open(sealed: string): string;
  /** A keyed hash of a value: equal values give equal tags, and the value cannot be read back. */
  tag(text: string): string;
}

/**
 * @param keyBase64 32 bytes, base64
 * @throws when the key is missing or not 32 bytes (the message never includes the key)
 */
export function vaultFrom(keyBase64: string | undefined): Vault {
  const key = Buffer.from(keyBase64 ?? "", "base64");
  if (key.length !== 32)
    throw new Error("PORTFOLIO_DATA_KEY is missing or is not 32 bytes of base64");
  const mac = Buffer.from(hkdfSync("sha256", key, Buffer.alloc(0), "mantua-ledger-tag", 32));
  return {
    seal(text) {
      const iv = randomBytes(12);
      const c = createCipheriv("aes-256-gcm", key, iv);
      const body = Buffer.concat([c.update(text, "utf8"), c.final()]);
      return Buffer.concat([iv, c.getAuthTag(), body]).toString("base64");
    },
    open(sealed) {
      const raw = Buffer.from(sealed, "base64");
      const d = createDecipheriv("aes-256-gcm", key, raw.subarray(0, 12));
      d.setAuthTag(raw.subarray(12, 28));
      return Buffer.concat([d.update(raw.subarray(28)), d.final()]).toString("utf8");
    },
    tag: (text) => createHmac("sha256", mac).update(text).digest("hex"),
  };
}

/** The vault keyed from the environment. */
export const vaultFromEnv = (): Vault => vaultFrom(process.env["PORTFOLIO_DATA_KEY"]);
