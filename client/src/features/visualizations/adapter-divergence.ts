/**
 * Task 116 — the slate divergence chart: `mantua_probability_gaps` and
 * `mantua_slate_intelligence` as ranked gaps in percentage points.
 *
 * Like with like only: pregame rows, the same team on both sides. A row
 * whose Mantua number is the market consensus is not a model gap and is
 * left out, and so is a row that does not say what it is, so a
 * consensus-only slate draws no chart. A gap is a research priority, never
 * an edge. The chart id is built from the games, so a turn that reads the
 * same games with both tools shows them once.
 */
import { arr, num, ok, rec, str } from "./guards.ts";
import type { Adapter, Divergence, DivergenceRow } from "./visualization-types.ts";

/** Most rows one chart shows, largest gaps first. */
export const MAX_DIVERGENCE_ROWS = 8;

const REFERENCE: Partial<Record<string, string>> = {
  pool: "vs Mantua market",
  book: "vs sportsbook line",
};

function chart(rows: DivergenceRow[], asOf: string | null, source: string): Divergence[] {
  const ranked = [...rows]
    .sort((a, b) => Math.abs(b.gapPoints) - Math.abs(a.gapPoints))
    .slice(0, MAX_DIVERGENCE_ROWS);
  if (ranked.length === 0 || ranked.every((r) => r.gapPoints === 0)) return [];
  return [
    {
      kind: "divergence",
      // The same games read twice (the scan and the slate) are one chart;
      // a different set of games is another.
      id: `divergence:model:${ranked
        .map((r) => r.id)
        .sort()
        .join(",")}`,
      title: "Where Mantua's model and the reference differ",
      comparison: "Mantua's model − reference",
      rows: ranked,
      source,
      asOf,
      notes: [
        "Pregame games only. A gap is a difference between a model and a price: a reason to research, not an edge.",
        ...(rows.length > ranked.length
          ? [`The ${String(ranked.length)} largest of ${String(rows.length)} gaps.`]
          : []),
      ],
    },
  ];
}

/** `mantua_probability_gaps` → ranked model gaps. */
export const gapsAdapter: Adapter = (data) => {
  if (!ok(data)) return [];
  const rows = arr(data["gaps"]).flatMap((raw): DivergenceRow[] => {
    const g = rec(raw);
    const gap = num(g?.["gapPoints"]);
    const outcome = str(g?.["outcome"]);
    const id = str(g?.["providerEventId"]);
    const reference = REFERENCE[str(g?.["reference"]) ?? ""];
    if (!g || gap === null || !outcome || !id || !reference) return [];
    // A row must say it is pregame and a model's number to be ranked here.
    if (g["phase"] !== "pregame" || g["mantuaSource"] !== "model") return [];
    return [{ id, outcome, matchup: str(g["game"]) ?? outcome, gapPoints: gap, detail: reference }];
  });
  return chart(rows, null, "Mantua probability-gap scan");
};

/** `mantua_slate_intelligence` → ranked gaps for each game's favourite. */
export const slateAdapter: Adapter = (data) => {
  if (!ok(data)) return [];
  const header = rec(data["header"]);
  const rows = arr(data["overview"]).flatMap((raw): DivergenceRow[] => {
    const r = rec(raw);
    const gap = num(r?.["gapPoints"]);
    const outcome = str(r?.["favorite"]);
    const id = str(r?.["providerEventId"]);
    const reference = REFERENCE[str(r?.["referenceSource"]) ?? ""];
    if (!r || gap === null || !outcome || !id || !reference) return [];
    // As in the gap scan: a row must say it is pregame and a model's number.
    if (r["phase"] !== "pregame" || r["mantuaSource"] !== "model") return [];
    return [
      { id, outcome, matchup: str(r["matchup"]) ?? outcome, gapPoints: gap, detail: reference },
    ];
  });
  return chart(rows, str(header?.["dataCheckedAt"]), "Mantua slate intelligence");
};
