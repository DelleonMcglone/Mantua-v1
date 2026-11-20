/**
 * Task 007 — the weekly prospective report (interim until powered).
 *
 *   npm run prospective:report -w @mantua/server -- [out=../prospective-report] [resamples=2000]
 *
 * Reads the live forecasts and outcomes (migration 0040), the Odds API
 * consensus at each decision time and just before kickoff (Task 001
 * tables), and the frozen manifest; writes report.md and run.json. Live
 * results only — never pooled with the vault or any backtest.
 */

import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { db } from "../db/client.ts";
import { loadConsensus } from "../lib/benchmark/consensus-read.ts";
import { MarketConsensusForecaster } from "../lib/benchmark/market-forecaster.ts";
import { DECISION_OFFSET_MS, joinLive, type LiveGroup } from "../lib/calibration/live.ts";
import { readForecasts, readOutcomes } from "../lib/calibration/live-store.ts";
import { prospectiveMd } from "../lib/evidence/prospective-md.ts";
import { prospectiveLines } from "../lib/evidence/prospective.ts";
import { arg } from "./odds-shared.ts";
import { readFrozen } from "./vault-deps.ts";
import { readRegistry, REGISTRY_PATH as SYNTHESIS_REGISTRY } from "./synthesis-write.ts";

async function main(): Promise<void> {
  const groups = joinLive(await readForecasts(db), await readOutcomes(db), new Map());
  const ids = [...new Set(groups.flatMap((g) => g.rows.map((r) => r.gameId)))];
  const { loader, version } = await loadConsensus(db, ids);
  const at = async (g: LiveGroup, offsetMs: number | null) => {
    const market = new MarketConsensusForecaster(
      loader,
      offsetMs === null
        ? { kind: "closing" }
        : { kind: "offset", hoursBefore: offsetMs / 3_600_000 },
      version,
    );
    const out = new Map<string, number>();
    for (const r of g.rows) {
      const p = await market.predict(r.gameId, r.kickoffMs - (offsetMs ?? 0));
      if (p) out.set(r.gameId, p.pHomeWin);
    }
    return out;
  };
  const decision = new Map<LiveGroup, Map<string, number>>();
  const close = new Map<LiveGroup, Map<string, number>>();
  for (const g of groups) {
    decision.set(g, await at(g, DECISION_OFFSET_MS[g.decision]));
    close.set(g, await at(g, null));
  }
  const frozen = new Set(readFrozen().candidates.map((c) => `${c.name}@${c.version}`));
  for (const id of Object.values(readRegistry(SYNTHESIS_REGISTRY).production))
    frozen.add(`synthesis@${id}`);
  const lines = prospectiveLines(
    groups,
    (g) => decision.get(g) ?? new Map(),
    (g) => close.get(g) ?? new Map(),
    frozen,
    { seed: 20261116, resamples: Number(arg("resamples", "2000")) },
  );
  const asOf = new Date().toISOString();
  const out = join(
    resolve(arg("out", "../prospective-report")),
    `prospective-${asOf.slice(0, 10)}`,
  );
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, "report.md"), prospectiveMd(lines, asOf));
  writeFileSync(
    join(out, "run.json"),
    `${JSON.stringify({ schema: "prospective-run/1", asOf, consensus: version, lines }, null, 2)}\n`,
  );
  console.log(`${String(lines.length)} lines; written: ${out}`);
}

main()
  .then(() => process.exit(0))
  .catch((e: unknown) => {
    console.error(e instanceof Error ? (e.stack ?? e.message) : String(e));
    process.exit(1);
  });
