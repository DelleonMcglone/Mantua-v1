/**
 * Task 116 — `mantua_analyze_market` as visualizations: the matchup's
 * probability by source (adapter-probability.ts), the two teams' records
 * side by side, and the recorded sportsbook line (adapter-line.ts). Only a
 * pregame analysis is drawn: a live estimate is never set against a
 * pregame line.
 */
import { num, ok, rec, str } from "./guards.ts";
import { recordedLine } from "./adapter-line.ts";
import { matchupProbability } from "./adapter-probability.ts";
import { recordComparison, teamLine } from "./team-metrics.ts";
import type { Adapter } from "./visualization-types.ts";

const STANDINGS = "official standings feed";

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
    ...matchupProbability(data, home, away),
    ...(comparison ? [comparison] : []),
    ...recordedLine(snapshot, home, id),
  ];
};
