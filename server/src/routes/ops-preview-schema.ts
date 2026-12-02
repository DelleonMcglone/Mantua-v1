import { z } from "zod";

/**
 * Task 028 — request bodies of the trade preview API. Previews are for
 * paper accounts only: there is no live option.
 */
const price = z.number().gt(0).lt(1);
const size = z.number().positive();

export const createSchema = z
  .object({
    contractId: z.string().min(1).max(128),
    accountId: z.string().min(1).max(64),
    kind: z.enum(["market", "limit"]),
    limitPrice: price.nullable().default(null),
    size: size.nullable().default(null),
  })
  // no other field is accepted: there is no live option, and the side is always a buy of the outcome token
  .strict();

export const refreshSchema = z
  .object({
    size: size.optional(),
    limitPrice: price.nullable().optional(),
    kind: z.enum(["market", "limit"]).optional(),
  })
  .strict();

export const confirmSchema = z
  .object({
    side: z.literal("buy"),
    size,
    limitPrice: price.nullable(),
    totalCostUsd: z.number().nullable(),
    maxLossUsd: z.number().nullable(),
    acknowledgePass: z.boolean().optional(),
  })
  .strict();
