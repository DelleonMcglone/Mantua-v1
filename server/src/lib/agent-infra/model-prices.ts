/**
 * Model prices as versioned data (`docs/ops/model-prices/`): what a call
 * cost at the list price in force when it was made. No price lives in code.
 * All arithmetic is on integers, so a cost is exact. A destination, model or
 * time with no price gives null, never zero. Names are matched exactly, so a
 * dated name (`<model>-20261224`) is unpriced until it is listed. The data file is imported, not
 * read from disk, because the deployed server is one bundle.
 */

import { z } from "zod";
import anthropicDoc from "../../../../docs/ops/model-prices/anthropic.json" with { type: "json" };

/** The five counts a call is billed on. */
export const TOKEN_KINDS = [
  "input",
  "output",
  "cacheRead",
  "cacheWrite5m",
  "cacheWrite1h",
] as const;
export type TokenKind = (typeof TOKEN_KINDS)[number];
export type TokenCounts = Record<TokenKind, number>;

/** What a model name may look like in a record; a price for any other name could never be used. */
export const MODEL_NAME = /^[A-Za-z][A-Za-z0-9._:/-]{0,63}$/;

const usd = z.string().regex(/^\d{1,6}(\.\d{1,6})?$/);
const docSchema = z.strictObject({
  destination: z.string().min(1),
  note: z.string(),
  versions: z
    .array(
      z.strictObject({
        version: z.string().regex(/^[a-z0-9][a-z0-9._-]{0,39}$/),
        effectiveFrom: z.iso.datetime(),
        retrievedOn: z.iso.date(),
        source: z.url(),
        models: z
          .record(
            z.string().regex(MODEL_NAME),
            z.strictObject({
              input: usd,
              output: usd,
              cacheRead: usd,
              cacheWrite5m: usd,
              cacheWrite1h: usd,
            }),
          )
          .refine((models) => Object.keys(models).length > 0, "a price version lists no model"),
      }),
    )
    .min(1),
});

interface PriceVersion {
  version: string;
  effectiveFromMs: number;
  /** Millionths of a dollar per million tokens. */
  models: ReadonlyMap<string, Readonly<Record<TokenKind, bigint>>>;
}
/** Versions by destination, oldest first. */
export type PriceBook = ReadonlyMap<string, readonly PriceVersion[]>;

const micros = (decimal: string): bigint => {
  const [whole = "0", part = ""] = decimal.split(".");
  return BigInt(whole + part.padEnd(6, "0"));
};

/**
 * @param docs one price document per destination
 * @returns the prices, ready to look up
 * @throws on a document that is malformed, a repeated destination or version
 *   name, or versions that do not start in order
 */
export function priceBook(docs: readonly unknown[]): PriceBook {
  const book = new Map<string, PriceVersion[]>();
  const names = new Set<string>();
  for (const raw of docs) {
    const doc = docSchema.parse(raw);
    if (book.has(doc.destination)) throw new Error("two price documents for one destination");
    const versions: PriceVersion[] = [];
    for (const v of doc.versions) {
      const effectiveFromMs = Date.parse(v.effectiveFrom);
      if (names.has(v.version)) throw new Error("a price version name is used twice");
      if (effectiveFromMs <= (versions.at(-1)?.effectiveFromMs ?? -Infinity))
        throw new Error("price versions must be listed oldest first");
      names.add(v.version);
      const models = new Map(
        Object.entries(v.models).map(([model, p]) => [
          model,
          {
            input: micros(p.input),
            output: micros(p.output),
            cacheRead: micros(p.cacheRead),
            cacheWrite5m: micros(p.cacheWrite5m),
            cacheWrite1h: micros(p.cacheWrite1h),
          },
        ]),
      );
      versions.push({ version: v.version, effectiveFromMs, models });
    }
    book.set(doc.destination, versions);
  }
  return book;
}

export const MODEL_PRICES: PriceBook = priceBook([anthropicDoc]);

export interface PricedCall {
  priceVersion: string;
  /** Exact, with twelve decimals. */
  costUsd: string;
}

/**
 * @param at the call: where it went, the model that answered, and when it was made
 * @param tokens the counts, each a whole number of at least 0
 * @returns the cost at the version in force at that time, or null when it holds no price for the call
 */
export function priceCall(
  at: { destination: string; model: string; calledAtMs: number },
  tokens: TokenCounts,
  book: PriceBook = MODEL_PRICES,
): PricedCall | null {
  const v = book.get(at.destination)?.findLast((x) => x.effectiveFromMs <= at.calledAtMs);
  const price = v?.models.get(at.model);
  if (v === undefined || price === undefined) return null;
  // Tokens × millionths of a dollar per million tokens = trillionths of a dollar.
  const total = TOKEN_KINDS.reduce((sum, k) => sum + BigInt(tokens[k]) * price[k], 0n);
  const digits = total.toString().padStart(13, "0");
  return { priceVersion: v.version, costUsd: `${digits.slice(0, -12)}.${digits.slice(-12)}` };
}
