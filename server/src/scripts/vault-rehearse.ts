/**
 * Task 007 — rehearsals of the vault pipeline on seasons outside the vault,
 * so the one vault run cannot fail on a code fault.
 *
 *   npm run vault:rehearse -w @mantua/server -- [data=<nflverse cache dir>] [out=../docs/benchmarks]
 *
 * "early-era": fitted on 2001–2003, forecasting 2004–2005 — the vault's
 * data era (no injury reports, no snap counts, no moneylines), so it
 * checks every candidate forecasts there. "with-market": fitted on
 * 2011–2013, forecasting 2014–2015 with closing lines, through the full
 * evaluation (tests, FDR, segment map, economic check). Neither reads a
 * vault season; the loaders would refuse.
 */

import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { closingOdds } from "../lib/models/closing-market.ts";
import { DEV_SETUP, REHEARSALS } from "../lib/vault/frozen.ts";
import { build, evaluate, MODES, rowsOf } from "./evidence-shared.ts";
import { writeEvidenceRun } from "./evidence-report.ts";
import { loadModelData } from "./models-data.ts";
import { arg } from "./odds-shared.ts";

async function main(): Promise<void> {
  const dir = resolve(arg("data", "../.nflverse-cache"));
  const root = resolve(arg("out", "../docs/benchmarks"));
  const opts = { seed: 20261116, resamples: Number(arg("resamples", "2000")) };
  const early = await build(
    await loadModelData(dir, 2005, { first: 1999, pbpFrom: 1999, statsFrom: 1999 }),
    REHEARSALS["early-era"],
  );
  for (const mode of MODES)
    for (const m of early.forecasts[mode].byModel.keys())
      console.log(
        `early-era ${mode} ${m}: ${String(rowsOf(early, mode, m).length)} games forecast`,
      );
  const dev = await build(await loadModelData(dir), DEV_SETUP);
  const withMarket = await build(
    await loadModelData(dir, 2015, {
      first: 2010,
      pbpFrom: 2010,
      statsFrom: 2010,
      injuriesFrom: 2010,
      snapsFrom: 2012,
    }),
    REHEARSALS["with-market"],
  );
  const odds = closingOdds(readFileSync(join(dir, "games.csv"), "utf8"));
  const e = evaluate(withMarket, dev, odds, opts);
  const out = writeEvidenceRun(
    root,
    {
      runId: `rehearsal-007-${new Date().toISOString().slice(0, 10)}`,
      title: "Task 007 rehearsal — vault pipeline on 2014–2015 (not the vault)",
      intro: `${REHEARSALS["with-market"].name}. Same code, rules and family as the vault run. These seasons were input-only before Task 007 and are not part of the vault; the numbers here are a pipeline check, not evidence.`,
      minN: 200,
      config: { rehearsal: REHEARSALS["with-market"], dev: DEV_SETUP, opts },
    },
    e,
  );
  console.log(`written: ${out}`);
}

main()
  .then(() => process.exit(0))
  .catch((e: unknown) => {
    console.error(e instanceof Error ? (e.stack ?? e.message) : String(e));
    process.exit(1);
  });
