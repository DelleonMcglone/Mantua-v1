/**
 * Market aggregator (beta iteration 1, 2026-12) — one search, every place
 * to trade it. A tester who trades NFL on Kalshi asked for a single search
 * that shows the same market on each platform with its price and fees, side
 * by side, plus price history to backtest on.
 *
 * The game is found on Mantua's schedule (`search.ts`); Polymarket and
 * Kalshi are read with the existing free readers and matched to that game
 * by the existing team-and-kickoff matcher (`prediction-markets.ts`);
 * Mantua's own market comes from the canonical tables and the pool's own
 * quote. Fees come from the stored schedules (`venue-fees.ts`), each with
 * its own review status: a schedule not read first-hand says so. Every
 * platform gets a row: a market, "no market found", or "unavailable" with
 * the reason. Read-only: nothing here can place an order.
 */
import type { EventRow, SportsToolsDb } from "../sports/agent-sports-tools.ts";
import { easternKickoffLabel, phaseOf } from "../sports/kickoff-context.ts";
import { poolLiquidityUsdc } from "../sports/market-discover.ts";
import {
  matchVenues,
  venueIsLive,
  VENUE_LABEL,
  type GamePhaseLike,
  type Venue,
  type VenueGame,
  type VenueSet,
} from "../sports/prediction-markets.ts";
import { defaultSide, searchEvents } from "./search.ts";
import { scheduleAggregate, scheduleHistory, type ScheduleAggregatorDeps } from "./schedule.ts";
import {
  normaliseKalshiCandles,
  normaliseMantuaPrices,
  normalisePolymarketHistory,
} from "./series.ts";
import {
  AGGREGATOR_NOTES,
  PLATFORM_LABEL,
  type AggregateResult,
  type GameComparison,
  type HistoryResult,
  type PlatformMarket,
  type PlatformSeries,
  type Side,
  type SideReason,
  type StakeCost,
} from "./types.ts";
import {
  MANTUA_FEE_SUMMARY,
  mantuaStakeCost,
  orderBookStakeCost,
  venueFeeRule,
  type MantuaQuote,
} from "./venue-fees.ts";

export type AggregatorDb = Pick<
  SportsToolsDb,
  | "listLeagues"
  | "listEventsForLeague"
  | "getEventByProviderEventId"
  | "listMarketsForEvent"
  | "listMarketPrices"
  | "listMarketFillsSince"
>;

export interface AggregatorDeps {
  dbx: AggregatorDb;
  /** Polymarket and Kalshi listings; a failed venue is null with a note. */
  readVenues: (league: string) => Promise<VenueSet>;
  /** Mantua's pool quote for buying the side with the stake; throws when it cannot quote. */
  mantuaQuote: (a: {
    providerEventId: string;
    outcomeIndex: 0 | 1 | 2;
    amountRaw: bigint;
  }) => Promise<MantuaQuote>;
  /** Raw history bodies; each throws on failure. */
  polymarketHistory: (slug: string, side: Side) => Promise<unknown>;
  kalshiCandles: (eventTicker: string, teamAbbr: string, nowMs: number) => Promise<unknown>;
  /** Where Mantua's own market opens, for links outside the app. */
  appUrl: string;
  /**
   * A read cache for values that are plain JSON. Production passes the
   * shared cache; tests leave it out and every read is computed.
   */
  memo?: <T>(key: string, ttlMs: number, compute: () => Promise<T>) => Promise<T>;
  /** D-183 — every other league's games and venues (schedule.ts); absent
   *  where only the NFL is compared. */
  schedule?: ScheduleAggregatorDeps;
}

/** The only league both outside readers cover today. */
/** D-183 — the NFL and every schedule league with venue series (VENUE_SOURCES). */
export const AGGREGATOR_LEAGUES = [
  "nfl",
  "nba",
  "wnba",
  "mlb",
  "nhl",
  "ncaaf",
  "ncaam",
  "ncaaw",
  "mls",
  "epl",
  "laliga",
  "bundesliga",
  "seriea",
  "ligue1",
  "ligamx",
  "ucl",
  "uel",
] as const;
export const DEFAULT_STAKE_USD = 100;
export const MIN_STAKE_USD = 1;
export const MAX_STAKE_USD = 10_000;
const EVENT_READ_LIMIT = 500;
const MANTUA_HISTORY_LIMIT = 500;

