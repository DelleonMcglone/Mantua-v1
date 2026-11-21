/**
 * Task 013 — what Polymarket's NFL rules text says, sentence by sentence,
 * in the form the spec needs. Reuses Task 012's exact sentence patterns
 * (`wording-clauses.ts`); a sentence that matches none is returned in
 * `unrecognized` and nothing is inferred from it. Pure.
 */

import { recognize, sentences, type Clause } from "../venue-data/wording-clauses.ts";

export interface RulesFacts {
  /** The sentence(s) defining what resolves to each outcome, verbatim. */
  definitions: string[];
  overtimeIncluded: boolean;
  tieHalf: boolean;
  /** "Tuesday, November 24, 2026, 11:59 PM ET", or null when absent. */
  noResultDeadline: string | null;
  noResultHalf: boolean;
  determinedStands: boolean;
  /** Spread: the team that must win by `minMargin`; the other side takes "Otherwise". */
  cover: { team: string; minMargin: number } | null;
  otherwiseTeam: string | null;
  totalThreshold: number | null;
  unrecognized: string[];
}

const DEADLINE =
  /does not start by ((?:Mon|Tues|Wednes|Thurs|Fri|Satur|Sun)day, [A-Z][a-z]+ \d{1,2}, \d{4}, \d{1,2}:\d{2} [AP]M ET)/;

/**
 * Read the rules text.
 * @param raw the description, verbatim
 * @param teams the two teams' venue aliases (home, away)
 */
export function readRules(raw: string, teams: readonly [string, string]): RulesFacts {
  const f: RulesFacts = {
    definitions: [],
    overtimeIncluded: false,
    tieHalf: false,
    noResultDeadline: null,
    noResultHalf: false,
    determinedStands: false,
    cover: null,
    otherwiseTeam: null,
    totalThreshold: null,
    unrecognized: [],
  };
  for (const s of sentences(raw)) {
    const c: Clause | null = recognize(s, teams);
    if (c === null) f.unrecognized.push(s);
    else if (
      c.type === "winner" ||
      c.type === "spread_cover" ||
      c.type === "total_over" ||
      c.type === "total_under"
    )
      f.definitions.push(s);
    if (c?.type === "spread_cover") f.cover = { team: c.team, minMargin: c.minMargin };
    if (c?.type === "otherwise") f.otherwiseTeam = c.team;
    if (c?.type === "total_over") f.totalThreshold = c.threshold;
    if (c?.type === "flag") {
      if (c.flag === "overtime_included") f.overtimeIncluded = true;
      if (c.flag === "tie_resolves_half") f.tieHalf = true;
      if (c.flag === "outcome_stands_if_determined") f.determinedStands = true;
      if (c.flag === "no_result_resolves_half") {
        f.noResultHalf = true;
        f.noResultDeadline = DEADLINE.exec(s)?.[1] ?? null;
      }
    }
  }
  return f;
}
