/**
 * NFL standings with the league's tie-breaking procedures: division ranks
 * and conference seeds 1–16 from a set of game results, real or
 * hypothetical.
 *
 * Follows the NFL's published procedures ("NFL Tie-Breaking Procedures"):
 * the division list for clubs of one division, the wild-card list for
 * clubs of one conference, each restarted from its first step whenever a
 * step removes a club. Checked against nflseedR and the official final
 * seeds for 2020–2025 (EXP-038, `nfl-tiebreak.test.ts`).
 *
 * Two steps need data this engine is not given: net touchdowns and the
 * coin toss. A tie that survives every earlier step is left in input order
 * and reported as `unresolved`, never decided silently.
 *
 * Pure. Nothing in production imports it yet.
 */

export interface TiebreakTeam {
  id: string;
  conference: string;
  division: string;
}

export interface TiebreakGame {
  home: string;
  away: string;
  homeScore: number;
  awayScore: number;
}

export type TiebreakStep =
  | "head_to_head"
  | "head_to_head_sweep"
  | "division_record"
  | "common_games"
  | "conference_record"
  | "strength_of_victory"
  | "strength_of_schedule"
  | "conference_points_rank"
  | "league_points_rank"
  | "net_points_common"
  | "net_points_conference"
  | "net_points_all"
  | "division_tiebreaker"
  | "unresolved";

export interface TiebreakNote {
  /** The step that settled this club's place among the clubs it was tied with. */
  step: TiebreakStep;
  /** How many clubs were still tied when that step was applied. */
  clubs: number;
}

export interface TeamStanding {
  id: string;
  conference: string;
  division: string;
  games: number;
  wins: number;
  losses: number;
  ties: number;
  winPct: number;
  divisionPct: number | null;
  conferencePct: number | null;
  strengthOfVictory: number | null;
  strengthOfSchedule: number | null;
  pointsFor: number;
  pointsAgainst: number;
  divisionRank: number;
  /** Conference rank 1–16; 1–4 are the division winners, 5–7 the wild cards. */
  conferenceRank: number;
  divisionTiebreak: TiebreakNote | null;
  conferenceTiebreak: TiebreakNote | null;
}

interface Played {
  opp: string;
  pf: number;
  pa: number;
  /** 1 win, 0.5 tie, 0 loss. */
  r: number;
}

interface Club extends TiebreakTeam {
  played: Played[];
  w: number;
  l: number;
  t: number;
  pf: number;
  pa: number;
}

const EPS = 1e-9;

const pct = (games: readonly Played[]): number | null =>
  games.length === 0 ? null : games.reduce((s, g) => s + g.r, 0) / games.length;

const net = (games: readonly Played[]): number => games.reduce((s, g) => s + g.pf - g.pa, 0);

class League {
  readonly clubs = new Map<string, Club>();

  constructor(teams: readonly TiebreakTeam[], games: readonly TiebreakGame[]) {
    for (const t of teams) {
      if (this.clubs.has(t.id)) throw new Error(`duplicate team ${t.id}`);
      this.clubs.set(t.id, { ...t, played: [], w: 0, l: 0, t: 0, pf: 0, pa: 0 });
    }
    for (const g of games) {
      const h = this.clubs.get(g.home);
      const a = this.clubs.get(g.away);
      if (!h || !a) throw new Error(`game between unknown teams ${g.home} and ${g.away}`);
      this.add(h, a.id, g.homeScore, g.awayScore);
      this.add(a, h.id, g.awayScore, g.homeScore);
    }
  }

  private add(c: Club, opp: string, pf: number, pa: number): void {
    const r = pf > pa ? 1 : pf < pa ? 0 : 0.5;
    c.played.push({ opp, pf, pa, r });
    c.pf += pf;
    c.pa += pa;
    if (r === 1) c.w += 1;
    else if (r === 0) c.l += 1;
    else c.t += 1;
  }

  club(id: string): Club {
    const c = this.clubs.get(id);
    if (!c) throw new Error(`unknown team ${id}`);
    return c;
  }

  winPct(c: Club): number {
    return pct(c.played) ?? 0;
  }

  vs(c: Club, opps: ReadonlySet<string>): Played[] {
    return c.played.filter((g) => opps.has(g.opp));
  }

  divisionGames(c: Club): Played[] {
    return c.played.filter((g) => this.club(g.opp).division === c.division);
  }

  conferenceGames(c: Club): Played[] {
    return c.played.filter((g) => this.club(g.opp).conference === c.conference);
  }

  /** Combined record of a set of opponents, one entry per game played against them. */
  private combined(games: readonly Played[]): number | null {
    let won = 0;
    let n = 0;
    for (const g of games) {
      const o = this.club(g.opp);
      won += o.w + 0.5 * o.t;
      n += o.played.length;
    }
    return n === 0 ? null : won / n;
  }