export function clampStake(v: unknown): number {
  const n = typeof v === "number" ? v : typeof v === "string" ? Number(v) : NaN;
  if (!Number.isFinite(n)) return DEFAULT_STAKE_USD;
  return Math.min(MAX_STAKE_USD, Math.max(MIN_STAKE_USD, Math.round(n)));
}

export const outcomeIndexOf = (side: Side): 0 | 1 | 2 =>
  side === "home" ? 0 : side === "away" ? 1 : 2;
export const teamOf = (e: Pick<EventRow, "homeTeam" | "awayTeam">, side: Side): string =>
  side === "home" ? e.homeTeam : side === "away" ? e.awayTeam : "Draw";

export function historyPath(providerEventId: string, side: Side, league?: string): string {
  return `/api/markets/aggregate/history?providerEventId=${encodeURIComponent(providerEventId)}&side=${side}${
    league && league !== "nfl" ? `&league=${encodeURIComponent(league)}` : ""
  }`;
}

// ── the outside platforms ───────────────────────────────────────────────────

/**
 * A venue game's bid and ask for one side. `own` says whether the venue
 * quoted that side itself: Kalshi lists a market per team, so both sides
 * are their own book; Polymarket quotes one book (on the away outcome), so
 * its other side is that book turned around (1 − price). A reader that
 * gives no away book gets the home book turned around.
 */
export function sideBook(
  g: VenueGame,
  side: Side,
): { bidBps: number | null; askBps: number | null; own: boolean } {
  const quoted = g.bookSide ?? "home";
  // A Draw is always its own market, on both venues.
  if (side === "draw") {
    return { bidBps: g.drawBidBps ?? null, askBps: g.drawAskBps ?? null, own: true };
  }
  if (side === "home") {
    return { bidBps: g.homeBidBps, askBps: g.homeAskBps, own: quoted !== "away" };
  }
  if (g.awayBidBps !== undefined || g.awayAskBps !== undefined) {
    return {
      bidBps: g.awayBidBps ?? null,
      askBps: g.awayAskBps ?? null,
      own: quoted !== "home",
    };
  }
  return {
    bidBps: g.homeAskBps === null ? null : 10_000 - g.homeAskBps,
    askBps: g.homeBidBps === null ? null : 10_000 - g.homeBidBps,
    own: false,
  };
}

/** What a row's stake cost is worked from; the stake itself is applied later. */
export type StakePricing =
  | { kind: "order_book"; venue: Venue; priceBps: number; priceBasis: "ask" | "quoted price" }
  | { kind: "pool"; providerEventId: string; outcomeIndex: 0 | 1 | 2 }
  | { kind: "fixed"; cost: StakeCost };

const UNPRICED: StakeCost = { available: false, reason: "not priced for a stake yet" };

/** An order-book venue's cost for a stake, from the fee schedule in force. Pure. */
export function venueStakeCost(
  p: Extract<StakePricing, { kind: "order_book" }>,
  stakeUsd: number,
  asOfMs: number,
): StakeCost {
  const rule = venueFeeRule(p.venue, asOfMs);
  if (!rule.available) {
    return { available: false, reason: `no fee schedule to work the cost with (${rule.reason})` };
  }
  return orderBookStakeCost({
    venue: p.venue,
    stakeUsd,
    priceBps: p.priceBps,
    priceBasis: p.priceBasis,
    params: rule.params,
  });
}

export interface VenueRowContext {
  /** The game's phase on Mantua's schedule. */
  phase: GamePhaseLike;
  /** When the venues were read, unix ms; null when the reader did not say. */
  readAtMs: number | null;
  /** The other team's name, for the note on a turned-around book. */
  opponent: string;
  /** D-183 — the league's name for the Kalshi listing note; the NFL when absent. */
  leagueName?: string;
}

/**
 * One outside platform's row for the game and side, and what its stake
 * cost is worked from. Pure; the row's `cost` is filled in per stake.
 */
