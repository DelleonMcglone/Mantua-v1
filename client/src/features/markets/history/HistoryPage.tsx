import { useState } from "react";
import { ArrowLeft } from "lucide-react";
import { Chip } from "../discover/FilterChip.tsx";
import { Freshness } from "../Freshness.tsx";
import { SPORTS, leagueLabel } from "../sports.ts";
import { HistoryRowCard } from "./HistoryRowCard.tsx";
import { useMarketHistory } from "./use-market-history.ts";

interface Props {
  league: string | null;
  onChangeLeague: (league: string | null) => void;
  onBack: () => void;
}

/**
 * Phase 11 (D-007) — the historical market browser: every resolved market
 * with its final score, outcome, settlement, and price path, filtered by
 * league. Reachable from any market page's Past markets section and from
 * Discover; never needs a market id.
 */
export function HistoryPage({ league, onChangeLeague, onBack }: Props) {
  const h = useMarketHistory(league, 50);
  // D-183 — the launch leagues, then every league a resolved market has
  // come from, so a league appears once it has a past market to show.
  const [seen, setSeen] = useState<string[]>(() =>
    league && !SPORTS.some((s) => s.coverage === "launch" && s.id === league) ? [league] : [],
  );
  // Adjusted while rendering: only a league not seen before sets state,
  // so this settles after one pass.
  const unseen = [...new Set(h.rows.map((r) => r.league))].filter((id) => !seen.includes(id));
  if (unseen.length > 0) setSeen([...seen, ...unseen]);
  const leagues = [
    ...SPORTS.filter((s) => s.coverage === "launch").map((s) => s.id as string),
    ...seen,
  ].filter((id, i, all) => all.indexOf(id) === i);
  return (
    <div data-testid="history-page" className="mx-auto w-full max-w-4xl px-6 py-6">
      <div className="flex items-start gap-3">
        <button
          type="button"
          onClick={onBack}
          aria-label="Back"
          className="mt-1.5 inline-flex h-8 w-8 items-center justify-center rounded-md border border-border-soft bg-transparent text-text-dim transition-colors hover:text-text cursor-pointer"
        >
          <ArrowLeft className="h-4 w-4" />
        </button>
        <div>
          <h1 className="text-[28px] font-bold tracking-tight">Past markets</h1>
          <p className="mt-1 text-[13px] text-text-dim">
            How earlier games resolved and what their contracts paid.
            {!h.loading &&
              ` · ${String(h.rows.length)} ${h.rows.length === 1 ? "market" : "markets"}`}
          </p>
          {h.fetchedAt !== undefined && (
            <Freshness source={{ fetchedAt: h.fetchedAt }} className="mt-1" />
          )}
        </div>
      </div>

      <div className="mt-5 flex flex-wrap gap-2">
        <Chip
          value="all"
          active={league === null}
          label="All leagues"
          onPick={() => {
            onChangeLeague(null);
          }}
        />
        {leagues.map((id) => (
          <Chip
            key={id}
            value={id}
            active={league === id}
            label={leagueLabel(id)}
            onPick={(id) => {
              onChangeLeague(id);
            }}
          />
        ))}
      </div>

      <div className="mt-5 flex flex-col gap-2.5">
        {h.loading && (
          <p role="status" className="text-[13px] text-text-dim">
            Loading past markets…
          </p>
        )}
        {h.failed && (
          <p role="alert" className="text-[13px] text-text-dim">
            Past markets are unavailable right now.
          </p>
        )}
        {!h.loading && !h.failed && h.rows.length === 0 && (
          <p className="text-[13px] text-text-dim">No resolved markets yet for this selection.</p>
        )}
        {h.rows.map((row) => (
          <HistoryRowCard key={`${row.league}:${row.providerEventId}`} row={row} />
        ))}
      </div>
    </div>
  );
}