  strengthOfVictory(c: Club): number | null {
    return this.combined(c.played.filter((g) => g.r === 1));
  }

  strengthOfSchedule(c: Club): number | null {
    return this.combined(c.played);
  }

  /** Opponents every one of the clubs has played, the clubs themselves left out. */
  commonOpponents(tied: readonly Club[]): Set<string> {
    const ids = new Set(tied.map((c) => c.id));
    const perClub = tied.map((c) => new Set(c.played.map((g) => g.opp).filter((o) => !ids.has(o))));
    const [first, ...others] = perClub;
    return new Set([...first].filter((o) => others.every((opps) => opps.has(o))));
  }

  /** Sum of a club's rank in points scored and in points allowed within a pool (lower is better). */
  pointsRank(c: Club, pool: readonly Club[]): number {
    const scored = 1 + pool.filter((o) => o.pf > c.pf).length;
    const allowed = 1 + pool.filter((o) => o.pa < c.pa).length;
    return scored + allowed;
  }
}

/** A step gives each tied club a value (higher is better), or null when it does not apply. */
type StepFn = (tied: readonly Club[]) => (number | null)[] | null;

interface StepDef {
  step: TiebreakStep;
  value: StepFn;
}

function divisionSteps(lg: League): StepDef[] {
  const all = [...lg.clubs.values()];
  return [
    {
      step: "head_to_head",
      value: (tied) => {
        const ids = new Set(tied.map((c) => c.id));
        return tied.map((c) => pct(lg.vs(c, ids)));
      },
    },
    { step: "division_record", value: (tied) => tied.map((c) => pct(lg.divisionGames(c))) },
    {
      step: "common_games",
      value: (tied) => {
        const common = lg.commonOpponents(tied);
        return tied.map((c) => pct(lg.vs(c, common)));
      },
    },
    { step: "conference_record", value: (tied) => tied.map((c) => pct(lg.conferenceGames(c))) },
    { step: "strength_of_victory", value: (tied) => tied.map((c) => lg.strengthOfVictory(c)) },
    { step: "strength_of_schedule", value: (tied) => tied.map((c) => lg.strengthOfSchedule(c)) },
    {
      step: "conference_points_rank",
      value: (tied) => {
        const pool = all.filter((o) => o.conference === tied[0].conference);
        return tied.map((c) => -lg.pointsRank(c, pool));
      },
    },
    { step: "league_points_rank", value: (tied) => tied.map((c) => -lg.pointsRank(c, all)) },
    {
      step: "net_points_common",
      value: (tied) => {
        const common = lg.commonOpponents(tied);
        return tied.map((c) => net(lg.vs(c, common)));
      },
    },
    { step: "net_points_all", value: (tied) => tied.map((c) => net(c.played)) },
  ];
}

function conferenceSteps(lg: League, divisionRank: ReadonlyMap<string, number>): StepDef[] {
  const all = [...lg.clubs.values()];
  return [
    {
      // Clubs of one division are separated by that division's own ranking first.
      step: "division_tiebreaker",
      value: (tied) => {
        const best = new Map<string, number>();
        for (const c of tied) {
          const r = divisionRank.get(c.id) ?? 0;
          best.set(c.division, Math.min(best.get(c.division) ?? Infinity, r));
        }
        return tied.map((c) => (divisionRank.get(c.id) === best.get(c.division) ? 1 : 0));
      },
    },
    {
      step: "head_to_head",
      value: (tied) => {
        if (tied.length !== 2) return null;
        const [a, b] = tied;
        const games = lg.vs(a, new Set([b.id]));
        if (games.length === 0) return null;
        const p = pct(games) ?? 0.5;
        return [p, 1 - p];
      },
    },
    {
      // Three or more clubs: only a club that beat every other, or lost to every other.
      step: "head_to_head_sweep",
      value: (tied) => {
        if (tied.length < 3) return null;
        const record = tied.map((c) =>
          tied.filter((o) => o !== c).map((o) => lg.vs(c, new Set([o.id]))),
        );
        const swept = (i: number, r: number) =>
          record[i].every((games) => games.length > 0 && games.every((g) => g.r === r));
        const winner = tied.findIndex((_, i) => swept(i, 1));
        if (winner >= 0) return tied.map((_, i) => (i === winner ? 1 : 0));
        const loser = tied.findIndex((_, i) => swept(i, 0));
        if (loser >= 0) return tied.map((_, i) => (i === loser ? 0 : 1));
        return null;
      },
    },
    { step: "conference_record", value: (tied) => tied.map((c) => pct(lg.conferenceGames(c))) },
    {
      // Minimum of four common games for each club.
      step: "common_games",
      value: (tied) => {
        const common = lg.commonOpponents(tied);
        const games = tied.map((c) => lg.vs(c, common));
        if (games.some((g) => g.length < 4)) return null;
        return games.map((g) => pct(g));
      },
    },
    { step: "strength_of_victory", value: (tied) => tied.map((c) => lg.strengthOfVictory(c)) },
    { step: "strength_of_schedule", value: (tied) => tied.map((c) => lg.strengthOfSchedule(c)) },
    {
      step: "conference_points_rank",
      value: (tied) => {
        const pool = all.filter((o) => o.conference === tied[0].conference);
        return tied.map((c) => -lg.pointsRank(c, pool));
      },
    },
    { step: "league_points_rank", value: (tied) => tied.map((c) => -lg.pointsRank(c, all)) },
    { step: "net_points_conference", value: (tied) => tied.map((c) => net(lg.conferenceGames(c))) },
    { step: "net_points_all", value: (tied) => tied.map((c) => net(c.played)) },
  ];
}

