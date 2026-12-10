/**
 * Task 116 — team reads as paired comparisons: `get_head_to_head`
 * (meetings won), `mantua_season_analysis` with an opponent (this season
 * against the market), and `get_team_stats`, which names one team, so the
 * registry pairs two of them (`teamStatsLine`).
 */
import { arr, count, iso, num, ok, rec, str } from "./guards.ts";
import { teamLine, type TeamLine } from "./team-metrics.ts";
import type { Adapter, ComparisonMetric, TeamComparison } from "./visualization-types.ts";

/**
 * @param data a `get_team_stats` result
 * @returns the team's record line, or null when the result carries none
 */
export function teamStatsLine(data: unknown): TeamLine | null {
  if (!ok(data)) return null;
  const name = str(rec(data["team"])?.["name"]);
  return (
    teamLine(name, data["record"], { source: "official standings feed" }) ??
    teamLine(name, data["derivedRecord"], { source: "finished regular-season games on file" })
  );
}

/** `get_head_to_head` → meetings won by each team. */
export const headToHeadAdapter: Adapter = (data) => {
  if (!ok(data)) return [];
  const [a, b] = arr(data["teams"]).map((t) => str(rec(t)?.["name"]));
  const summary = rec(data["summary"]);
  if (!a || !b || a === b || !summary) return [];
  const left = count(summary[a]);
  const right = count(summary[b]);
  const ties = count(summary["ties"]) ?? 0;
  if (left === null || right === null || left + right + ties === 0) return [];
  const total = left + right + ties;
  const note = `${String(total)} meeting${total === 1 ? "" : "s"} in this read${ties ? `, ${String(ties)} tied` : ""}`;
  const out: TeamComparison = {
    kind: "team_comparison",
    id: `team_comparison:h2h:${[a, b].sort().join("|")}`,
    title: `${a} and ${b}: recent meetings`,
    left: a,
    right: b,
    source: "Mantua's game results",
    asOf: null,
    notes: ["The most recent meetings this read returned. Preseason games are not counted."],
    metrics: [
      {
        key: "meetingsWon",
        label: "Meetings won",
        unit: "",
        decimals: 0,
        lowerIsBetter: false,
        left,
        right,
        leftNote: note,
        rightNote: note,
      },
    ],
  };
  return [out];
};

type Side = Record<string, unknown>;
const sample = (n: number | null, label: unknown): string | null =>
  n === null
    ? null
    : `${String(n)} game${n === 1 ? "" : "s"}${str(label) ? ` · ${str(label) ?? ""}` : ""}`;

function seasonMetrics(l: Side, r: Side): ComparisonMetric[] {
  const pick = (
    key: string,
    label: string,
    unit: string,
    decimals: number,
    of: (s: Side) => { value: number | null; note: string | null },
  ): ComparisonMetric => {
    const a = of(l);
    const b = of(r);
    return {
      key,
      label,
      unit,
      decimals,
      lowerIsBetter: false,
      left: a.value,
      right: b.value,
      leftNote: a.note,
      rightNote: b.note,
    };
  };
  const ml = (s: Side) => rec(rec(s["vsMarket"])?.["moneyline"]);
  const spread = (s: Side) => rec(rec(s["vsMarket"])?.["spread"]);
  const trend = (s: Side, k: string) => rec(rec(s["trends"])?.[k]);
  return [
    pick("winsAbove", "Wins above the closing prices", "wins", 1, (s) => ({
      value: num(rec(ml(s)?.["winsAbove"])?.["value"]),
      note: sample(count(ml(s)?.["games"]), ml(s)?.["label"]),
    })),
    pick("coverRate", "Covered the closing spread", "%", 0, (s) => {
      const rate = num(rec(spread(s)?.["coverRate"])?.["value"]);
      const decided = (count(spread(s)?.["covers"]) ?? 0) + (count(spread(s)?.["nonCovers"]) ?? 0);
      return {
        value: rate === null ? null : Math.round(rate * 100),
        note: sample(decided, spread(s)?.["label"]),
      };
    }),
    pick("turnoverMargin", "Turnover margin per game", "", 1, (s) => ({
      value: num(trend(s, "turnovers")?.["marginPerGame"]),
      note: sample(count(trend(s, "turnovers")?.["games"]), null),
    })),
    pick("recentMargin", "Average margin, last games", "pts", 1, (s) => ({
      value: num(trend(s, "recentForm")?.["avgMargin"]),
      note: sample(count(trend(s, "recentForm")?.["games"]), trend(s, "recentForm")?.["label"]),
    })),
  ].filter((m) => m.left !== null && m.right !== null);
}

/** `mantua_season_analysis` with an opponent → this season against the market. */
export const seasonAdapter: Adapter = (data) => {
  if (!ok(data)) return [];
  const l = rec(data["team"]);
  const r = rec(data["opponent"]);
  const left = str(l?.["name"]);
  const right = str(r?.["name"]);
  if (!l || !r || !left || !right || left === right) return [];
  const metrics = seasonMetrics(l, r);
  if (metrics.length === 0) return [];
  const season = num(data["season"]);
  return [
    {
      kind: "team_comparison",
      id: `team_comparison:season:${[left, right].sort().join("|")}`,
      title: `${left} and ${right}: ${season === null ? "this" : String(season)} season so far`,
      left,
      right,
      source: "Mantua season analysis",
      asOf: iso(data["asOf"]),
      notes: [
        "Past games, not a forecast. “Too few to judge” and “within the noise” mean the games cannot tell it apart from luck.",
      ],
      metrics,
    },
  ];
};
