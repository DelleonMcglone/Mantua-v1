/**
 * Task 020 — the track-record replay: every settled contract (Task 013)
 * assessed again at the saved decision times with only what was stored
 * then (the Task 012 books; never the vault), under the settings and
 * rules in force when the replay runs. A Wait is also assessed at its
 * trigger. Scored like a recorded call: what the contract paid − the net
 * effective price at the call. Configuration and seed are saved in
 * `docs/trade-quality/replay-config.json`. Read-only.
 */

import { readFileSync } from "node:fs";
import type { DB } from "../../db/client.ts";
import type { CostModel } from "../ev/costs.ts";
import { assessTrade } from "./assess-read.ts";
import { settlements } from "./track-read.ts";
import type { ScoredCall } from "./track.ts";

const r4 = (x: number): number => Math.round(x * 10_000) / 10_000 + 0;
const OFFSET_MS: Readonly<Record<string, number>> = {
  "kickoff − 24 h": 24 * 3_600_000,
  "kickoff − 1 h": 3_600_000,
};
export const REPLAY_URL = new URL(
  "../../../../docs/trade-quality/replay-config.json",
  import.meta.url,
);
/** The saved replay configuration. */
export const replayConfig = (): { seed: number; decisions: string[] } =>
  JSON.parse(readFileSync(REPLAY_URL, "utf8")) as { seed: number; decisions: string[] };

/**
 * @param db the Drizzle client
 * @param now unix ms: the settings and rules in force now are applied
 * @param costs the cost model (Task 016)
 * @returns one scored call per evaluable (settled contract, decision time)
 */
export async function replayCalls(db: DB, now: number, costs: CostModel): Promise<ScoredCall[]> {
  const out: ScoredCall[] = [];
  const opts = { costs, versionsAsOf: now };
  for (const s of await settlements(db))
    for (const decision of replayConfig().decisions) {
      const got = await assessTrade(
        db,
        s.contractId,
        "yes",
        s.kickoff.getTime() - (OFFSET_MS[decision] ?? 0),
        opts,
      );
      const price = got?.facts.price.effective ?? null;
      if (!got || price === null) continue;
      const w = got.assessment.wait;
      const later =
        w && w.at < s.kickoff.getTime()
          ? await assessTrade(db, s.contractId, "yes", w.at, opts)
          : null;
      const laterPrice = later?.facts.price.effective ?? null;
      out.push({
        call: got.assessment.call,
        predicted: got.facts.ev.netEvPerContract,
        realized: r4(Number(s.payout) - price),
        ...(w
          ? {
              realizedAtTrigger: laterPrice === null ? null : r4(Number(s.payout) - laterPrice),
              resolvedTo: later?.assessment.call ?? null,
            }
          : {}),
      });
    }
  return out;
}
