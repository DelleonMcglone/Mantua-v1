/**
 * Task 015 — measured constants and documented choices.
 *
 * DRIFT_PER_SQRT_HOUR: the consensus moves in log-odds with a spread of
 * k·√hours. Measured on 2025 (training) pre-kickoff consensus snapshots:
 * all pairs within a game less than 72 hours apart, 1,635,507 pairs from
 * 285 games, k = √(Σ Δz² / Σ Δh) = 0.0184. The √h shape holds by gap
 * bucket (k 0.0215 under 1 h, 0.0227 at 1–3 h, 0.0204 at 3–8 h, 0.0181 at
 * 8–24 h, 0.0183 at 24–72 h).
 *
 * FILL_HORIZON_MS: the price horizon, from the decision to the fill.
 * MIN_PRICE_PAIRS: fewer measured price changes than this and the price
 * source is excluded, with a note saying so.
 *
 * TIES, REG_TIES / GAMES: regular-season ties and games tied after
 * regulation, 2017–2025 (nflverse; Task 013's rates).
 */

export const DRIFT_PER_SQRT_HOUR = 0.0184;
export const FILL_HORIZON_MS = 5 * 60_000;
export const MIN_PRICE_PAIRS = 30;
export const TIES = 8;
export const GAMES = 2383;
export const REG_TIES = 131;
/** The simulation's default draw count and seed. */
export const DEFAULT_DRAWS = 4000;
export const DEFAULT_SEED = 15015;
/** Labels read the 95% interval, as Task 008's evidence flag does. */
export const LABEL_LEVEL = "95";
