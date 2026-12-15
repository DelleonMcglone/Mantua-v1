import { lazy, Suspense, useEffect, useState } from "react";
import { usePrivy } from "@privy-io/react-auth";
import { ArrowLeft } from "lucide-react";
import { api } from "@/lib/api.ts";
import { ClaimWinnings } from "../ClaimWinnings.tsx";
import { matchupLine } from "../side-price.ts";
import type { Slate, SlateEvent } from "../use-slate.ts";
import type { DetailResponse } from "./detail-types.ts";
import { LiveGamePanel } from "./LiveGamePanel.tsx";
import { MarketDepthSections } from "./MarketDepthSections.tsx";
import { MarketSummary } from "./MarketSummary.tsx";
import { MarketTabs } from "./MarketTabs.tsx";
import { useMarketDepth } from "./use-market-depth.ts";

// Task 071 (MX-006) — the charting library loads with the first market page, not the app.
const PriceChart = lazy(() => import("./PriceChart.tsx").then((m) => ({ default: m.PriceChart })));

interface Props {
  event: SlateEvent;
  slate: Slate;
  /** The league's id: `nfl`, or a schedule league's (`nba`, `epl`, …). */
  league: string;
  onBack: () => void;
  /** Hand the matchup to the agent. Absent where the agent does not cover
   *  the league yet: the Agent tab is then not offered. */
  onAgent?: ((message: string) => void) | undefined;
  /** Phase 11 — the full historical browser, from the Past markets section. */
  onBrowseHistory?: (() => void) | undefined;
  /** Beta iteration 1 — this game on Mantua, Polymarket and Kalshi. Absent
   *  where the comparison does not cover the league. */
  onCompare?: ((query: string) => void) | undefined;
}

/**
 * The market page. Simple layer first (T-010): summary, the live game when
 * there is one, claim, chart. Then Phase 11's deeper layer — depth, fees
 * and execution, research, past markets — each section closed until
 * opened (D-004), and the "More" tabs below. Nothing here leaves the page.
 */
export function MarketDetail({
  event,
  slate,
  league,
  onBack,
  onAgent,
  onBrowseHistory,
  onCompare,
}: Props) {
  const { user } = usePrivy();
  const [detail, setDetail] = useState<DetailResponse | null>(null);
  const [failed, setFailed] = useState(false);
  const depth = useMarketDepth(event.providerEventId, event.status === "in_progress");

  useEffect(() => {
    let cancelled = false;
    api
      .get<DetailResponse>(`/api/markets/detail?providerEventId=${event.providerEventId}`)
      .then((res) => {
        if (!cancelled) setDetail(res);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [event.providerEventId]);

  return (
    <div>
      <div className="mb-4 flex items-center gap-3">
        <button
          type="button"
          onClick={onBack}
          aria-label="Back to games"
          className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-md border border-border-soft bg-transparent text-text-dim transition-colors hover:text-text cursor-pointer md:h-8 md:w-8"
        >
          <ArrowLeft className="h-4 w-4" />
        </button>
        <h2 className="text-[18px] font-semibold">{matchupLine(event)}</h2>
      </div>

      <MarketSummary event={event} slate={slate} detail={detail} league={league} />
      {onCompare && (
        <button
          type="button"
          data-testid="market-compare"
          onClick={() => {
            // The team named first is the side the comparison prices: the favourite.
            const homeFirst = (event.homeWinProbabilityBps ?? 5000) >= 5000;
            onCompare(
              homeFirst
                ? `${event.home.name} ${event.away.name}`
                : `${event.away.name} ${event.home.name}`,
            );
          }}
          className="mt-3 inline-flex items-center gap-1.5 text-[12.5px] font-medium text-accent hover:underline cursor-pointer"
        >
          Compare this game on Polymarket and Kalshi →
        </button>
      )}
      <div className="mt-4">
        <LiveGamePanel league={league} event={event} game={depth.read?.game ?? null} />
      </div>
      <div className="mt-4">
        <ClaimWinnings address={user?.wallet?.address} providerEventId={event.providerEventId} />
      </div>
      <div className="mt-4">
        <Suspense fallback={<div className="h-[220px] rounded-md border border-border-soft" />}>
          <PriceChart
            event={event}
            detail={detail}
            failed={failed}
            annotations={depth.read?.annotations ?? []}
          />
        </Suspense>
      </div>

      <MarketDepthSections
        event={event}
        league={league}
        depth={depth.read}
        onBrowseHistory={onBrowseHistory}
      />

      <MarketTabs event={event} detail={detail} onAgent={onAgent} />
    </div>
  );
}