export function venueRow(
  venue: Venue,
  game: VenueGame | null,
  readNote: string | undefined,
  listed: boolean,
  side: Side,
  nowMs: number,
  ctx: VenueRowContext,
): { market: PlatformMarket; pricing: StakePricing | null } {
  const label = VENUE_LABEL[venue];
  if (!listed) {
    return {
      market: {
        platform: venue,
        label,
        status: "unavailable",
        note: `${label} could not be read just now${readNote ? ` (${readNote})` : ""}. Its price is unavailable, not estimated.`,
      },
      pricing: null,
    };
  }
  const sidePrice =
    game === null
      ? null
      : side === "home"
        ? game.homeBps
        : side === "away"
          ? game.awayBps
          : (game.drawBps ?? null);
  if (!game || sidePrice === null) {
    return {
      market: {
        platform: venue,
        label,
        status: "no_market",
        note: `No market found on ${label} for this ${side === "draw" ? "game's Draw" : "game"}.`,
      },
      pricing: null,
    };
  }
  const priceBps = sidePrice;
  const book = sideBook(game, side);
  const { bidBps, askBps } = book;
  const rule = venueFeeRule(venue, nowMs);
  const live = venueIsLive(game, ctx.phase);
  const notes: string[] = [];
  if (venue === "kalshi") {
    notes.push(
      side === "draw"
        ? 'Kalshi lists the Draw as its own market ("Tie"): the price, bid, ask and cost in this row are all from that market.'
        : "Kalshi lists a separate market for each team: the price, bid, ask and cost in this row are all from this team's own market.",
    );
  } else if (side === "draw") {
    notes.push(`${label} lists the Draw as its own yes/no market; this row is its Yes side.`);
  } else if (!book.own && (bidBps !== null || askBps !== null)) {
    notes.push(
      `${label} quotes one book for this game, on ${ctx.opponent}: this team's bid and ask are that book turned around (1 − price).`,
    );
  }
  if (live) {
    notes.push(
      game.live
        ? `${label} marks this game as in play.`
        : `${label} publishes no in-play flag; the game is in play on Mantua's schedule, so this is an in-play price.`,
    );
  }
  if (!game.acceptingOrders) notes.push(`${label} is not accepting orders on this market.`);
  if (venue === "kalshi") {
    notes.push("Kalshi publishes volume in contracts and no dollar liquidity figure.");
    notes.push(
      `The Kalshi link opens its list of ${ctx.leagueName ?? "NFL"} games, not this game: look for ${game.awayLabel} at ${game.homeLabel} there.`,
    );
  }
  const pricing: StakePricing = {
    kind: "order_book",
    venue,
    priceBps: askBps ?? priceBps,
    priceBasis: askBps !== null ? "ask" : "quoted price",
  };
  return {
    market: {
      platform: venue,
      label,
      status: "ok",
      marketTitle: game.title,
      marketId: game.id,
      url: game.url,
      urlKind: venue === "kalshi" ? "listing" : "market",
      priceBps,
      priceBasis:
        venue === "polymarket"
          ? "Polymarket's quoted price (book mid)"
          : side === "draw"
            ? "mid of the Draw market's yes bid and ask on Kalshi, or its last trade when the book is wide"
            : "mid of this team's own yes bid and ask on Kalshi, or its last trade when the book is wide",
      bidBps,
      askBps,
      spreadBps: bidBps !== null && askBps !== null ? Math.abs(askBps - bidBps) : null,
      liquidityUsd: game.liquidityUsd,
      volume:
        game.volumeUsd === null
          ? null
          : {
              value: game.volumeUsd,
              unit: venue === "kalshi" ? "contracts" : "usd",
              window: "all time",
            },
      // When the price was read here. Not the venue's own "updated" stamp:
      // Kalshi's is when the market's record last changed, which can be
      // days before a live price.
      priceAsOf: ctx.readAtMs === null ? null : new Date(ctx.readAtMs).toISOString(),
      priceAsOfBasis: "read",
      live,
      fee: rule.available
        ? rule.summary
        : {
            rule: `Fee unavailable: ${rule.reason}.`,
            sources: [],
            scheduleVersion: null,
            ratesConfirmed: false,
            rateSource: null,
            caveat: null,
          },
      cost: UNPRICED,
      notes,
    },
    pricing,
  };
}

