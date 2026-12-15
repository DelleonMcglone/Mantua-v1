import { useEffect } from "react";
import { Card } from "@/components/shell/Card.tsx";
import { LeagueLogo } from "@/components/shell/LeagueLogo.tsx";
import { SOCCER_LEAGUES, SPORTS, getSport, type Sport } from "../sports.ts";
import { liveWords } from "./league-info.ts";
import {
  reasonWords,
  sidesInOrder,
  type FeaturedMatchup as Featured,
  type FeaturedSide,
} from "./featured.ts";
import { sportOfLeague } from "./today.ts";
import { useFeatured } from "./use-featured.ts";

const CATALOG = { sports: SPORTS, soccer: SOCCER_LEAGUES };

function Mark({ side }: { side: FeaturedSide }) {
  return side.logo ? (
    <img src={side.logo} alt="" className="h-9 w-9 shrink-0 object-contain" loading="lazy" />
  ) : (
    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-chip font-mono text-[10px] text-text-mute">
      {(side.abbreviation ?? side.name).slice(0, 3)}
    </span>
  );
}

/**
 * The home page's Featured Matchup: one game a day from any league, chosen
 * on the server by what the stored data says about it (primetime national
 * TV first, then playoffs, division games, ranked teams and trading). The
 * card says why. Facts only: no price, probability or pick. Hidden when
 * there is no game to feature, while loading and after a failed first read.
 */
export function FeaturedMatchup({
  onOpenGame,
  onFeatured,
}: {
  /** Told which game is on the card (null when none), so the assistant
   *  can offer it; and told null when the card leaves the page. */
  onFeatured?: ((featured: Featured | null) => void) | undefined;
  /** Open the game: its market for a league with markets, otherwise its
   *  league's schedule with the game in view. */
  onOpenGame: (sport: Sport, eventId: string, scheduleLeague: string | null) => void;
}) {
  const featured = useFeatured();
  const shown = featured ?? null;
  useEffect(() => {
    onFeatured?.(shown);
    return () => {
      onFeatured?.(null);
    };
  }, [shown, onFeatured]);
  if (!featured) return null;
  const sportId = sportOfLeague(featured.league, CATALOG);
  if (!sportId) return null;
  const sport = getSport(sportId);
  const soccer = SOCCER_LEAGUES.some((l) => l.id === featured.league);
  const [first, second] = sidesInOrder(featured, soccer);
  const live = featured.status === "in_progress";
  const start = new Date(featured.startsAt).toLocaleTimeString(undefined, {
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
  });
  const reasons = reasonWords(featured);
  const open = () => {
    onOpenGame(
      sport,
      featured.providerEventId,
      sportId === featured.league ? null : featured.league,
    );
  };
  return (
    <Card data-testid="featured-matchup" className="p-4">
      <div className="mb-3 flex flex-wrap items-center gap-x-2 gap-y-1">
        <h2 className="text-[14px] font-semibold">Featured Matchup</h2>
        <span className="inline-flex items-center gap-1.5 text-[12px] text-text-dim">
          <LeagueLogo league={sport} className="h-4 w-4" />
          {featured.displayName}
        </span>
        {featured.event && (
          <span data-testid="featured-event" className="text-[12px] text-text-dim">
            · {featured.event}
          </span>
        )}
      </div>
      <button
        type="button"
        data-testid="featured-open"
        onClick={open}
        className="group w-full rounded-md border border-border-soft bg-transparent px-3 py-3 text-left transition-colors hover:border-accent/50 cursor-pointer md:px-4"
      >
        {[first, second].map((side, i) => (
          <div key={i} className="flex items-center gap-3 py-1.5">
            <Mark side={side} />
            <span className="min-w-0 flex-1 truncate text-[15px] font-medium">
              {side.rank !== undefined && (
                <span className="mr-1.5 font-mono text-[12px] font-normal text-text-mute">
                  <span className="sr-only">Ranked </span>
                  {side.rank}
                </span>
              )}
              {side.name}
              {side.record && (
                <span
                  data-testid="featured-record"
                  className="ml-2 text-[12px] font-normal text-text-mute"
                >
                  {side.record}
                </span>
              )}
            </span>
            {live && side.score !== undefined && (
              <span className="font-mono text-[15px]">{side.score}</span>
            )}
          </div>
        ))}
        <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-text-dim">
          {live ? (
            <span data-testid="featured-live" className="font-medium text-green">
              Live{featured.liveDetail ? ` · ${liveWords(featured.liveDetail)}` : ""}
            </span>
          ) : (
            <span data-testid="featured-time">{start}</span>
          )}
          {featured.broadcast && <span>· on {featured.broadcast}</span>}
          {featured.neutralSite && (
            <span>· neutral site{featured.venue ? ` at ${featured.venue}` : ""}</span>
          )}
          <span className="ml-auto text-[12px] font-medium text-accent group-hover:underline">
            {featured.marketsEnabled ? "View market →" : "View game →"}
          </span>
        </div>
      </button>
      {reasons.length > 0 && (
        <ul aria-label="Why this game" className="mt-3 flex flex-wrap gap-1.5">
          {reasons.map((r) => (
            <li
              key={r}
              data-testid="featured-reason"
              className="rounded-[3px] bg-chip px-1.5 py-0.5 text-[10.5px] font-medium uppercase tracking-wider text-text-mute"
            >
              {r}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
