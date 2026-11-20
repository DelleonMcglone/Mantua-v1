/**
 * Task 009 — the three case sets the evaluation explains:
 *   A — both decision times against the closing line, 2021–2024;
 *   B — both decision times against the decision-time consensus, 2025;
 *   C — 2025's kickoff − 24 h forecasts explained at kickoff − 1 h against
 *       the consensus then, with the market's move in between (the only
 *       set where information timing can fire).
 */

import { OFFSET_MS } from "../lib/adjust/features.ts";
import { marketMove, type MarketMove } from "../lib/explain/timing.ts";
import { LABEL, MODES } from "./evidence-shared.ts";
import type { Built009 } from "./explain-build.ts";
import type { Snapshots } from "./explain-market.ts";
import { casesFor, marketFits, type GameCase } from "./explain-sets.ts";
import type { ModelData } from "./models-data.ts";

const H = 3_600_000;
const TESTS = [2021, 2022, 2023, 2024, 2025];
export const STALE = "kickoff − 24 h forecast at kickoff − 1 h";

export function allCases(
  data: ModelData,
  b: Record<"report" | "inactives", Built009>,
  snaps: Snapshots | { note: string },
): GameCase[] {
  const cases: GameCase[] = [];
  for (const mode of MODES) {
    const base = {
      ctx: data.ctx,
      rows: b[mode].series.rows,
      terms: b[mode].terms,
      fits: marketFits(b[mode].series.rows, data.closing, TESTS, 2016),
      checkUnconfirmedAtMs: mode === "report" ? OFFSET_MS.report : null,
      asOfOffsetMs: OFFSET_MS[mode],
      modelOffsetMs: OFFSET_MS[mode],
      decision: LABEL[mode],
    };
    cases.push(
      ...casesFor({
        ...base,
        set: "A: closing line, 2021–2024",
        seasons: [2021, 2022, 2023, 2024],
        market: data.closing,
      }),
    );
    if ("points" in snaps)
      cases.push(
        ...casesFor({
          ...base,
          set: "B: decision-time consensus, 2025",
          seasons: [2025],
          market: mode === "report" ? snaps.at24 : snaps.at1,
          close: snaps.close,
        }),
      );
  }
  if ("points" in snaps) {
    const kick = new Map(data.ctx.games.map((g) => [g.gameId, g.kickoffMs]));
    const moves = new Map<string, MarketMove>();
    for (const [id, pts] of snaps.points) {
      const k = kick.get(id);
      const m = k === undefined ? null : marketMove(pts, k - 24 * H, k - H);
      if (m) moves.set(id, m);
    }
    cases.push(
      ...casesFor({
        ctx: data.ctx,
        rows: b.report.series.rows,
        terms: b.report.terms,
        fits: marketFits(b.report.series.rows, data.closing, TESTS, 2016),
        set: "C: kickoff − 24 h forecasts at kickoff − 1 h, 2025",
        decision: STALE,
        seasons: [2025],
        market: snaps.at1,
        moves,
        close: snaps.close,
        checkUnconfirmedAtMs: OFFSET_MS.report,
        asOfOffsetMs: H,
        modelOffsetMs: OFFSET_MS.report,
      }),
    );
  }
  return cases;
}
