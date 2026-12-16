import { EDGE_TOOLTIP, platformEdges } from "@/features/markets/mantua-score.ts";
import { useMantuaScores } from "@/features/markets/use-mantua-scores.ts";
import { useState, type SyntheticEvent } from "react";
import { ArrowLeft, ArrowLeftRight, Search } from "lucide-react";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import {
  DEFAULT_STAKE_USD,
  MAX_STAKE_USD,
  MIN_QUERY_CHARS,
  MIN_STAKE_USD,
  otherSideQuery,
  outcomeOf,
  parseStake,
  type GameComparison,
} from "./aggregator-core.ts";
import { ComparisonTable } from "./ComparisonTable.tsx";
import { HistoryChart } from "./HistoryChart.tsx";
import { useAggregate, useAggregateHistory } from "./use-aggregator.ts";

interface Props {
  /** A search to run on arrival (from a market page, a league page or a chat link). */
  initialQuery?: string | undefined;
  /** D-183 — the league a market page's search is for; a search typed here reads every league. */
  initialLeague?: string | undefined;
  onBack: () => void;
  /** Open Mantua's own market for a result (on its own league's page off the NFL). */
  onOpenGame: (
    providerEventId: string,
    side: 0 | 1 | 2,
    league?: string,
    startsAtSec?: number,
  ) => void;
}

/**
 * Beta iteration 1 — the market aggregator. One search box; the matching
 * market on Mantua, Polymarket and Kalshi side by side for the same team,
 * each with its price and fees and the all-in cost of a stake; and the
 * price history of each, overlaid, with a CSV to backtest on. Read-only:
 * the other platforms open in their own sites.
 */
