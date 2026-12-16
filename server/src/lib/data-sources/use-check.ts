/**
 * Track D4 — the data-source registry checked where games are stored and
 * where finals are read for settlement, not only in the history ingest.
 *
 * Each sports adapter maps to its registry entry. `checkSourceUse` never
 * throws; `guardSourceUse` logs every refusal, and refuses only when the
 * owner's switch DATA_USE_ENFORCE is "1". It is off by default because the
 * registry lists Sportradar as `needs_owner` (unsigned agreement) while the
 * NFL is served from it whenever its key is set: enforcing today would stop
 * that path. With the switch on, an ingest stores nothing from a refused
 * source, and settlement skips it and tries the next provider in the chain.
 */

import { env } from "../../env.ts";
import { logger } from "../logger.ts";
import { assertUse, DataUseRefused, type DataUse } from "./registry.ts";

/** Adapter name (provider.ts `name`) → registry id. */
export const PROVIDER_SOURCE: Readonly<Record<string, string>> = {
  espn: "espn-site-api",
  sportradar: "sportradar-nfl",
};

const warned = new Set<string>();

export type UseCheck = { ok: true } | { ok: false; reason: string };

/** @param provider an adapter name, or a registry id */
export function checkSourceUse(provider: string, use: DataUse): UseCheck {
  const id = PROVIDER_SOURCE[provider] ?? provider;
  try {
    assertUse(id, use);
    return { ok: true };
  } catch (err) {
    if (err instanceof DataUseRefused) return { ok: false, reason: err.message };
    throw err;
  }
}

/**
 * @param where what is asking, for the log
 * @param enforce defaults to the owner's switch
 * @returns false only when the use is refused and enforcement is on
 */
export function guardSourceUse(
  provider: string,
  use: DataUse,
  where: string,
  enforce: boolean = env.DATA_USE_ENFORCE === "1",
): boolean {
  const c = checkSourceUse(provider, use);
  if (c.ok) return true;
  // once per process for each (provider, use, place): the sync runs every few minutes
  const key = `${provider}|${use}|${where}|${String(enforce)}`;
  if (!warned.has(key)) {
    warned.add(key);
    logger.warn(
      { provider, use, where, enforce, reason: c.reason },
      "data use not covered by the registry",
    );
  }
  return !enforce;
}
