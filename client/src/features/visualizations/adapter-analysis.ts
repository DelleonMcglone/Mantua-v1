/**
 * Task 116 — `mantua_analyze_market` as visualizations: the matchup's
 * probability by source, the two teams' records side by side, and the
 * recorded sportsbook line.
 *
 * A probability row exists only for a source the result states: the
 * sportsbook line (a reference), Mantua's pool price (executable), and
 * Mantua's model only while the slot serves a model — when it serves the
 * market consensus there is no independent number to draw. Only a pregame
 * analysis is drawn: a live estimate is never set against a pregame line.
 */
import { bps, flip, iso, num, ok, rec, str } from "./guards.ts";
import { recordedLine } from "./adapter-line.ts";
import { recordComparison, teamLine } from "./team-metrics.ts";
import type { Adapter, ProbabilityRow, Visualization } from "./visualization-types.ts";

const STANDINGS = "official standings feed";

function probability(d: Record<string, unknown>, home: string, away: string): Visualization[] {
  const side = d["side"] === "away" ? "away" : "home";
  const toHome = (v: unknown): number | null => {
    const b = bps(v);
    return b === null ? null : side === "home" ? b : flip(b);
  };
  const rows: ProbabilityRow[] = [];
  const book = bps(rec(d["probabilities"])?.["marketHomeBps"]);
  if (book !== null) {
    rows.push({
      sourceKind: "sportsbook",
      label: "Sportsbook line, vig removed",
      homeBps: book,
      awayBps: flip(book),
      executable: false,
    });
  }
  const market = rec(d["market"]);
  const pool = toHome(market?.["impliedProbabilityBps"]);
  if (pool !== null) {
    // Only an open pool fills a trade (the brief's own rule); this adapter
    // already draws pregame analyses only.
    const open = market?.["state"] === "OPEN";
    rows.push({
      sourceKind: "mantua_market",
      label: open ? "Mantua market price" : "Mantua market price (pool not open)",
      homeBps: pool,
      awayBps: flip(pool),
      executable: open,
    });
  }
  const production = rec(d["production"]);
  const model = toHome(rec(d["analysis"])?.["probabilityBps"]);
  if (production?.["source"] === "model" && model !== null) {
    const name = str(production["model"]);
    rows.push({
      sourceKind: "mantua_model",
      label: name ? `Mantua model (${name})` : "Mantua model",
      homeBps: model,
      awayBps: flip(model),
      executable: false,
    });
  }
  if (rows.length === 0) return [];
  const id = str(rec(d["game"])?.["providerEventId"]) ?? `${away}@${home}`;
  return [
    {
      kind: "matchup_probability",
      id: `matchup_probability:${id}`,
      title: `${away} at ${home}: win probability`,
      home,
      away,
      rows,
      source: "Mantua analysis",
      asOf: iso(rec(d["snapshot"])?.["asOf"]),
      notes:
        production?.["source"] === "market consensus"
          ? [
              "Mantua is serving the market consensus for this game: there is no separate model number.",
            ]
          : [],
    },
  ];
}

/** `mantua_analyze_market` → probability, team comparison, recorded line. */
export const analysisAdapter: Adapter = (data) => {
  if (!ok(data)) return [];
  const team = str(data["team"]);
  const opponent = str(data["opponent"]);
  const brief = rec(data["brief"]);
  if (!team || !opponent || brief?.["status"] !== "pregame") return [];
  const [home, away] = data["side"] === "away" ? [opponent, team] : [team, opponent];
  const snapshot = rec(data["snapshot"]) ?? {};
  const id = str(rec(data["game"])?.["providerEventId"]) ?? `${away}@${home}`;
  const side = (key: "home" | "away") => {
    const t = rec(snapshot[key]);
    const record = rec(t?.["record"]);
    const season = num(record?.["season"]);
    const points = rec(t?.["differential"]);
    const pointsFrom = str(points?.["source"]);
    return teamLine(str(t?.["name"]), record, {
      season: season === null ? null : String(season),
      source:
        pointsFrom && pointsFrom !== STANDINGS
          ? `${STANDINGS}; points from ${pointsFrom}`
          : STANDINGS,
      points,
    });
  };
  const homeLine = side("home");
  const awayLine = side("away");
  const comparison = homeLine && awayLine ? recordComparison(awayLine, homeLine) : null;
  return [
    ...probability(data, home, away),
    ...(comparison ? [comparison] : []),
    ...recordedLine(snapshot, home, id),
  ];
};