export function ComparePage({ initialQuery, initialLeague, onBack, onOpenGame }: Props) {
  const [draft, setDraft] = useState(initialQuery ?? "");
  const [stakeDraft, setStakeDraft] = useState(String(DEFAULT_STAKE_USD));
  const [submitted, setSubmitted] = useState<{
    query: string;
    stakeUsd: number;
    league?: string | undefined;
  }>({
    query: initialQuery ?? "",
    stakeUsd: DEFAULT_STAKE_USD,
    league: initialLeague,
  });
  const { loading, failed, result } = useAggregate(
    submitted.query,
    submitted.stakeUsd,
    submitted.league,
  );
  // One clock reading per response, so "updated 2 min ago" does not need a render-time clock.
  const now = result?.status === "ok" ? Date.parse(result.checkedAt) : 0;

  const submit = (e: SyntheticEvent) => {
    e.preventDefault();
    const stakeUsd = parseStake(stakeDraft);
    setStakeDraft(String(stakeUsd));
    // A search typed here reads every league.
    setSubmitted({ query: draft.trim(), stakeUsd });
  };

  return (
    <div data-testid="compare-page" className="mx-auto w-full max-w-5xl px-3 py-4 md:px-6 md:py-6">
      <div className="flex items-start gap-3">
        <button
          type="button"
          onClick={onBack}
          aria-label="Back"
          className="mt-1.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-border-soft bg-transparent text-text-dim transition-colors hover:text-text cursor-pointer"
        >
          <ArrowLeft className="h-4 w-4" />
        </button>
        <div>
          <h1 className="text-[22px] font-bold tracking-tight md:text-[28px]">Compare platforms</h1>
          <p className="mt-1 text-[13px] text-text-dim">
            Search a game once and see where it trades: Mantua, Polymarket and Kalshi, with each
            platform&apos;s price, fees and price history.
          </p>
        </div>
      </div>

      <form onSubmit={submit} className="mt-5 flex flex-col gap-2 sm:flex-row sm:items-end">
        <label className="flex-1 text-[12px] text-text-dim">
          Team, matchup or game
          <span className="relative mt-1 block">
            <Search
              aria-hidden
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-mute"
            />
            <Input
              data-testid="compare-search"
              type="search"
              value={draft}
              onChange={(e) => {
                setDraft(e.target.value);
              }}
              placeholder="Bears Jaguars"
              maxLength={80}
              className="h-10 pl-9"
            />
          </span>
        </label>
        <label className="text-[12px] text-text-dim sm:w-[130px]">
          Stake (USD)
          <Input
            data-testid="compare-stake"
            type="number"
            inputMode="numeric"
            min={MIN_STAKE_USD}
            max={MAX_STAKE_USD}
            step={1}
            value={stakeDraft}
            onChange={(e) => {
              setStakeDraft(e.target.value);
            }}
            className="mt-1 h-10"
          />
        </label>
        <Button
          type="submit"
          data-testid="compare-submit"
          disabled={draft.trim().length < MIN_QUERY_CHARS}
        >
          Compare
        </Button>
      </form>

      <div className="mt-6 flex flex-col gap-8">
        {submitted.query === "" && (
          <p className="text-[13px] text-text-dim">
            Try a team (Bears), a matchup (Bears Jaguars) or two abbreviations (CHI JAX). The team
            you name first is the side every platform is priced for.
          </p>
        )}
        {loading && (
          <p role="status" className="text-[13px] text-text-dim">
            Reading Mantua, Polymarket and Kalshi…
          </p>
        )}
        {failed && (
          <p role="alert" className="text-[13px] text-text-dim">
            The comparison is unavailable right now. Try again in a moment.
          </p>
        )}
        {result?.status === "no_match" && (
          <p data-testid="compare-no-match" className="text-[13px] text-text-dim">
            {result.note}
          </p>
        )}
        {result?.status === "ok" &&
          result.results.map((game, i) => (
            <GameCard
              key={`${game.providerEventId}:${game.side}`}
              game={game}
              stakeUsd={result.stakeUsd}
              now={now}
              openHistory={i === 0}
              onSearch={(query) => {
                setDraft(query);
                // The same game: stay in its league.
                setSubmitted((s) => ({ ...s, query, league: game.league ?? s.league }));
              }}
              onOpenMantua={() => {
                onOpenGame(
                  game.providerEventId,
                  outcomeOf(game.side),
                  game.league,
                  game.startsAtSec,
                );
              }}
            />
          ))}
        {result?.status === "ok" && (
          <ul data-testid="compare-notes" className="space-y-1 text-[11.5px] text-text-mute">
            {result.notes.map((n) => (
              <li key={n}>{n}</li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

function GameCard({
  game,
  stakeUsd,
  now,
  openHistory,
  onSearch,
  onOpenMantua,
}: {
  game: GameComparison;
  stakeUsd: number;
  now: number;
  openHistory: boolean;
  /** Run another search for the same game: its other team or its Draw. */
  onSearch: (query: string) => void;
  onOpenMantua: () => void;
}) {
  const [showHistory, setShowHistory] = useState(openHistory);
  const history = useAggregateHistory(showHistory ? game.historyPath : null);
  // Beta iteration 5 — the Mantua score for the same team, beside each
  // platform's price. Pregame only; absent while the score is off.
  const scoreHomeBps = useMantuaScores().get(game.providerEventId);
  const scoreBps =
    typeof scoreHomeBps === "number" && game.phase === "pregame" && game.side !== "draw"
      ? game.side === "home"
        ? scoreHomeBps
        : 10_000 - scoreHomeBps
      : null;
  const edges =
    scoreBps === null
      ? []
      : platformEdges(
          scoreBps,
          game.platforms.flatMap((p) => (p.status === "ok" ? [p] : [])),
        );
  return (
    <article data-testid="compare-result" className="flex flex-col gap-4">
      <header className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 className="text-[17px] font-semibold tracking-tight">{game.matchup}</h2>
          <p className="mt-0.5 text-[12.5px] text-text-dim">
            {game.kickoffEastern}
            {game.phase === "live" ? " · in play" : ""} · every row is{" "}
            <span data-testid="compare-team" className="font-medium text-text">
              {game.side === "draw" ? "the Draw" : game.team}
            </span>
            {game.side === "draw" ? "" : " to win"}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            data-testid="compare-flip"
            onClick={() => {
              onSearch(otherSideQuery(game));
            }}
            className="inline-flex items-center gap-1.5 rounded-sm border border-border px-2.5 py-1.5 text-[12px] font-medium text-text-dim transition-colors hover:text-text cursor-pointer"
          >
            <ArrowLeftRight className="h-3.5 w-3.5" aria-hidden />
            Price {game.opponent} instead
          </button>
          {game.drawQuery !== undefined && (
            <button
              type="button"
              data-testid="compare-draw"
              onClick={() => {
                if (game.drawQuery !== undefined) onSearch(game.drawQuery);
              }}
              className="inline-flex items-center gap-1.5 rounded-sm border border-border px-2.5 py-1.5 text-[12px] font-medium text-text-dim transition-colors hover:text-text cursor-pointer"
            >
              Price the Draw
            </button>
          )}
        </div>
      </header>
      <ComparisonTable game={game} stakeUsd={stakeUsd} now={now} onOpenMantua={onOpenMantua} />
      {scoreBps !== null && (
        <p data-testid="compare-score" title={EDGE_TOOLTIP} className="text-[12.5px] text-text-dim">
          <span className="rounded-[3px] bg-amber/15 px-1 py-px font-mono text-[9px] uppercase tracking-wider text-amber">
            Mantua score
          </span>{" "}
          {game.team}{" "}
          <span className="font-mono font-semibold text-text">{(scoreBps / 100).toFixed(1)}%</span>
          {edges.length > 0 && (
            <>
              {" · Model disagreement "}
              {edges.map((e, i) => (
                <span key={e.label}>
                  {i > 0 ? ", " : ""}
                  <span className="font-mono font-semibold text-text">{e.edge} pts</span> vs{" "}
                  {e.label}
                </span>
              ))}
            </>
          )}
        </p>
      )}
      {showHistory ? (
        <HistoryChart state={history} historyPath={game.historyPath} team={game.team} />
      ) : (
        <button
          type="button"
          data-testid="show-history"
          onClick={() => {
            setShowHistory(true);
          }}
          className="self-start text-[12.5px] font-medium text-accent hover:underline cursor-pointer"
        >
          Show price history →
        </button>
      )}
    </article>
  );
}
