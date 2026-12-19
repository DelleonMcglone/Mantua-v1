/**
 * NFL playoff simulation: the rest of the regular season drawn game by
 * game, each simulated season ranked with the tiebreak engine
 * (nfl-tiebreak.ts), then the playoff bracket played out.
 *
 * What is and is not simulated:
 *   - Each remaining game is one draw from a home-win probability the
 *     caller supplies. No ties are drawn, and team strength does not move
 *     inside a simulated season.
 *   - Simulated games get a nominal three-point score, so a tie that only
 *     the engine's points steps (or the coin toss) can settle depends on
 *     scores that were not really simulated. `scoreDependentSims` counts
 *     the seasons where that touched seeds 1–8.
 *   - A tie the engine cannot settle falls at random, as the NFL's final
 *     step (a coin toss) would.
 *   - Bracket: seven seeds a conference, the top seed idle in the first
 *     round, the lowest remaining seed visits the highest each round, the
 *     final on a neutral field.
 *
 * Research only: the probabilities are only as good as the model behind
 * `prob`, and no model signal is approved (D-163). Nothing in production
 * imports this, and nothing here is shown to users. Pure.
 */
import { seededRandom } from "../calibration/random.ts";
import {
  nflStandings,
  type TeamStanding,
  type TiebreakGame,
  type TiebreakStep,
  type TiebreakTeam,
} from "./nfl-tiebreak.ts";

export const PLAYOFF_SEEDS = 7;

export interface RemainingGame {
  home: string;
  away: string;
  neutral: boolean;
}

/** Probability the home side wins (the first side, on a neutral field). */
export type WinProbability = (home: string, away: string, neutral: boolean) => number;

export interface SimInput {
  teams: readonly TiebreakTeam[];
  /** Finished regular-season games. */
  played: readonly TiebreakGame[];
  /** Regular-season games still to play. */
  remaining: readonly RemainingGame[];
  prob: WinProbability;
  /**
   * Optional: a win probability made afresh for each simulated season,
   * called once per simulation in order (0, 1, 2, …), used for that
   * season's remaining games and its bracket in place of `prob`. Lets a
   * caller draw team strengths per season. Absent, nothing changes.
   */
  seasonProb?: (sim: number) => WinProbability;
  sims: number;
  seed: number;
}

export interface TeamOdds {
  id: string;
  conference: string;
  division: string;
  wins: number;
  losses: number;
  ties: number;
  /** Mean wins at the end of the regular season. */
  meanWins: number;
  playoffs: number;
  divisionTitle: number;
  /** The conference's first seed (the first-round bye). */
  topSeed: number;
  /** Share of simulations at each seed 1–7. */
  seeds: number[];
  conferenceTitle: number;
  championship: number;
}

export interface SimResult {
  sims: number;
  playedGames: number;
  remainingGames: number;
  /** Simulations where a points step or an unresolved tie decided a place among seeds 1–8. */
  scoreDependentSims: number;
  teams: TeamOdds[];
}

const SCORE_STEPS: ReadonlySet<TiebreakStep> = new Set<TiebreakStep>([
  "conference_points_rank",
  "league_points_rank",
  "net_points_common",
  "net_points_conference",
  "net_points_all",
  "unresolved",
]);

/** Nominal score of a simulated game: the winner by three. */
const WIN = 23;
const LOSS = 20;

