/**
 * EXP-037 — Glicko-2 (Glickman, "Example of the Glicko-2 system", 2013),
 * as fixed in docs/experiments/exp-037-glicko-preregistration.md:
 *
 *  - scale μ = (r − 1500)/173.7178, φ = RD/173.7178 (173.7178 = 400/ln 10,
 *    so Elo's rating points mean the same here);
 *  - start r 1500, RD 350, σ 0.06; τ 0.5; Illinois iteration, ε 1e-6;
 *  - one UTC day is one rating period; an idle day adds σ² to φ²;
 *  - the league's Elo home advantage is added to the home side's μ;
 *  - the Elo model's off-season carry: after a gap of more than 60 days μ
 *    keeps `carry` of its distance from the mean;
 *  - no margin of victory (s = 1, ½, 0);
 *  - the forecast widens toward ½ with both sides' uncertainty:
 *    E = 1/(1 + exp(−g(√(φh² + φa²))·(μh + H − μa))).
 *
 * Research only: nothing in production imports this file. Pure.
 */

export const GLICKO_SCALE = 173.7178;
export const START_RATING = 1500;
export const START_RD = 350;
export const START_VOLATILITY = 0.06;
export const TAU = 0.5;
export const EPSILON = 1e-6;
export const DAY_SECONDS = 86_400;
export const OFFSEASON_GAP_SECONDS = 60 * DAY_SECONDS;

export interface GlickoParams {
  /** Home advantage, rating points (Elo's). */
  home: number;
  /** Share of the distance to the mean kept across an off-season. */
  carry: number;
  /** Finals a team needs on record before it gets a forecast. */
  minGames: number;
  /** Soccer: the draw share between equal sides. Absent: no draws. */
  drawRate?: number;
}

export interface GlickoTeam {
  mu: number;
  phi: number;
  sigma: number;
  games: number;
  /** Finals since the team's last off-season gap (its season so far). */
  seasonGames: number;
  /** UTC day index of its last rating period. */
  lastDay: number;
  /** Unix seconds of its last final. */
  lastAt: number;
}

export const g = (phi: number): number => 1 / Math.sqrt(1 + (3 * phi * phi) / (Math.PI * Math.PI));
const expected = (mu: number, muJ: number, phiJ: number): number =>
  1 / (1 + Math.exp(-g(phiJ) * (mu - muJ)));

export interface PeriodResult {
  /** Opponent's μ as this team faces it (home advantage folded in). */
  muJ: number;
  phiJ: number;
  /** 1 win, ½ draw, 0 loss. */
  s: number;
}

/** The new volatility (step 5 of the paper, Illinois method). */
export function newVolatility(
  phi: number,
  sigma: number,
  v: number,
  delta: number,
  tau = TAU,
): number {
  const a = Math.log(sigma * sigma);
  const f = (x: number) => {
    const ex = Math.exp(x);
    return (
      (ex * (delta * delta - phi * phi - v - ex)) / (2 * (phi * phi + v + ex) ** 2) -
      (x - a) / (tau * tau)
    );
  };
  let A = a;
  let B: number;
  if (delta * delta > phi * phi + v) B = Math.log(delta * delta - phi * phi - v);
  else {
    let k = 1;
    while (f(a - k * tau) < 0) k += 1;
    B = a - k * tau;
  }
  let fA = f(A);
  let fB = f(B);
  for (let i = 0; i < 200 && Math.abs(B - A) > EPSILON; i += 1) {
    const C = A + ((A - B) * fA) / (fB - fA);
    const fC = f(C);
    if (fC * fB <= 0) {
      A = B;
      fA = fB;
    } else fA /= 2;
    B = C;
    fB = fC;
  }
  return Math.exp(A / 2);
}

/**
 * One rating period for one player (steps 3–8 of the paper).
 * @param results each opponent's μ relative to this player (home advantage folded in)
 * @returns the new μ, φ and σ
 */
export function ratePeriod(
  mu: number,
  phi: number,
  sigma: number,
  results: readonly PeriodResult[],
  tau = TAU,
): { mu: number; phi: number; sigma: number } {
  if (results.length === 0) return { mu, phi: Math.sqrt(phi * phi + sigma * sigma), sigma };
  let vInv = 0;
  let sum = 0;
  for (const r of results) {
    const gj = g(r.phiJ);
    const e = expected(mu, r.muJ, r.phiJ);
    vInv += gj * gj * e * (1 - e);
    sum += gj * (r.s - e);
  }
  const v = 1 / vInv;
  const delta = v * sum;
  const sigmaNew = newVolatility(phi, sigma, v, delta, tau);
  const phiStar = Math.sqrt(phi * phi + sigmaNew * sigmaNew);
  const phiNew = 1 / Math.sqrt(1 / (phiStar * phiStar) + 1 / v);
  return { mu: mu + phiNew * phiNew * sum, phi: phiNew, sigma: sigmaNew };
}

export const dayOf = (unixSeconds: number): number => Math.floor(unixSeconds / DAY_SECONDS);

/**
 * A team as it stands at the start of `day`, before that day's period:
 * idle days since its last period add σ² each, and a gap of more than 60
 * days applies the off-season carry. A team never seen starts fresh.
 */
