/**
 * Tasks 116 and 119 — a matchup's win probability by source, from a
 * pregame `mantua_analyze_market` result, with what each number is.
 *
 * A row exists only for a source the result states: the sportsbook line
 * (the consensus baseline, a reference), Mantua's pool price (executable
 * only while open and recent, pool.ts), the model served for the game with its
 * version (only while the slot serves a model: when it serves the market
 * consensus there is no independent number to draw), and the calibrated
 * blend when the server computes one (display only, never traded). The
 * status block says what is served, in the server's words; nothing here
 * is an ensemble, and evaluation-only results have no row.
 */
import { bps, flip, iso, rec, str } from "./guards.ts";
import { poolLabel, poolPrice } from "./pool.ts";
import type { MatchupProbability, ProbabilityRow } from "./probability-types.ts";

const points = (homeBps: number, lineBps: number | null): number | null =>
  lineBps === null ? null : Math.round((homeBps - lineBps) / 10) / 10;

/**
 * What is served, in the server's own words when it gave them: the client
 * does not know whether a served model is the production one or one still
 * under evaluation, so it never says "production" itself.
 */
function statusLines(
  production: Record<string, unknown> | null,
  served: boolean,
  name: string | null,
  version: string | null,
  confidence: string | null,
): string[] {
  const said = str(production?.["statement"]);
  const what = served
    ? `Served for this game: ${name ?? "Mantua's model"}${version ? `, version ${version}` : ""}.`
    : "No Mantua model is served for this game: the number is the market consensus, so there is no independent estimate.";
  return [
    said ? `${what} ${said}` : what,
    ...(confidence ? [`The model's own confidence in this estimate: ${confidence}.`] : []),
    "One number per source: no ensemble or average of several models is served.",
  ];
}

/**
 * @param d a successful, pregame analysis result
 * @param home the home team's name
 * @param away the away team's name
 */
export function matchupProbability(
  d: Record<string, unknown>,
  home: string,
  away: string,
): MatchupProbability[] {
  const side = d["side"] === "away" ? "away" : "home";
  const toHome = (v: unknown): number | null => {
    const b = bps(v);
    return b === null ? null : side === "home" ? b : flip(b);
  };
  const row = (r: Omit<ProbabilityRow, "awayBps" | "executable">): ProbabilityRow => ({
    ...r,
    awayBps: flip(r.homeBps),
    executable: r.role === "executable",
  });
  const rows: ProbabilityRow[] = [];
  const probabilities = rec(d["probabilities"]);
  const line = bps(probabilities?.["marketHomeBps"]);
  if (line !== null) {
    rows.push(
      row({
        sourceKind: "sportsbook",
        label: "Sportsbook line, vig removed",
        homeBps: line,
        role: "reference",
        version: null,
        vsLinePoints: null,
      }),
    );
  }
  const pool = poolPrice(d["market"]);
  if (pool !== null) {
    rows.push(
      row({
        sourceKind: "mantua_market",
        label: poolLabel(pool),
        homeBps: side === "home" ? pool.bps : flip(pool.bps),
        role: pool.executable ? "executable" : "not tradable",
        version: null,
        vsLinePoints: null,
      }),
    );
  }
  const production = rec(d["production"]);
  const served = production?.["source"] === "model";
  const analysis = rec(d["analysis"]);
  const model = toHome(analysis?.["probabilityBps"]);
  const name = str(production?.["model"]);
  const version = str(production?.["version"]);
  if (served && model !== null) {
    rows.push(
      row({
        sourceKind: "mantua_model",
        label: name ? `Mantua model (${name})` : "Mantua model",
        homeBps: model,
        role: "model",
        version,
        vsLinePoints: points(model, line),
      }),
    );
  }
  // The blend mixes the model with the line: without a served model it is not a second opinion.
  const blend = served ? bps(probabilities?.["calibratedHomeBps"]) : null;
  if (blend !== null) {
    rows.push(
      row({
        sourceKind: "mantua_blend",
        label: "Calibrated blend of the model and the line",
        homeBps: blend,
        role: "display only",
        version: str(probabilities?.["calibrationVersion"]),
        vsLinePoints: points(blend, line),
      }),
    );
  }
  if (rows.length === 0) return [];
  const confidence = str(analysis?.["confidence"]);
  const id = str(rec(d["game"])?.["providerEventId"]) ?? `${away}@${home}`;
  return [
    {
      kind: "matchup_probability",
      id: `matchup_probability:${id}`,
      title: `${away} at ${home}: win probability`,
      home,
      away,
      rows,
      status: statusLines(production, served, name, version, served ? confidence : null),
      source: "Mantua analysis",
      asOf: iso(rec(d["snapshot"])?.["asOf"]),
      notes: [],
    },
  ];
}
