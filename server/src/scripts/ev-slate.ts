/**
 * Task 014 — print the weekly EV slate: every mapped winner contract of
 * the next seven days at one size, sorted by the EV interval's low bound.
 * Analysis, not a recommendation; before fees and execution costs.
 *
 *   npm run ev:slate -w @mantua/server -- size=100
 */

import { db } from "../db/client.ts";
import { costModelFromDb } from "../lib/costs/store.ts";
import { errorText } from "../lib/error-text.ts";
import { evSlate } from "../lib/ev/slate.ts";

async function main(): Promise<void> {
  const size = Number(process.argv.find((a) => a.startsWith("size="))?.slice(5) ?? 100);
  if (!Number.isFinite(size) || size <= 0)
    throw new Error("size must be a positive number of contracts");
  const withCosts = process.argv.includes("costs=1");
  const costs = withCosts ? await costModelFromDb(db) : null;
  for (const r of await evSlate(db, Date.now(), size, undefined, costs)) {
    if (!r.evaluable) {
      console.log(`${r.contractId.slice(0, 14)}… ${r.label}: ${r.reason}`);
      continue;
    }
    const e = r.netEv ?? r.ev;
    console.log(
      `${r.contractId.slice(0, 14)}… ${r.label}: ${r.netEv ? "net EV" : "EV"} ${String(e.perContract)} [${String(e.interval.low)}, ${String(e.interval.high)}] at ${String(r.price.averagePrice)} (${r.netEv ? r.netEv.basis : "before fees and execution costs"})${r.netEv ? ` — ${r.netEv.hurdle.note}` : ""}`,
    );
  }
}

main()
  .then(() => process.exit(0))
  .catch((e: unknown) => {
    console.error(errorText(e));
    process.exit(1);
  });
