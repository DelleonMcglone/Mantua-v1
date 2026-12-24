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
import { mayBePriced } from "../ev/ev-inputs-read.ts";
import { forgetTopSeries } from "../uncertainty/read.ts";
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

/** Prechecks in flight at once: small single-contract reads. */
const PRECHECKS = 6;

/**
 * Bounded (2026-12-24): the season's settled spreads and totals grew to
 * thousands of assessments an hour, all dropped for want of a price. A
 * contract that cannot have one is now set aside first (`mayBePriced`); the
 * rest are assessed one decision time after another, and each time's
 * venue-wide series is dropped before the next.
 * @param db the Drizzle client
 * @param now unix ms: the settings and rules in force now are applied
 * @param costs the cost model (Task 016)
 * @returns one scored call per evaluable (settled contract, decision time), in settlement order
 */
export async function replayCalls(db: DB, now: number, costs: CostModel): Promise<ScoredCall[]> {
  const opts = { costs, versionsAsOf: now };
  const { decisions } = replayConfig();
  const all = (await settlements(db)).flatMap((s) =>
    decisions.map((d) => ({ s, at: s.kickoff.getTime() - (OFFSET_MS[d] ?? 0) })),
  );
  const items = all.map((x, order) => ({ ...x, order }));
  const kept: typeof items = [];
  for (let i = 0; i < items.length; i += PRECHECKS) {
    const some = items.slice(i, i + PRECHECKS);
    const may = await Promise.all(some.map((x) => mayBePriced(db, x.s.contractId, x.at)));
    kept.push(...some.filter((_, k) => may[k]));
  }
  kept.sort((a, b) => a.at - b.at || a.order - b.order);
  const out: { order: number; scored: ScoredCall }[] = [];
  let time: number | null = null;
  for (const { s, at, order } of kept) {
    if (at !== time) forgetTopSeries();
    time = at;
    const got = await assessTrade(db, s.contractId, "yes", at, opts);
    const price = got?.facts.price.effective ?? null;
    if (!got || price === null) continue;
    const w = got.assessment.wait;
    const later =
      w && w.at < s.kickoff.getTime()
        ? await assessTrade(db, s.contractId, "yes", w.at, opts)
        : null;
    const laterPrice = later?.facts.price.effective ?? null;
    out.push({
      order,
      scored: {
        call: got.assessment.call,
        predicted: got.facts.ev.netEvPerContract,
        realized: r4(Number(s.payout) - price),
        ...(w
          ? {
              realizedAtTrigger: laterPrice === null ? null : r4(Number(s.payout) - laterPrice),
              resolvedTo: later?.assessment.call ?? null,
            }
          : {}),
      },
    });
  }
  forgetTopSeries();
  return out.sort((a, b) => a.order - b.order).map((x) => x.scored);
}
