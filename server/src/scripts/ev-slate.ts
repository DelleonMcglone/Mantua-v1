/**
 * Task 014 — print the weekly EV slate: every mapped winner contract of
 * the next seven days at one size, sorted by the EV interval's low bound.
 * Analysis, not a recommendation; before fees and execution costs.
 *
 *   npm run ev:slate -w @mantua/server -- size=100
 */

import { db } from "../db/client.ts";
import { errorText } from "../lib/error-text.ts";
import { evSlate } from "../lib/ev/slate.ts";

async function main(): Promise<void> {
  const size = Number(process.argv.find((a) => a.startsWith("size="))?.slice(5) ?? 100);
  if (!Number.isFinite(size) || size <= 0)
    throw new Error("size must be a positive number of contracts");
  for (const r of await evSlate(db, Date.now(), size)) {
    const ev = r.evaluable
      ? `EV ${String(r.ev.perContract)} [${String(r.ev.interval.low)}, ${String(r.ev.interval.high)}] at ${String(r.price.averagePrice)}`
      : r.reason;
    console.log(
      `${r.contractId.slice(0, 14)}… ${r.label}: ${ev}${r.evaluable ? " (before fees and execution costs)" : ""}`,
    );
  }
}

main()
  .then(() => process.exit(0))
  .catch((e: unknown) => {
    console.error(errorText(e));
    process.exit(1);
  });
