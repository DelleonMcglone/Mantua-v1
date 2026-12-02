/**
 * Task 015 — the five uncertainty sources as Mantua measures them.
 *  - estimation: the consensus — a seeded bootstrap over the contributing
 *    books' no-vig probabilities (median per resample); a synthesis — the
 *    Task 008 weight bootstrap samples (`empiricalSource`).
 *  - model: disagreement among approved signals, drawn by weight; one
 *    signal is not a source, and the note says so.
 *  - input: players' probabilities of playing (each drawn independently);
 *    staleness of the probability (drift ∝ √hours, measured); a missing
 *    input counts as `MISSING_INPUT_HOURS` of staleness. Never narrows.
 *  - price: the executable price's movement over the fill horizon,
 *    included only with enough measured history.
 *  - contract: the tie and regulation-tie rates, Jeffreys Betas on their
 *    counts; a void on a tie follows the drawn tie rate.
 */

import { seededRandom } from "../calibration/random.ts";
import { DRIFT_PER_SQRT_HOUR, GAMES, MIN_PRICE_PAIRS, REG_TIES, TIES } from "./constants.ts";
import { beta, normal } from "./rng.ts";
import { empiricalSource, excluded, scenarioSource } from "./sources.ts";
import type { Rand, Source } from "./types.ts";
import { quantile } from "./summarize.ts";

/** A missing input widens the interval as much as this many hours of staleness. */
export const MISSING_INPUT_HOURS = 24;
const BOOK_RESAMPLES = 1000;

/** @param books the books' no-vig P(home) @param central the consensus @param seed the seed */
export function consensusEstimation(
  books: readonly number[],
  central: number,
  seed: number,
): Source {
  if (books.length === 0) return excluded("estimation", "no per-book probabilities at as_of");
  if (books.length === 1)
    return excluded(
      "estimation",
      "one sportsbook behind the consensus: its disagreement cannot be measured",
    );
  const r = seededRandom(seed);
  const med = (xs: readonly number[]) =>
    quantile(
      [...xs].sort((a, b) => a - b),
      0.5,
    );
  const full = med(books);
  // shifts are taken from the books' own median, so the resamples are centred on the consensus
  const meds = Array.from({ length: BOOK_RESAMPLES }, () =>
    med(books.map(() => books[Math.floor(r() * books.length)] ?? full)),
  ).map((m) => {
    const lg = (p: number) => Math.log(p / (1 - p));
    return 1 / (1 + Math.exp(-(lg(central) + lg(m) - lg(full))));
  });
  return empiricalSource(
    "estimation",
    meds,
    central,
    `disagreement among the ${String(books.length)} sportsbooks behind the consensus`,
  );
}

/** @param models the approved signals' P(home) and Task 008 weights @param central the combined P(home) */
export function modelSource(
  models: readonly { p: number; weight: number }[],
  central: number,
): Source {
  if (models.length < 2)
    return excluded(
      "model",
      "one approved signal: no model disagreement; estimation covers the weight fit",
    );
  const total = models.reduce((a, m) => a + m.weight, 0);
  const lg = (p: number) => Math.log(p / (1 - p));
  return scenarioSource(
    "model",
    models.map((m) => ({ weight: m.weight / total, shift: lg(m.p) - lg(central) })),
    `disagreement among ${String(models.length)} approved signals`,
  );
}

/** @param players each player's probability of playing and the log-odds shift if out */
export function playerSource(
  players: readonly { name: string; pPlays: number; shiftIfOut: number }[],
): Source {
  const open = players.filter((p) => p.pPlays < 1);
  if (open.length === 0) return excluded("input", "no player status uncertain at as_of");
  return {
    name: "input",
    included: true,
    note: `${open.map((p) => p.name).join(" and ")} status uncertain`,
    logit: (_i, r) => open.reduce((a, p) => a + (r() < p.pPlays ? 0 : p.shiftIfOut), 0),
  };
}

/** @param hours how stale the probability is */
export function stalenessSource(hours: number): Source {
  const sd = DRIFT_PER_SQRT_HOUR * Math.sqrt(Math.max(hours, 0));
  if (sd === 0) return excluded("input", "the probability is current");
  return {
    name: "input",
    included: true,
    note: `a probability ${hours.toFixed(1)} hours old (measured drift)`,
    logit: (_i, r) => sd * normal(r),
  };
}

/** @param what the missing input */
export const missingInputSource = (what: string): Source => ({
  ...stalenessSource(MISSING_INPUT_HOURS),
  note: `a missing ${what} (counted as ${String(MISSING_INPUT_HOURS)} hours of drift)`,
});

/** @param sd the price's measured spread over the horizon @param pairs how many observations measured it @param note context */
export function priceSource(sd: number, pairs: number, note: string): Source {
  if (pairs < MIN_PRICE_PAIRS)
    return excluded(
      "price",
      `not measured: ${String(pairs)} price observations, fewer than ${String(MIN_PRICE_PAIRS)}`,
    );
  return { name: "price", included: sd > 0, note, price: (_i, r) => sd * normal(r) };
}

/**
 * The contract source: the tie rate's sampling uncertainty, and the
 * regulation-tie rate's when the contract excludes overtime, each a
 * Jeffreys Beta on its counts. A contract that voids on a tie has its void
 * probability follow the drawn tie rate. Playoff games cannot tie.
 * @param c the season type and the contract's tie and overtime rules
 */
export function contractSource(c: {
  seasonType: "REG" | "POST";
  overtimeExcluded: boolean;
  voidsOnTie: boolean;
}): Source {
  if (c.seasonType === "POST" && !c.overtimeExcluded)
    return excluded("contract", "playoff games cannot tie: no tie-rate uncertainty");
  const parts = [
    ...(c.seasonType === "REG"
      ? [`the tie rate (${String(TIES)} ties in ${String(GAMES)} games)`]
      : []),
    ...(c.overtimeExcluded
      ? [`the regulation-tie rate (${String(REG_TIES)} in ${String(GAMES)})`]
      : []),
    ...(c.voidsOnTie ? ["the void probability (a tie voids)"] : []),
  ];
  return {
    name: "contract",
    included: true,
    note: parts.join("; "),
    ...(c.seasonType === "REG"
      ? { tie: (_i: number, r: Rand) => beta(TIES + 0.5, GAMES - TIES + 0.5, r) }
      : {}),
    ...(c.overtimeExcluded
      ? { regTie: (_i: number, r: Rand) => beta(REG_TIES + 0.5, GAMES - REG_TIES + 0.5, r) }
      : {}),
  };
}

/**
 * The consensus's input source: player status is priced by the consensus
 * itself, so only staleness widens it.
 * @param hours how old the consensus is at as_of
 */
export function consensusInput(hours: number): Source {
  const s = stalenessSource(hours);
  return s.included
    ? { ...s, note: `${s.note}; player status is priced by the consensus itself` }
    : excluded(
        "input",
        "the consensus is current at as_of; player status is priced by the consensus itself",
      );
}
