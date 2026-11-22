/**
 * Task 017 — how liquidity changes as kickoff approaches, and around news
 * and large trades. Observations are stored books with their time to
 * kickoff. Grouped by venue, game type and time bucket: the median spread
 * and the median ask depth within 2¢ of the mid.
 *
 *  - Time buckets: 3+ days, 1–3 days, 6–24 h, 1–6 h, final hour, in play.
 *  - Game type: prime time (kickoff 23:00–04:59 UTC, the US evening
 *    windows) or daytime; pick'em (consensus within 5 points of 50%) or
 *    favourite.
 *  - News: the hour before against the hour after each scheduled release
 *    (inactives at kickoff − 90 min; the final injury report, taken as the
 *    last Friday 21:00 UTC before kickoff) and each large trade.
 * Pure.
 */

export const TIME_BUCKETS = [
  "3+ days",
  "1–3 days",
  "6–24 h",
  "1–6 h",
  "final hour",
  "in play",
] as const;
export type TimeBucket = (typeof TIME_BUCKETS)[number];
const HOUR = 3_600_000;

export interface LiquidityObs {
  venue: string;
  contractId: string;
  t: number;
  kickoff: number;
  spread: number | null;
  depth2c: number;
  /** The consensus P(home) nearest the observation, or null. */
  consensus: number | null;
}

/** @param msToKickoff kickoff − observation time */
export function timeBucket(msToKickoff: number): TimeBucket {
  if (msToKickoff < 0) return "in play";
  if (msToKickoff <= HOUR) return "final hour";
  if (msToKickoff <= 6 * HOUR) return "1–6 h";
  if (msToKickoff <= 24 * HOUR) return "6–24 h";
  return msToKickoff <= 72 * HOUR ? "1–3 days" : "3+ days";
}

/** @param kickoff unix ms @param consensus P(home) or null */
export function gameType(kickoff: number, consensus: number | null): string {
  const h = new Date(kickoff).getUTCHours();
  const slot = h >= 23 || h < 5 ? "prime time" : "daytime";
  const odds =
    consensus === null
      ? "odds unknown"
      : Math.abs(consensus - 0.5) <= 0.05
        ? "pick'em"
        : "favourite";
  return `${slot}, ${odds}`;
}

const median = (xs: number[]): number | null => {
  if (xs.length === 0) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return Math.round((s.length % 2 ? (s[m] ?? 0) : ((s[m - 1] ?? 0) + (s[m] ?? 0)) / 2) * 1e4) / 1e4;
};
const stats = (xs: readonly LiquidityObs[]) => ({
  n: xs.length,
  medianSpread: median(xs.flatMap((o) => (o.spread === null ? [] : [o.spread]))),
  medianDepth2c: median(xs.map((o) => o.depth2c)),
});

/** @param obs observations @returns one row per venue, game type and time bucket that has data */
export function overTime(obs: readonly LiquidityObs[]) {
  const key = (o: LiquidityObs) => `${o.venue}|${gameType(o.kickoff, o.consensus)}`;
  return [...new Set(obs.map(key))].sort().flatMap((k) => {
    const [venue, type] = k.split("|");
    const mine = obs.filter((o) => key(o) === k);
    return TIME_BUCKETS.flatMap((bucket) => {
      const xs = mine.filter((o) => timeBucket(o.kickoff - o.t) === bucket);
      return xs.length ? [{ venue, gameType: type, bucket, ...stats(xs) }] : [];
    });
  });
}

/**
 * When liquidity is usually best before kickoff: the pre-game bucket with
 * the most depth near the mid (ties: the tighter spread).
 * @param rows `overTime` rows of one venue and game type
 */
export function bestWindow(
  rows: readonly ReturnType<typeof overTime>[number][],
): TimeBucket | null {
  const pre = rows.filter((r) => r.bucket !== "in play" && r.medianDepth2c !== null);
  return (
    [...pre]
      .sort(
        (a, b) =>
          (b.medianDepth2c ?? 0) - (a.medianDepth2c ?? 0) ||
          (a.medianSpread ?? 1) - (b.medianSpread ?? 1),
      )
      .at(0)?.bucket ?? null
  );
}

/** The scheduled news times of a game: inactives and the final injury report. */
export function newsTimes(kickoff: number): { kind: string; t: number }[] {
  const friday = new Date(kickoff);
  friday.setUTCHours(21, 0, 0, 0);
  while (friday.getUTCDay() !== 5 || friday.getTime() >= kickoff)
    friday.setUTCDate(friday.getUTCDate() - 1);
  return [
    { kind: "inactives (kickoff − 90 min)", t: kickoff - 90 * 60_000 },
    { kind: "final injury report (Friday 21:00 UTC)", t: friday.getTime() },
  ];
}

/**
 * @param obs one contract's observations
 * @param events the event times (news, large trades)
 * @param windowMs the span compared on each side
 * @returns per kind: the median spread and depth before and after
 */
export function aroundEvents(
  obs: readonly LiquidityObs[],
  events: readonly { kind: string; t: number }[],
  windowMs = HOUR,
) {
  return [...new Set(events.map((e) => e.kind))].map((kind) => {
    const ts = events.filter((e) => e.kind === kind).map((e) => e.t);
    const near = (from: number, to: number) =>
      obs.filter((o) => ts.some((t) => o.t - t >= from && o.t - t < to));
    return {
      kind,
      events: ts.length,
      before: stats(near(-windowMs, 0)),
      after: stats(near(0, windowMs)),
    };
  });
}