// ── Mantua ──────────────────────────────────────────────────────────────────

const QUOTE_TIMEOUT_MS = 8_000;
/** Past this, a stored pool price is labelled with its age beside a live quote. */
export const MANTUA_PRICE_FRESH_MS = 30 * 60_000;

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error("timed out"));
    }, ms);
    p.then(
      (v) => {
        clearTimeout(timer);
        resolve(v);
      },
      (err: unknown) => {
        clearTimeout(timer);
        reject(err instanceof Error ? err : new Error(String(err)));
      },
    );
  });
}

function ageWords(ms: number): string {
  const min = Math.round(ms / 60_000);
  if (min < 60) return `${String(min)} min`;
  const h = Math.round(min / 60);
  return h < 48 ? `${String(h)} h` : `${String(Math.round(h / 24))} d`;
}

/**
 * Mantua's own market for the game and side, from the canonical tables.
 * `rows` is the schedule row and any twin of it: the market is read from
 * the first row that has one.
 */
export async function mantuaRow(
  deps: Pick<AggregatorDeps, "dbx" | "appUrl">,
  rows: readonly EventRow[],
  league: string,
  side: Side,
  now: Date,
): Promise<{ market: PlatformMarket; pricing: StakePricing | null }> {
  const label = PLATFORM_LABEL.mantua;
  const outcomeIndex = outcomeIndexOf(side);
  let event: EventRow | undefined;
  let market: Awaited<ReturnType<AggregatorDb["listMarketsForEvent"]>>[number] | undefined;
  for (const row of rows) {
    market = (await deps.dbx.listMarketsForEvent(row.id)).find(
      (m) => m.marketType === "moneyline" && m.outcomeIndex === outcomeIndex,
    );
    if (market) {
      event = row;
      break;
    }
  }
  if (!market || !event) {
    return {
      market: {
        platform: "mantua",
        label,
        status: "no_market",
        note: "No market found on Mantua for this game yet.",
      },
      pricing: null,
    };
  }
  const since = new Date(now.getTime() - 24 * 3_600_000);
  const [captures, fills] = await Promise.all([
    deps.dbx.listMarketPrices(market.marketId, 25),
    deps.dbx.listMarketFillsSince(market.marketId, since),
  ]);
  const latest = captures.at(0);
  const p = latest ? Number(latest.impliedProbability) : NaN;
  const priceBps = Number.isFinite(p) ? Math.round(Math.min(1, Math.max(0, p)) * 10_000) : null;
  const withDepth = captures.find((c) => c.liquidityRaw !== null);
  const liquidity =
    market.poolId === null || !withDepth || priceBps === null
      ? null
      : poolLiquidityUsdc(withDepth.liquidityRaw, priceBps);
  let volume = 0;
  for (const f of fills) volume += Number(f.usdcRaw) / 1e6;

  const capturedAt = latest ? new Date(latest.capturedAt) : null;
  const ageMs = capturedAt ? now.getTime() - capturedAt.getTime() : null;
  const stale = priceBps !== null && ageMs !== null && ageMs > MANTUA_PRICE_FRESH_MS;
  const notes: string[] = ["Mantua trades against a pool, so there is no bid and ask to quote."];
  if (stale && market.poolId !== null) {
    notes.push(
      `The price is the pool's last stored capture, ${ageWords(ageMs)} old; the cost is a live quote from the pool, so the two can disagree.`,
    );
  }
  const base = deps.appUrl.replace(/\/+$/, "");
  return {
    market: {
      platform: "mantua",
      label,
      status: "ok",
      marketTitle:
        side === "draw"
          ? `Draw, ${event.homeTeam} v ${event.awayTeam}`
          : `${teamOf(event, side)} to win`,
      marketId: market.marketId,
      url: `${base}/?open=market&league=${encodeURIComponent(league)}&event=${encodeURIComponent(event.providerEventId)}&side=${String(outcomeIndex)}${
        // A schedule league opens on the day the game is played.
        league === "nfl" ? "" : `&starts=${String(Math.floor(event.startsAt.getTime() / 1000))}`
      }`,
      urlKind: "market",
      priceBps,
      priceBasis:
        priceBps === null
          ? "no pool price captured yet"
          : stale
            ? `Mantua's pool price at its last capture, ${ageWords(ageMs)} ago; it may have moved since`
            : "Mantua's pool price at the last capture",
      bidBps: null,
      askBps: null,
      spreadBps: null,
      liquidityUsd: liquidity !== null && liquidity > 0 ? Math.round(liquidity * 100) / 100 : null,
      volume: { value: Math.round(volume * 100) / 100, unit: "usd", window: "24h" },
      priceAsOf: capturedAt ? capturedAt.toISOString() : null,
      priceAsOfBasis: "capture",
      live: event.status === "in_progress",
      fee: MANTUA_FEE_SUMMARY,
      cost: UNPRICED,
      notes,
    },
    pricing:
      market.poolId === null
        ? {
            kind: "fixed",
            cost: { available: false, reason: "Mantua's pool for this market is not open yet" },
          }
        : { kind: "pool", providerEventId: event.providerEventId, outcomeIndex },
  };
}

