import type { ReactNode } from "react";
import { Tag } from "./SlateCard.tsx";
import {
  gapLabel,
  kickoffShort,
  pctOf,
  timeShort,
  usdShort,
  type PolymarketResult,
} from "./slate-card-core.ts";

/**
 * Task 111 — the Polymarket prices card: one row per matched game with
 * Polymarket's mid for the favourite, the sportsbook reference from
 * Mantua's feed for the SAME team, the gap, liquidity and freshness. A game
 * Polymarket marks live is tagged and its gap left blank: an in-play price
 * is never set against a pregame line. Nothing here is a Mantua price.
 */
export function PolymarketCard({ result, chips }: { result: PolymarketResult; chips: ReactNode }) {
  return (
    <div className="flex flex-col gap-3" data-testid="polymarket-card">
      <div>
        <div className="text-[13px] font-semibold">
          Polymarket · {result.league.toUpperCase()} moneylines
        </div>
        <div className="mt-0.5 text-[11px] text-text-mute">
          Read {timeShort(result.dataCheckedAt)} from Polymarket&apos;s public API ·{" "}
          {result.matched} matched
          {result.kickoffFilter ? ` · ${result.kickoffFilter}` : ""}
        </div>
      </div>

      {result.games.length > 0 ? (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[560px] text-[12px]" data-testid="polymarket-table">
            <thead>
              <tr className="text-left text-[10.5px] uppercase tracking-wider text-text-mute">
                <th className="py-1 pr-2 font-medium">Matchup</th>
                <th className="py-1 pr-2 font-medium">Kickoff</th>
                <th className="py-1 pr-2 font-medium">Polymarket favourite</th>
                <th className="py-1 pr-2 text-right font-medium">Poly %</th>
                <th className="py-1 pr-2 text-right font-medium">Book %</th>
                <th className="py-1 pr-2 text-right font-medium">Gap</th>
                <th className="py-1 pr-2 text-right font-medium">Liquidity</th>
                <th className="py-1 font-medium">State</th>
              </tr>
            </thead>
            <tbody>
              {result.games.map((g) => (
                <tr key={g.providerEventId} className="border-t border-dashed border-border-soft">
                  <td className="py-1.5 pr-2 font-medium">
                    <a
                      href={g.url}
                      target="_blank"
                      rel="noreferrer"
                      className="underline decoration-border-soft underline-offset-2 hover:decoration-text-dim"
                    >
                      {g.matchup}
                    </a>
                  </td>
                  <td className="py-1.5 pr-2 text-text-dim">{kickoffShort(g.kickoffUtc)}</td>
                  <td className="py-1.5 pr-2">{g.favorite}</td>
                  <td className="py-1.5 pr-2 text-right font-mono">{pctOf(g.polymarketBps)}</td>
                  <td className="py-1.5 pr-2 text-right font-mono">{pctOf(g.bookBps)}</td>
                  <td className="py-1.5 pr-2 text-right font-mono">
                    {gapLabel(g.gapVsBookPoints)}
                  </td>
                  <td className="py-1.5 pr-2 text-right font-mono">{usdShort(g.liquidityUsd)}</td>
                  <td className="py-1.5">
                    {g.live ? (
                      <Tag tone="up">live · not compared</Tag>
                    ) : g.comparison === "pregame" ? (
                      <Tag tone="neutral">pregame</Tag>
                    ) : (
                      <Tag tone="warn">not compared</Tag>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="mt-1 text-[10.5px] text-text-mute">
            Same team on both sides. Poly = Polymarket mid; Book = the sportsbook reference line on
            Mantua&apos;s feed. Gap = Polymarket − book, in points — a research prompt, not an edge.
            Neither is an executable Mantua price.
          </div>
        </div>
      ) : (
        <p className="text-[12.5px] text-text-dim">Polymarket lists none of these games yet.</p>
      )}

      {result.unmatched.length > 0 && (
        <div className="text-[11px] text-text-mute">
          Not on Polymarket: {result.unmatched.join("; ")}.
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
