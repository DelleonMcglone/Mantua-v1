/**
 * Task 100 (D-139, D-140) — the Polymarket evaluation ledger's pure half:
 * which (game, checkpoint) pairs this tick wants, the row a quote becomes,
 * and the collector that asks an injected venue source for each one.
 *
 * Checkpoints are the shadow ledger's (`checkpointFor`): the first tick
 * inside 24 h of kickoff and the first inside 1 h, so venue, shadow and
 * sportsbook rows for a game are taken at the same moments. A venue miss
 * (no event for the slug, no usable quote, a read failure) is counted and
 * named by slug; no price is ever invented.
 */

import type {
  NewVenueObservation,
  VenueObservationLabel,
} from "../../db/schema/venue-observations.ts";
import { checkpointFor } from "../forecast/team-strength/shadow-elo.ts";
import { logger } from "../logger.ts";
import type { ProviderEvent } from "../sports/provider.ts";
import { quoteFromEvent, type VenueEventSource, type VenueQuote } from "./polymarket-gamma.ts";
import { POLYMARKET_TERMS_EFFECTIVE_DATE, polymarketEventSlug } from "./polymarket-match.ts";

export const POLYMARKET_VENUE = "polymarket" as const;

export interface VenueState {
  /** Labels already on file per provider event id, for this venue. */
  recorded: ReadonlyMap<string, ReadonlySet<VenueObservationLabel>>;
}

export interface VenueCandidate {
  event: ProviderEvent;
  label: VenueObservationLabel;
  hoursToKickoff: number;
  slug: string;
}

/** The pure plan: one (game, checkpoint) per scheduled NFL game not yet on file. */
export function planVenueCandidates(
  events: readonly ProviderEvent[],
  state: VenueState,
  now: Date,
): VenueCandidate[] {
  const out: VenueCandidate[] = [];
  for (const e of events) {
    if (e.status !== "scheduled" || e.league !== "nfl") continue;
    const hours = (e.startsAt * 1000 - now.getTime()) / 3_600_000;
    const label = checkpointFor(hours);
    if (label === null || state.recorded.get(e.providerEventId)?.has(label)) continue;
    out.push({
      event: e,
      label,
      hoursToKickoff: Math.round(hours * 100) / 100,
      slug: polymarketEventSlug(e),
    });
  }
  return out;
}

export function buildVenueRow(c: VenueCandidate, q: VenueQuote, now: Date): NewVenueObservation {
  const e = c.event;
  return {
    providerEventId: e.providerEventId,
    league: e.league,
    kickoffAt: new Date(e.startsAt * 1000),
    observedAt: now,
    venue: POLYMARKET_VENUE,
    venueEventId: c.slug,
    venueMarketId: q.conditionId,
    quoteType: q.quoteType,
    homePriceBps: q.homePriceBps,
    awayPriceBps: q.awayPriceBps,
    label: c.label,
    hoursToKickoff: String(c.hoursToKickoff),
    termsEffectiveDate: POLYMARKET_TERMS_EFFECTIVE_DATE,
    quarantinedAt: null,
    provenance: {
      home: e.home.key.replace(/^nfl:/, ""),
      away: e.away.key.replace(/^nfl:/, ""),
      homeIndex: q.homeIndex,
      homeTokenId: q.homeTokenId,
      feedLineHomeBps: e.homeWinProbabilityBps ?? null,
      venue: q.raw,
    },
  };
}

export interface VenueCollection {
  rows: NewVenueObservation[];
  /** Slugs the venue has no event for (a code or date mismatch to look at). */
  unmatched: string[];
  /** Events found but without a usable game-winner quote. */
  unquoted: string[];
  failed: number;
}

/** One venue read per candidate, sequential, each failure contained. */
export async function collectVenueRows(
  candidates: readonly VenueCandidate[],
  source: VenueEventSource,
  now: Date,
): Promise<VenueCollection> {
  const out: VenueCollection = { rows: [], unmatched: [], unquoted: [], failed: 0 };
  for (const c of candidates) {
    try {
      const event = await source.eventBySlug(c.slug);
      if (event === null) {
        out.unmatched.push(c.slug);
        continue;
      }
      const q = quoteFromEvent(event, c.event.home, c.event.away);
      if (q === null) {
        out.unquoted.push(c.slug);
        continue;
      }
      out.rows.push(buildVenueRow(c, q, now));
    } catch (err) {
      out.failed += 1;
      logger.warn({ slug: c.slug, err: String(err) }, "venue: polymarket read failed");
    }
  }
  return out;
}
