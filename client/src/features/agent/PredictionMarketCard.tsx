import { Fragment, type ReactNode } from "react";
import { Tag } from "./SlateCard.tsx";
import { VENUE_HOSTS, safeLink } from "@/lib/link-policy.ts";
import {
  gapLabel,
  kickoffShort,
  pctOf,
  timeShort,
  usdShort,
  type PredictionMarketResult,
  type DrawVenueQuote,
  type VenueRowQuote,
} from "./slate-card-core.ts";

/**
 * Task 111 / 112 — the prediction-markets card: one row per matched game
 * with Polymarket's and Kalshi's mid for the favourite, the sportsbook
 * reference from Mantua's feed for the SAME team, each venue's gap against
 * it, and each venue's spread and total nearest even money. A game a venue
 * marks live is tagged and its gap left blank: an in-play price is never
 * set against a pregame line. Nothing here is a Mantua price.
 */
function VenueCell({ q }: { q: VenueRowQuote | null }) {
  if (!q) return <span className="text-text-mute">—</span>;
  // SEC-019 — the link must be https on the venue itself.
  const href = safeLink(q.url, VENUE_HOSTS);
  return (
    <span className="inline-flex flex-col items-end">
      {href ? (
        <a
          href={href}
          target="_blank"
          rel="noreferrer"
          className="font-mono underline decoration-border-soft underline-offset-2 hover:decoration-text-dim"
        >
          {pctOf(q.bps)}
        </a>
      ) : (
        <span className="font-mono">{pctOf(q.bps)}</span>
      )}
      <span className="font-mono text-[10.5px] text-text-mute">
        {q.comparison.startsWith("live")
          ? "live · vs live only"
          : q.live
            ? "live · not synchronized"
            : `${gapLabel(q.gapVsBookPoints)} vs book`}
      </span>
    </span>
  );
}

/** D-183 — a soccer game's Draw on one venue, linked to that venue's game. */
function DrawCell({ q, url }: { q: DrawVenueQuote | null; url: string | undefined }) {
  if (!q) return <span className="text-text-mute">—</span>;
  // SEC-019 — the link must be https on the venue itself.
  const href = url ? safeLink(url, VENUE_HOSTS) : null;
  return (
    <span className="inline-flex flex-col items-end">
      {href ? (
        <a
          href={href}
          target="_blank"
          rel="noreferrer"
          className="font-mono underline decoration-border-soft underline-offset-2 hover:decoration-text-dim"
        >
          {pctOf(q.bps)}
        </a>
      ) : (
        <span className="font-mono">{pctOf(q.bps)}</span>
      )}
      <span className="font-mono text-[10.5px] text-text-mute">
        {q.comparison === "pregame" ? `${gapLabel(q.gapVsBookPoints)} vs book` : "not compared"}
      </span>
    </span>
  );
}