/** Mantua's cost for the stake: the pool's own quote, or why there is none. */
async function poolStakeCost(
  deps: Pick<AggregatorDeps, "mantuaQuote">,
  p: Extract<StakePricing, { kind: "pool" }>,
  stakeUsd: number,
): Promise<StakeCost> {
  try {
    const quote = await withTimeout(
      deps.mantuaQuote({
        providerEventId: p.providerEventId,
        outcomeIndex: p.outcomeIndex,
        amountRaw: BigInt(stakeUsd) * 1_000_000n,
      }),
      QUOTE_TIMEOUT_MS,
    );
    return mantuaStakeCost(stakeUsd, quote);
  } catch (err) {
    const name = err instanceof Error ? err.name : "";
    return {
      available: false,
      reason:
        name === "MarketClosedError"
          ? "this market is closed to trading on Mantua"
          : "Mantua's pool could not quote this stake just now",
    };
  }
}

// ── the search ──────────────────────────────────────────────────────────────

/**
 * One game and side with every platform's row, before a stake is applied.
 * Plain JSON, so it can sit in the shared cache: it depends on the game and
 * the side only, never on the search text or the stake.
 */
export interface ComparisonBase {
  comparison: GameComparison;
  /** One entry per platform row, in the same order; null for a row with no market. */
  pricing: (StakePricing | null)[];
  /** When this was read, ISO. */
  readAt: string;
}

const BASE_TTL_MS = 30_000;
const EVENTS_TTL_MS = 30_000;
const LEAGUES_TTL_MS = 5 * 60_000;
const QUOTE_TTL_MS = 15_000;

export const memoOf =
  (deps: Pick<AggregatorDeps, "memo">): NonNullable<AggregatorDeps["memo"]> =>
  (key, ttlMs, compute) =>
    deps.memo ? deps.memo(key, ttlMs, compute) : compute();

/** What a comparison needs to know about the venue read, whatever the league. */
export interface VenueReadInfo {
  listed: Record<Venue, boolean>;
  notes: Partial<Record<Venue, string>>;
  readAtMs: number | null;
}

export const venueReadInfo = (v: VenueSet): VenueReadInfo => ({
  listed: { polymarket: v.polymarket !== null, kalshi: v.kalshi !== null },
  notes: v.notes,
  readAtMs: v.readAtMs ?? null,
});

/** D-183 — how a game off the NFL is shown: home first for soccer, its
 *  league named on the Kalshi note, and the searches to its other sides. */
export interface ComparisonExtras {
  league: string;
  leagueName: string;
  threeWay: boolean;
}

