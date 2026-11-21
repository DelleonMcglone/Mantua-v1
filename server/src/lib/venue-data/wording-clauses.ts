/**
 * Task 012 (D-164) — the settlement-wording sentences Mantua recognizes,
 * one exact pattern each. A sentence that matches none is "unknown", and a
 * contract with an unknown sentence is never mapped automatically: it goes
 * to the review queue with its raw text. Patterns are written from the
 * venue's recorded wording (fixtures/polymarket), not from a guess.
 */

export type WordingFlag =
  | "overtime_included"
  | "overtime_unstated"
  | "tie_resolves_half"
  | "outcome_stands_if_determined"
  | "no_result_resolves_half"
  | "spread"
  | "total";

/** One recognized sentence. */
export type Clause =
  | { type: "preamble" }
  | { type: "winner"; team: string }
  | { type: "spread_cover"; team: string; minMargin: number }
  | { type: "otherwise"; team: string }
  | { type: "total_over"; threshold: number }
  | { type: "total_under"; threshold: number }
  | { type: "no_result_intro" }
  | { type: "flag"; flag: WordingFlag };

const esc = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const DAY = "(?:Mon|Tues|Wednes|Thurs|Fri|Satur|Sun)day";
const DATE = `${DAY}, [A-Z][a-z]+ \\d{1,2}, \\d{4}`;

const FLAG_SENTENCES: readonly [RegExp, WordingFlag][] = [
  [/^Overtime is included if played\.$/, "overtime_included"],
  [/^If the game ends in a tie, this market will resolve 50-50\.$/, "tie_resolves_half"],
  [
    /^If this market's outcome was definitively determined under its rules by the listed resolution sources before abandonment, that outcome will stand\.$/,
    "outcome_stands_if_determined",
  ],
  [
    new RegExp(
      `^If the game is canceled, does not start by ${DATE}, \\d{1,2}:\\d{2} [AP]M ET, or is abandoned with no official result by that time, this market will resolve 50-50\\.$`,
    ),
    "no_result_resolves_half",
  ],
];

/**
 * Recognize one sentence.
 * @param s a single sentence, trimmed
 * @param teams the two teams' venue aliases (home, away)
 * @returns the clause, or null when the sentence matches no known pattern
 */
export function recognize(s: string, teams: readonly [string, string]): Clause | null {
  const T = `(${teams.map(esc).join("|")})`;
  for (const [re, flag] of FLAG_SENTENCES) if (re.test(s)) return { type: "flag", flag };
  if (/^Otherwise, the following no-result provisions apply\.$/.test(s)) {
    return { type: "no_result_intro" };
  }
  const pre = new RegExp(
    `^In the upcoming NFL football game between ${T} and ${T}, originally scheduled for ${DATE} at \\d{1,2}:\\d{2} [AP]M ET \\(as of creation of the first market related to the event\\):$`,
  ).exec(s);
  if (pre && pre[1] !== pre[2]) return { type: "preamble" };
  const win = new RegExp(`^This market will resolve to "${T}" if ${T} win the game\\.$`).exec(s);
  if (win && win[1] === win[2]) return { type: "winner", team: win[1] };
  const cover = new RegExp(
    `^This market will resolve to "${T}" if the ${T} win the game by (\\d+) or more points\\.$`,
  ).exec(s);
  if (cover && cover[1] === cover[2]) {
    return { type: "spread_cover", team: cover[1], minMargin: Number(cover[3]) };
  }
  const other = new RegExp(`^Otherwise, this market will resolve to "${T}"\\.$`).exec(s);
  if (other) return { type: "otherwise", team: other[1] };
  const over = new RegExp(
    `^This market will resolve to "Over" if the ${T} and ${T} combine to score (\\d+) or more points in this game\\.$`,
  ).exec(s);
  if (over && over[1] !== over[2]) return { type: "total_over", threshold: Number(over[3]) };
  const under =
    /^If the combined total is less than (\d+), this market will resolve to "Under"\.$/.exec(s);
  if (under) return { type: "total_under", threshold: Number(under[1]) };
  return null;
}

/**
 * Split wording into sentences: by line, then at a full stop or colon
 * followed by a capital or a quote.
 * @param raw the venue's wording, verbatim
 * @returns trimmed, non-empty sentences in order
 */
export function sentences(raw: string): string[] {
  return raw
    .split(/\r?\n/)
    .flatMap((line) => line.split(/(?<=[.:])\s+(?=[A-Z"])/))
    .map((s) => s.trim())
    .filter((s) => s !== "");
}