export function teamAt(
  t: GlickoTeam | undefined,
  day: number,
  at: number,
  p: GlickoParams,
): GlickoTeam {
  if (!t) {
    return {
      mu: 0,
      phi: START_RD / GLICKO_SCALE,
      sigma: START_VOLATILITY,
      games: 0,
      seasonGames: 0,
      lastDay: day,
      lastAt: at,
    };
  }
  const idle = Math.max(0, day - t.lastDay - 1);
  const phi = Math.sqrt(t.phi * t.phi + idle * t.sigma * t.sigma);
  const gap = at - t.lastAt > OFFSEASON_GAP_SECONDS;
  return {
    ...t,
    phi,
    mu: gap ? t.mu * p.carry : t.mu,
    seasonGames: gap ? 0 : t.seasonGames,
  };
}

export interface GlickoGame {
  home: string;
  away: string;
  homeScore: number;
  awayScore: number;
  /** Unix seconds. */
  startsAt: number;
  neutral: boolean;
}

export interface GlickoForecast {
  homeBps: number;
  awayBps: number;
  drawBps?: number;
  /** Both sides' RD at forecast time, rating points. */
  homeRd: number;
  awayRd: number;
}

/** P(home) on the expected-score scale, with both sides' uncertainty. */
export function expectedHome(h: GlickoTeam, a: GlickoTeam, homeMu: number): number {
  const phi = Math.sqrt(h.phi * h.phi + a.phi * a.phi);
  return 1 / (1 + Math.exp(-g(phi) * (h.mu + homeMu - a.mu)));
}

/** Three-way split as the Elo model: P(draw) = D·4E(1−E), P(home) = E − ½P(draw). */
export function splitProbabilities(
  e: number,
  drawRate: number | undefined,
): {
  home: number;
  away: number;
  draw?: number;
} {
  if (drawRate === undefined) return { home: e, away: 1 - e };
  const draw = drawRate * 4 * e * (1 - e);
  return { home: e - draw / 2, away: 1 - e - draw / 2, draw };
}

/**
 * The forecast for a game on `day` from teams as they stood before it, or
 * null when either side has fewer than `minGames` finals.
 */
export function forecastGlicko(
  teams: ReadonlyMap<string, GlickoTeam>,
  game: GlickoGame,
  p: GlickoParams,
): GlickoForecast | null {
  const day = dayOf(game.startsAt);
  const hT = teams.get(game.home);
  const aT = teams.get(game.away);
  if (!hT || !aT || hT.games < p.minGames || aT.games < p.minGames) return null;
  const h = teamAt(hT, day, game.startsAt, p);
  const a = teamAt(aT, day, game.startsAt, p);
  const homeMu = game.neutral ? 0 : p.home / GLICKO_SCALE;
  const probs = splitProbabilities(expectedHome(h, a, homeMu), p.drawRate);
  const toBps = (x: number) => Math.round(x * 10_000);
  return {
    homeBps: toBps(probs.home),
    awayBps: toBps(probs.away),
    ...(probs.draw !== undefined ? { drawBps: toBps(probs.draw) } : {}),
    homeRd: h.phi * GLICKO_SCALE,
    awayRd: a.phi * GLICKO_SCALE,
  };
}

/**
 * Apply one UTC day's finals as one rating period, in place. Every team
 * that played is updated from its pre-day state against its opponents'
 * pre-day states; the home advantage applies to the home side's μ.
 */
export function applyDay(
  teams: Map<string, GlickoTeam>,
  finals: readonly GlickoGame[],
  p: GlickoParams,
): void {
  if (finals.length === 0) return;
  const day = dayOf(finals[0].startsAt);
  const before = new Map<string, GlickoTeam>();
  const firstAt = new Map<string, number>();
  for (const f of finals) {
    for (const k of [f.home, f.away]) {
      if (!firstAt.has(k)) firstAt.set(k, f.startsAt);
    }
  }
  for (const [k, at] of firstAt) before.set(k, teamAt(teams.get(k), day, at, p));
  const results = new Map<string, { list: PeriodResult[]; lastAt: number }>();
  const push = (k: string, r: PeriodResult, at: number) => {
    const e = results.get(k) ?? { list: [], lastAt: at };
    e.list.push(r);
    e.lastAt = Math.max(e.lastAt, at);
    results.set(k, e);
  };
  for (const f of finals) {
    if (f.home === f.away) continue;
    const h = before.get(f.home);
    const a = before.get(f.away);
    if (!h || !a) continue;
    const homeMu = f.neutral ? 0 : p.home / GLICKO_SCALE;
    const s = f.homeScore > f.awayScore ? 1 : f.homeScore < f.awayScore ? 0 : 0.5;
    // E(μ + H, μj) = E(μ, μj − H): the home advantage is folded into the
    // opponent's μ, so a team home in one game and away in another on the
    // same day (doubleheaders) needs no special case.
    push(f.home, { muJ: a.mu - homeMu, phiJ: a.phi, s }, f.startsAt);
    push(f.away, { muJ: h.mu + homeMu, phiJ: h.phi, s: 1 - s }, f.startsAt);
  }
  for (const [k, r] of results) {
    const b = before.get(k);
    if (!b) continue;
    const next = ratePeriod(b.mu, b.phi, b.sigma, r.list);
    teams.set(k, {
      mu: next.mu,
      phi: next.phi,
      sigma: next.sigma,
      games: b.games + r.list.length,
      seasonGames: b.seasonGames + r.list.length,
      lastDay: day,
      lastAt: r.lastAt,
    });
  }
}
