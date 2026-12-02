/**
 * Task 100 (D-139, D-140) — matching a Mantua game to its Polymarket
 * market. Pure: slug building, team-code aliasing and outcome matching.
 *
 * Polymarket's Gamma event slug for an NFL game is
 * `nfl-{away}-{home}-{YYYY-MM-DD}` with lower-case team codes and the
 * **UTC** date of kickoff, e.g. `nfl-lac-kc-2026-10-18`. Not the league's
 * US-Eastern schedule date: the Thursday 2026-11-05 20:15 ET game is
 * `nfl-jax-bal-2026-11-06` on the venue, and the Monday 2026-11-02 ET
 * game is `nfl-chi-sea-2026-11-03` (read from the documented endpoint on
 * 2026-11-07, after the first live checkpoint matched nothing — the
 * readiness assessment §6.1). Day games fall on the same date either way;
 * every 7 pm ET or later kickoff differs. Mantua's canonical abbreviations are the
 * licensed provider's (team-alias.ts: WAS / JAC / LA), so the three
 * spellings that differ are mapped here. A slug that does not exist on
 * the venue is reported by the recorder, never guessed around.
 */

import type { ProviderTeam } from "../sports/provider.ts";
import { canonicalAbbreviation } from "../sports/team-alias.ts";

/** The Terms of Use effective date the D-139 reading was made under. A new
 *  date on polymarket.com/tos means the reading is repeated (condition 5)
 *  and this constant moves with it. */
export const POLYMARKET_TERMS_EFFECTIVE_DATE = "2026-08-11";

/** Canonical abbreviation → Polymarket slug code where lower-casing is not enough. */
const SLUG_CODE_OVERRIDES: Readonly<Record<string, string>> = {
  JAC: "jax",
  LA: "lar",
  WAS: "was",
};

/** The venue dates its slugs by the UTC day of kickoff. */
const UTC_DATE = new Intl.DateTimeFormat("en-CA", {
  timeZone: "UTC",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/** Polymarket's lower-case team code for a canonical key or abbreviation. */
export function polymarketTeamCode(keyOrAbbreviation: string): string {
  const canonical = canonicalAbbreviation("nfl", keyOrAbbreviation.replace(/^nfl:/, ""));
  return SLUG_CODE_OVERRIDES[canonical] ?? canonical.toLowerCase();
}

/** `nfl-{away}-{home}-{YYYY-MM-DD}`, the date being the UTC day of kickoff. */
export function polymarketEventSlug(e: {
  startsAt: number;
  home: ProviderTeam;
  away: ProviderTeam;
}): string {
  const date = UTC_DATE.format(new Date(e.startsAt * 1000));
  return `nfl-${polymarketTeamCode(e.away.key)}-${polymarketTeamCode(e.home.key)}-${date}`;
}

const norm = (s: string): string => s.trim().toLowerCase();

/** Does a venue outcome label name this team (full name, nickname or code)? */
function namesTeam(outcome: string, team: ProviderTeam): boolean {
  const o = norm(outcome);
  const full = norm(team.name);
  const nickname = full.split(/\s+/).pop() ?? full;
  return o === full || o === norm(team.abbreviation) || o.includes(nickname);
}

/**
 * The index of the home team's outcome in a two-way market, or null when
 * the market is not two-way or either side is missing or doubled.
 */
export function homeOutcomeIndex(
  outcomes: readonly string[],
  home: ProviderTeam,
  away: ProviderTeam,
): number | null {
  if (outcomes.length !== 2) return null;
  const homeHits = outcomes.map((o) => namesTeam(o, home));
  const awayHits = outcomes.map((o) => namesTeam(o, away));
  const h = homeHits.indexOf(true);
  const a = awayHits.indexOf(true);
  if (h === -1 || a === -1 || h === a) return null;
  if (homeHits.filter(Boolean).length !== 1 || awayHits.filter(Boolean).length !== 1) return null;
  return h;
}

export interface VenueMarketCandidate {
  conditionId: string;
  outcomes: readonly string[];
  /** Polymarket's own label when present: `moneyline`, `spreads`, `totals`. */
  sportsMarketType?: string | undefined;
}

/**
 * The game-winner market among an event's markets: the one the venue labels
 * `moneyline`, or failing a label the single two-way market naming both
 * teams. Ambiguity (two unlabeled candidates) is a null, not a guess.
 */
export function selectMoneylineMarket<M extends VenueMarketCandidate>(
  markets: readonly M[],
  home: ProviderTeam,
  away: ProviderTeam,
): M | null {
  const labeled = markets.filter((m) => m.sportsMarketType?.toLowerCase() === "moneyline");
  if (labeled.length === 1) return labeled[0] ?? null;
  const twoWay = markets.filter(
    (m) => m.sportsMarketType === undefined && homeOutcomeIndex(m.outcomes, home, away) !== null,
  );
  return twoWay.length === 1 ? (twoWay[0] ?? null) : null;
}