export async function comparisonBase(
  deps: AggregatorDeps,
  event: EventRow,
  twins: readonly EventRow[],
  league: string,
  side: Side,
  venues: VenueReadInfo,
  matched: Record<Venue, VenueGame | null>,
  now: Date,
  extras?: ComparisonExtras,
): Promise<ComparisonBase> {
  const hours = (event.startsAt.getTime() - now.getTime()) / 3_600_000;
  const phase = phaseOf(event.status, hours);
  // The Draw's "opponent" is the home team: the search that flips to it.
  const opponent = teamOf(event, side === "home" ? "away" : "home");
  const mantua = await mantuaRow(deps, [event, ...twins], league, side, now).catch(
    (): { market: PlatformMarket; pricing: null } => ({
      market: {
        platform: "mantua",
        label: PLATFORM_LABEL.mantua,
        status: "unavailable",
        note: "Mantua's market could not be read just now. Its price is unavailable, not estimated.",
      },
      pricing: null,
    }),
  );
  const outside = (["polymarket", "kalshi"] as const).map((v) =>
    venueRow(v, matched[v], venues.notes[v], venues.listed[v], side, now.getTime(), {
      phase,
      readAtMs: venues.readAtMs,
      opponent,
      ...(extras ? { leagueName: extras.leagueName } : {}),
    }),
  );
  const rows = [mantua, ...outside];
  return {
    comparison: {
      providerEventId: event.providerEventId,
      matchup: extras?.threeWay
        ? `${event.homeTeam} v ${event.awayTeam}`
        : `${event.awayTeam} @ ${event.homeTeam}`,
      kickoffUtc: event.startsAt.toISOString(),
      kickoffEastern: easternKickoffLabel(event.startsAt),
      phase,
      team: teamOf(event, side),
      opponent,
      side,
      // Set per request: the same game and side can be reached by a search
      // or by an explicit choice.
      sideReason: "named in the search",
      platforms: rows.map((r) => r.market),
      historyPath: historyPath(event.providerEventId, side, extras?.league),
      ...(extras
        ? {
            league: extras.league,
            startsAtSec: Math.floor(event.startsAt.getTime() / 1000),
            ...(extras.threeWay && side !== "draw"
              ? { drawQuery: `${event.homeTeam} ${event.awayTeam} draw` }
              : {}),
            ...(side === "draw" ? { teamQuery: `${event.homeTeam} ${event.awayTeam}` } : {}),
          }
        : {}),
    },
    pricing: rows.map((r) => r.pricing),
    readAt: now.toISOString(),
  };
}

/** Apply a stake to a game's rows. The only chain read is Mantua's quote. */
export async function priceComparison(
  deps: AggregatorDeps,
  base: ComparisonBase,
  sideReason: SideReason,
  stakeUsd: number,
): Promise<GameComparison> {
  const memo = memoOf(deps);
  const asOfMs = Date.parse(base.readAt);
  const platforms = await Promise.all(
    base.comparison.platforms.map(async (m, i): Promise<PlatformMarket> => {
      const p = base.pricing[i] ?? null;
      if (m.status !== "ok" || p === null) return m;
      const cost =
        p.kind === "order_book"
          ? venueStakeCost(p, stakeUsd, asOfMs)
          : p.kind === "fixed"
            ? p.cost
            : await memo(
                `aggregate:quote:${p.providerEventId}:${String(p.outcomeIndex)}:${String(stakeUsd)}`,
                QUOTE_TTL_MS,
                () => poolStakeCost(deps, p, stakeUsd),
              );
      return { ...m, cost };
    }),
  );
  return { ...base.comparison, sideReason, platforms };
}

export interface AggregateInput {
  query: string;
  league?: string;
  stakeUsd?: number;
  /** Override the side the search implies. */
  side?: Side;
}

/**
 * One search → the same team's market on Mantua, Polymarket and Kalshi.
 *
 * What is cached (when `deps.memo` is given) is keyed on things a caller
 * cannot multiply: the league's schedule, a game and side, and a game, side
 * and whole-dollar stake for Mantua's quote. The search text and the stake
 * are applied outside the cached parts, so a new spelling or a new stake
 * repeats no database read.
 */
