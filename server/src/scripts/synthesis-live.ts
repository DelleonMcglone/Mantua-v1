/**
 * Task 008 — the synthesis in the hourly live recorder. For each due
 * (game, decision time) it synthesizes with that decision time's frozen
 * production version from docs/synthesis/registry.json, anchored on the
 * Odds API consensus as it stood at the recording time (never later), and
 * returns one `synthesis` row per game whose market exists. Eligible
 * models' forecasts come from the same run's rows; a specialist's
 * adjustment is its log-odds minus Elo's (exactly 0 when silent, since the
 * specialists have no intercept). Games without a market are counted,
 * never synthesized from models alone.
 */

import type { DB } from "../db/client.ts";
import { loadConsensus } from "../lib/benchmark/consensus-read.ts";
import type { LiveForecastRow } from "../lib/calibration/live.ts";
import { consensusAsOf } from "../lib/odds/as-of.ts";
import { readRegistry, REGISTRY_PATH } from "./synthesis-write.ts";
import type { Registry } from "../lib/synthesis/registry.ts";
import type { ConsensusLoader } from "../lib/benchmark/market-forecaster.ts";
import { synthesizeFrom } from "../lib/synthesis/synthesize.ts";
import { ADJUSTING_SPECIALISTS, toLogit } from "../lib/synthesis/terms.ts";
import type { CandidateForecast } from "../lib/synthesis/types.ts";
import { LABEL } from "./evidence-shared.ts";

/** The eligible models' forecasts for one game and decision from this run's rows. */
function forecastsOf(
  rows: readonly LiveForecastRow[],
  d: LiveForecastRow,
  eligible: readonly string[],
) {
  const mine = rows.filter((r) => r.gameId === d.gameId && r.decision === d.decision);
  const elo = mine.find((r) => r.model === "elo")?.pHomeWin;
  const out: Partial<Record<string, CandidateForecast>> = {};
  for (const model of eligible) {
    const p = mine.find((r) => r.model === model)?.pHomeWin;
    if (p === undefined) continue;
    if (!ADJUSTING_SPECIALISTS.has(model)) out[model] = { p };
    else if (elo !== undefined)
      out[model] = { p, adjustment: toLogit(p) - toLogit(elo), silent: false };
  }
  return out;
}

/**
 * @param registry the committed version registry
 * @param load the consensus rows of a game
 * @param rows this run's model forecasts (one synthesis per game and decision among them)
 * @param nowMs the recording time; no consensus newer than it is used
 */
export async function synthesisRows(
  registry: Registry,
  load: ConsensusLoader,
  rows: readonly LiveForecastRow[],
  nowMs: number,
): Promise<{ rows: LiveForecastRow[]; noMarket: number }> {
  const due = [...new Map(rows.map((r) => [`${r.gameId}|${r.decision}`, r])).values()];
  const out: LiveForecastRow[] = [];
  let noMarket = 0;
  for (const d of due) {
    const id = registry.production[LABEL[d.decision]];
    const v = registry.versions.find((x) => x.id === id);
    if (!v) throw new Error(`no production synthesis version for ${LABEL[d.decision]}`);
    const point = consensusAsOf(await load(d.gameId), Math.min(nowMs, d.kickoffMs));
    const o = synthesizeFrom(
      v,
      d.gameId,
      nowMs,
      point ? { p: point.homeProb, asOf: point.asOfMs } : null,
      forecastsOf(rows, d, v.gate.eligible),
    );
    if (o.p === null) {
      noMarket += 1;
      continue;
    }
    out.push({
      ...d,
      model: "synthesis",
      modelVersion: v.id,
      pHomeWin: o.p,
      inputs: { ...d.inputs, synthesis: { ...o } },
    });
  }
  return { rows: out, noMarket };
}

/** The recorder's entry: the committed registry and the database's consensus. */
export async function recordSynthesis(db: DB, rows: readonly LiveForecastRow[], nowMs: number) {
  const { loader } = await loadConsensus(db, [...new Set(rows.map((r) => r.gameId))]);
  return synthesisRows(readRegistry(REGISTRY_PATH), loader, rows, nowMs);
}