export function PredictionMarketCard({
  result,
  chips,
}: {
  result: PredictionMarketResult;
  chips: ReactNode;
}) {
  const showPoly = result.venues.includes("polymarket");
  const showKalshi = result.venues.includes("kalshi");
  const notes = Object.entries(result.venueNotes);
  return (
    <div className="flex flex-col gap-3" data-testid="prediction-market-card">
      <div>
        <div className="text-[13px] font-semibold">
          Prediction markets · {result.league.toUpperCase()} ·{" "}
          {[showPoly ? "Polymarket" : null, showKalshi ? "Kalshi" : null]
            .filter(Boolean)
            .join(" and ")}
        </div>
        <div className="mt-0.5 text-[11px] text-text-mute">
          Read {timeShort(result.dataCheckedAt)} from the venues&apos; public APIs ·{" "}
          {String(result.matched)} matched
          {result.kickoffFilter ? ` · ${result.kickoffFilter}` : ""}
        </div>
        {notes.length > 0 && (
          <div className="mt-0.5 text-[11px] text-yellow">
            {notes
              .map(([v, n]) => `${v === "polymarket" ? "Polymarket" : "Kalshi"} unavailable: ${n}`)
              .join(" · ")}
          </div>
        )}
      </div>

      {result.games.length > 0 ? (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[600px] text-[12px]" data-testid="prediction-market-table">
            <thead>
              <tr className="text-left text-[10.5px] uppercase tracking-wider text-text-mute">
                <th className="py-1 pr-2 font-medium">Matchup</th>
                <th className="py-1 pr-2 font-medium">Kickoff</th>
                <th className="py-1 pr-2 font-medium">Favourite</th>
                <th className="py-1 pr-2 text-right font-medium">Book %</th>
                {showPoly && <th className="py-1 pr-2 text-right font-medium">Polymarket</th>}
                {showKalshi && <th className="py-1 pr-2 text-right font-medium">Kalshi</th>}
                {showPoly && showKalshi && (
                  <th className="py-1 pr-2 text-right font-medium">Poly − Kalshi</th>
                )}
                <th className="py-1 font-medium">Lines</th>
              </tr>
            </thead>
            <tbody>
              {result.games.map((g) => {
                const lines = [
                  g.polymarket?.spreadLine,
                  g.kalshi?.spreadLine,
                  g.polymarket?.totalLine,
                  g.kalshi?.totalLine,
                ].filter((x): x is string => typeof x === "string");
                return (
                  <Fragment key={g.providerEventId}>
                    <tr className="border-t border-dashed border-border-soft">
                      <td className="py-1.5 pr-2 font-medium">
                        {g.matchup}
                        {g.phase !== "pregame" && (
                          <span className="ml-1">
                            <Tag tone={g.phase === "live" ? "up" : "neutral"}>{g.phase}</Tag>
                          </span>
                        )}
                      </td>
                      <td className="py-1.5 pr-2 text-text-dim">{kickoffShort(g.kickoffUtc)}</td>
                      <td className="py-1.5 pr-2">{g.favorite}</td>
                      <td className="py-1.5 pr-2 text-right font-mono">{pctOf(g.bookBps)}</td>
                      {showPoly && (
                        <td className="py-1.5 pr-2 text-right">
                          <VenueCell q={g.polymarket} />
                        </td>
                      )}
                      {showKalshi && (
                        <td className="py-1.5 pr-2 text-right">
                          <VenueCell q={g.kalshi} />
                        </td>
                      )}
                      {showPoly && showKalshi && (
                        <td
                          className="py-1.5 pr-2 text-right font-mono"
                          title={`venues compared: ${g.venueComparison}`}
                        >
                          {gapLabel(g.venueGapPoints)}
                          {g.venueComparison === "live" && (
                            <span className="ml-1 text-[9.5px] uppercase text-text-mute">live</span>
                          )}
                        </td>
                      )}
                      <td className="py-1.5 text-[11px] text-text-dim">
                        {lines.length > 0 ? lines.join(" · ") : "—"}
                        {g.polymarket?.liquidityUsd !== null &&
                          g.polymarket?.liquidityUsd !== undefined && (
                            <span className="ml-1 text-text-mute">
                              · {usdShort(g.polymarket.liquidityUsd)} Polymarket liquidity
                            </span>
                          )}
                      </td>
                    </tr>
                    {g.draw && (
                      <tr data-testid="venue-draw-row">
                        <td className="pb-1.5 pr-2 text-text-dim">{g.matchup}</td>
                        <td className="pb-1.5 pr-2" />
                        <td className="pb-1.5 pr-2">Draw</td>
                        <td className="pb-1.5 pr-2 text-right font-mono">
                          {pctOf(g.draw.bookBps)}
                        </td>
                        {showPoly && (
                          <td className="pb-1.5 pr-2 text-right">
                            <DrawCell q={g.draw.polymarket} url={g.polymarket?.url} />
                          </td>
                        )}
                        {showKalshi && (
                          <td className="pb-1.5 pr-2 text-right">
                            <DrawCell q={g.draw.kalshi} url={g.kalshi?.url} />
                          </td>
                        )}
                        {showPoly && showKalshi && <td className="pb-1.5 pr-2" />}
                        <td className="pb-1.5" />
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
          <div className="mt-1 text-[10.5px] text-text-mute">
            Same team on every side. Book = the sportsbook reference line on Mantua&apos;s feed;
            each venue shows its mid and its gap against the book, in points — a research prompt,
            not an edge. Like with like: an in-play venue price is compared with the other
            venue&apos;s in-play price (Poly − Kalshi) and with Mantua&apos;s in-play estimate on
            the slate, never with the pregame book. Spread and total are each venue&apos;s market
            nearest even money, not sportsbook lines. Nothing here is an executable Mantua price.
          </div>
        </div>
      ) : (
        <p className="text-[12.5px] text-text-dim">Neither venue lists these games yet.</p>
      )}

      {result.unmatched.length > 0 && (
        <div className="text-[11px] text-text-mute">
          Not listed on the venues: {result.unmatched.join("; ")}.
        </div>
      )}

      {chips}

      <details className="text-[10.5px] text-text-mute">
        <summary className="cursor-pointer">How to read this</summary>
        <ul className="mt-1 flex list-disc flex-col gap-0.5 pl-4">
          {result.notes.map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
      </details>
    </div>
  );
}