export async function aggregateMarkets(
  deps: AggregatorDeps,
  input: AggregateInput,
  now: Date = new Date(),
): Promise<AggregateResult> {
  // D-183 — another league is compared from its own games; with no league
  // named, a search the NFL does not match is tried on every other league.
  if (input.league !== undefined && input.league !== "nfl" && deps.schedule) {
    return scheduleAggregate(deps, input, input.league, now);
  }
  const nfl = await aggregateNfl(deps, input, now);
  if (nfl.status === "ok" || input.league !== undefined || !deps.schedule) return nfl;
  const other = await scheduleAggregate(deps, input, undefined, now);
  return other.status === "ok"
    ? other
    : {
        ...nfl,
        note: "No upcoming or live game in any league matches that search. Try a team name (Bears, Arsenal), a matchup (Bears Jaguars) or two abbreviations (CHI JAX).",
      };
}

async function aggregateNfl(
  deps: AggregatorDeps,
  input: AggregateInput,
  now: Date,
): Promise<AggregateResult> {
  const memo = memoOf(deps);
  const slug = input.league ?? "nfl";
  const query = input.query.trim();
  const league = (AGGREGATOR_LEAGUES as readonly string[]).includes(slug)
    ? (await memo("aggregate:leagues", LEAGUES_TTL_MS, () => deps.dbx.listLeagues())).find(
        (l) => l.slug === slug,
      )
    : undefined;
  if (!league) {
    return {
      status: "no_match",
      query,
      league: slug,
      note: "The comparison covers NFL games today; other leagues are not read from Polymarket or Kalshi yet.",
    };
  }
  const stakeUsd = clampStake(input.stakeUsd);
  const events = (
    await memo(`aggregate:events:${league.id}`, EVENTS_TTL_MS, () =>
      deps.dbx.listEventsForLeague(league.id, EVENT_READ_LIMIT),
    )
  ).map(
    // A value from the shared cache has been through JSON: dates are text.
    (e): EventRow => ({ ...e, startsAt: new Date(e.startsAt) }),
  );
  const hits = searchEvents(events, query, now.getTime(), input.side);
  if (hits.length === 0) {
    return {
      status: "no_match",
      query,
      league: slug,
      note: "No upcoming or live NFL game matches that search. Try a team name (Bears), a matchup (Bears Jaguars) or two abbreviations (CHI JAX).",
    };
  }
  let venueRead: Promise<VenueSet> | null = null;
  const venues = (): Promise<VenueSet> => (venueRead ??= deps.readVenues(slug));
  const bases = await Promise.all(
    hits.map((h) =>
      memo(`aggregate:row:${slug}:${h.event.providerEventId}:${h.side}`, BASE_TTL_MS, async () => {
        const set = await venues();
        return comparisonBase(
          deps,
          h.event,
          h.twins,
          slug,
          h.side,
          venueReadInfo(set),
          matchVenues(h.event, set),
          now,
        );
      }),
    ),
  );
  const results = await Promise.all(
    bases.map((b, i) =>
      priceComparison(deps, b, hits[i]?.sideReason ?? "named in the search", stakeUsd),
    ),
  );
  return {
    status: "ok",
    query,
    league: slug,
    stakeUsd,
    // The oldest read among the rows shown: a cached row is not re-dated.
    checkedAt: bases.map((b) => b.readAt).sort()[0] ?? now.toISOString(),
    results,
    notes: [...AGGREGATOR_NOTES],
  };
}

// ── history ─────────────────────────────────────────────────────────────────

const failed = (platform: PlatformSeries["platform"], what: string): PlatformSeries => ({
  platform,
  label: PLATFORM_LABEL[platform],
  status: "unavailable",
  note: `${PLATFORM_LABEL[platform]} ${what}. Its history is unavailable, not estimated.`,
});

const empty = (platform: PlatformSeries["platform"]): PlatformSeries => ({
  platform,
  label: PLATFORM_LABEL[platform],
  status: "unavailable",
  note: `${PLATFORM_LABEL[platform]} returned no price points for this market yet.`,
});

const none = (platform: PlatformSeries["platform"]): PlatformSeries => ({
  platform,
  label: PLATFORM_LABEL[platform],
  status: "no_market",
  note: `No market found on ${PLATFORM_LABEL[platform]} for this game.`,
});