function shuffled<T>(xs: readonly T[], rnd: () => number): T[] {
  const out = [...xs];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rnd() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** One conference's bracket; `seeds[0]` is the first seed. Returns the champion. */
function conferenceChampion(
  seeds: readonly string[],
  prob: WinProbability,
  rnd: () => number,
): string {
  // [seed number, team], kept in seed order
  let alive = seeds.map((id, i) => ({ seed: i + 1, id }));
  const play = (host: { seed: number; id: string }, guest: { seed: number; id: string }) =>
    rnd() < prob(host.id, guest.id, false) ? host : guest;
  // first round: the first seed is idle
  let round = alive.slice(1);
  let first = true;
  while (alive.length > 1) {
    const playing = first ? round : alive;
    const winners: typeof alive = first ? [alive[0]] : [];
    for (let i = 0; i < playing.length / 2; i += 1) {
      winners.push(play(playing[i], playing[playing.length - 1 - i]));
    }
    alive = winners.sort((a, b) => a.seed - b.seed);
    round = alive;
    first = false;
  }
  return alive[0].id;
}

export function simulatePlayoffs(input: SimInput): SimResult {
  const { teams, played, remaining, sims } = input;
  if (!Number.isInteger(sims) || sims < 1) throw new Error("sims must be a positive integer");
  const rnd = seededRandom(input.seed);
  const now = new Map(nflStandings(teams, played).map((s) => [s.id, s]));
  const tally = new Map(
    teams.map((t) => [
      t.id,
      {
        wins: 0,
        playoffs: 0,
        division: 0,
        top: 0,
        seeds: Array.from({ length: PLAYOFF_SEEDS }, () => 0),
        conference: 0,
        champion: 0,
      },
    ]),
  );
  const bump = (id: string) => {
    const t = tally.get(id);
    if (!t) throw new Error(`unknown team ${id}`);
    return t;
  };
  const conferences = [...new Set(teams.map((t) => t.conference))].sort();
  const gameProbs = (of: WinProbability) =>
    remaining.map((g) => {
      const p = of(g.home, g.away, g.neutral);
      if (!(p >= 0 && p <= 1))
        throw new Error(`probability for ${g.home} v ${g.away} is not in [0, 1]`);
      return p;
    });
  const fixedProbs = gameProbs(input.prob);
  let scoreDependent = 0;

  for (let s = 0; s < sims; s += 1) {
    const prob = input.seasonProb ? input.seasonProb(s) : input.prob;
    const probs = input.seasonProb ? gameProbs(prob) : fixedProbs;
    const drawn: TiebreakGame[] = remaining.map((g, i) => {
      const homeWins = rnd() < probs[i];
      return {
        home: g.home,
        away: g.away,
        homeScore: homeWins ? WIN : LOSS,
        awayScore: homeWins ? LOSS : WIN,
      };
    });
    // a random team order makes an unresolved tie fall at random (the coin toss)
    const standings: TeamStanding[] = nflStandings(shuffled(teams, rnd), [...played, ...drawn]);
    let dependent = false;
    const champions: string[] = [];
    for (const conference of conferences) {
      const conf = standings.filter((t) => t.conference === conference);
      for (const t of conf) {
        const a = bump(t.id);
        a.wins += t.wins;
        if (t.divisionRank === 1) a.division += 1;
        if (t.conferenceRank <= PLAYOFF_SEEDS) {
          a.playoffs += 1;
          a.seeds[t.conferenceRank - 1] += 1;
        }
        if (t.conferenceRank === 1) a.top += 1;
        if (
          t.conferenceRank <= PLAYOFF_SEEDS + 1 &&
          ((t.conferenceTiebreak && SCORE_STEPS.has(t.conferenceTiebreak.step)) ||
            (t.divisionTiebreak && SCORE_STEPS.has(t.divisionTiebreak.step)))
        ) {
          dependent = true;
        }
      }
      const champion = conferenceChampion(
        conf.slice(0, PLAYOFF_SEEDS).map((t) => t.id),
        prob,
        rnd,
      );
      bump(champion).conference += 1;
      champions.push(champion);
    }
    if (dependent) scoreDependent += 1;
    if (champions.length === 2) {
      const [a, b] = champions;
      bump(rnd() < prob(a, b, true) ? a : b).champion += 1;
    }
  }

  return {
    sims,
    playedGames: played.length,
    remainingGames: remaining.length,
    scoreDependentSims: scoreDependent,
    teams: teams
      .map((t): TeamOdds => {
        const a = bump(t.id);
        const cur = now.get(t.id);
        return {
          id: t.id,
          conference: t.conference,
          division: t.division,
          wins: cur?.wins ?? 0,
          losses: cur?.losses ?? 0,
          ties: cur?.ties ?? 0,
          meanWins: a.wins / sims,
          playoffs: a.playoffs / sims,
          divisionTitle: a.division / sims,
          topSeed: a.top / sims,
          seeds: a.seeds.map((n) => n / sims),
          conferenceTitle: a.conference / sims,
          championship: a.champion / sims,
        };
      })
      .sort(
        (x, y) =>
          x.conference.localeCompare(y.conference) ||
          y.playoffs - x.playoffs ||
          y.meanWins - x.meanWins,
      ),
  };
}