/**
 * The best club of a tied set: run the steps in order; whenever a step
 * removes at least one club, start again from the first step with the
 * clubs that remain.
 */
function pickBest(
  tied: readonly Club[],
  steps: readonly StepDef[],
): { club: Club; note: TiebreakNote } {
  let cur = [...tied];
  let note: TiebreakNote = { step: "unresolved", clubs: cur.length };
  for (;;) {
    if (cur.length === 1) return { club: cur[0], note };
    let reduced = false;
    for (const s of steps) {
      const vals = s.value(cur);
      if (vals === null || vals.some((v) => v === null)) continue;
      const nums = vals as number[];
      const max = Math.max(...nums);
      const keep = cur.filter((_, i) => nums[i] >= max - EPS);
      if (keep.length < cur.length) {
        note = { step: s.step, clubs: cur.length };
        cur = keep;
        reduced = true;
        break;
      }
    }
    if (!reduced) return { club: cur[0], note: { step: "unresolved", clubs: cur.length } };
  }
}

/** Order clubs by winning percentage, breaking each tie with the given steps. */
function order(
  lg: League,
  clubs: readonly Club[],
  steps: readonly StepDef[],
): { club: Club; note: TiebreakNote | null }[] {
  const out: { club: Club; note: TiebreakNote | null }[] = [];
  const sorted = [...clubs].sort((a, b) => lg.winPct(b) - lg.winPct(a));
  for (let i = 0; i < sorted.length; ) {
    let j = i;
    while (j < sorted.length && Math.abs(lg.winPct(sorted[j]) - lg.winPct(sorted[i])) < EPS) j += 1;
    let tied = sorted.slice(i, j);
    let last: TiebreakNote | null = null;
    while (tied.length > 1) {
      const { club, note } = pickBest(tied, steps);
      out.push({ club, note });
      last = note;
      tied = tied.filter((c) => c !== club);
    }
    out.push({ club: tied[0], note: last });
    i = j;
  }
  return out;
}

/** Standings for every team, in conference then seed order. */
export function nflStandings(
  teams: readonly TiebreakTeam[],
  games: readonly TiebreakGame[],
): TeamStanding[] {
  const lg = new League(teams, games);
  const clubs = [...lg.clubs.values()];

  const divisionRank = new Map<string, number>();
  const divisionNote = new Map<string, TiebreakNote | null>();
  const dSteps = divisionSteps(lg);
  for (const division of new Set(clubs.map((c) => c.division))) {
    order(
      lg,
      clubs.filter((c) => c.division === division),
      dSteps,
    ).forEach(({ club, note }, i) => {
      divisionRank.set(club.id, i + 1);
      divisionNote.set(club.id, note);
    });
  }

  const cSteps = conferenceSteps(lg, divisionRank);
  const out: TeamStanding[] = [];
  for (const conference of [...new Set(clubs.map((c) => c.conference))].sort()) {
    const inConf = clubs.filter((c) => c.conference === conference);
    const winners = order(
      lg,
      inConf.filter((c) => divisionRank.get(c.id) === 1),
      cSteps,
    );
    const rest = order(
      lg,
      inConf.filter((c) => divisionRank.get(c.id) !== 1),
      cSteps,
    );
    [...winners, ...rest].forEach(({ club: c, note }, i) => {
      out.push({
        id: c.id,
        conference: c.conference,
        division: c.division,
        games: c.played.length,
        wins: c.w,
        losses: c.l,
        ties: c.t,
        winPct: lg.winPct(c),
        divisionPct: pct(lg.divisionGames(c)),
        conferencePct: pct(lg.conferenceGames(c)),
        strengthOfVictory: lg.strengthOfVictory(c),
        strengthOfSchedule: lg.strengthOfSchedule(c),
        pointsFor: c.pf,
        pointsAgainst: c.pa,
        divisionRank: divisionRank.get(c.id) ?? 0,
        conferenceRank: i + 1,
        divisionTiebreak: divisionNote.get(c.id) ?? null,
        conferenceTiebreak: note,
      });
    });
  }
  return out;
}