export async function mantuaSeries(
  dbx: AggregatorDb,
  event: EventRow,
  side: Side,
): Promise<PlatformSeries> {
  const market = (await dbx.listMarketsForEvent(event.id)).find(
    (m) => m.marketType === "moneyline" && m.outcomeIndex === outcomeIndexOf(side),
  );
  if (!market) return none("mantua");
  const points = normaliseMantuaPrices(
    await dbx.listMarketPrices(market.marketId, MANTUA_HISTORY_LIMIT),
  );
  if (points.length === 0) return empty("mantua");
  return {
    platform: "mantua",
    label: PLATFORM_LABEL.mantua,
    status: "ok",
    basis: "pool price at each stored capture (trades and periodic snapshots)",
    source: "Mantua's recorded market prices",
    points,
  };
}

export async function venueSeries(
  deps: AggregatorDeps,
  venue: Venue,
  game: VenueGame | null,
  listed: boolean,
  side: Side,
  nowMs: number,
): Promise<PlatformSeries> {
  if (!listed) return failed(venue, "could not be read just now");
  if (!game || (side === "draw" && game.drawBps === undefined)) return none(venue);
  try {
    // D-183 — off the NFL each side names its own token or market.
    const key = game.sideKeys?.[side] ?? null;
    if (game.sideKeys && (key === null || !deps.schedule))
      return failed(venue, "gave no history key for this side");
    const points =
      game.sideKeys && key !== null && deps.schedule
        ? venue === "polymarket"
          ? normalisePolymarketHistory(await deps.schedule.polymarketTokenHistory(key))
          : normaliseKalshiCandles(await deps.schedule.kalshiMarketCandles(key, nowMs))
        : venue === "polymarket"
          ? normalisePolymarketHistory(await deps.polymarketHistory(game.id, side))
          : normaliseKalshiCandles(
              await deps.kalshiCandles(
                game.id,
                side === "home" ? game.homeLabel : game.awayLabel,
                nowMs,
              ),
            );
    if (points.length === 0) return empty(venue);
    return {
      platform: venue,
      label: VENUE_LABEL[venue],
      status: "ok",
      basis:
        venue === "polymarket"
          ? "Polymarket's hourly price of this team's outcome"
          : "last trade in each hour, or the book mid in an hour with no trade",
      source:
        venue === "polymarket"
          ? "Polymarket public price history"
          : "Kalshi public candlesticks (last 30 days)",
      points,
    };
  } catch {
    return failed(venue, "did not return its price history");
  }
}

/** The price history of one game's side on every platform, in one shape. */
export async function aggregateHistory(
  deps: AggregatorDeps,
  input: { providerEventId: string; side?: Side; league?: string },
  now: Date = new Date(),
): Promise<HistoryResult> {
  if (input.league !== undefined && input.league !== "nfl" && deps.schedule) {
    return scheduleHistory(deps, { ...input, league: input.league }, now);
  }
  const event = await deps.dbx.getEventByProviderEventId(input.providerEventId);
  if (!event) return { status: "not_found", note: "No game with this id on Mantua's schedule." };
  const side = input.side ?? defaultSide(event).side;
  const venues = await deps.readVenues("nfl");
  const matched = matchVenues(event, venues);
  const series = await Promise.all([
    mantuaSeries(deps.dbx, event, side).catch(() => failed("mantua", "could not be read just now")),
    venueSeries(
      deps,
      "polymarket",
      matched.polymarket,
      venues.polymarket !== null,
      side,
      now.getTime(),
    ),
    venueSeries(deps, "kalshi", matched.kalshi, venues.kalshi !== null, side, now.getTime()),
  ]);
  return {
    status: "ok",
    providerEventId: event.providerEventId,
    matchup: `${event.awayTeam} @ ${event.homeTeam}`,
    team: teamOf(event, side),
    side,
    checkedAt: now.toISOString(),
    series,
    notes: [
      "Each series holds only the points its platform returned, for the same team to win; nothing is filled in between them.",
      "Polymarket and Kalshi list a game for as long as it is open; once a game has settled its market is no longer matched here.",
    ],
  };
}
