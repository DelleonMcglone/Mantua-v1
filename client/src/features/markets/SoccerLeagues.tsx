import { useState } from "react";
import { ArrowLeft, ChevronRight } from "lucide-react";
import { LeagueLogo } from "@/components/shell/LeagueLogo.tsx";
import { SoccerIcon } from "@/components/shell/sport-icons.tsx";
import { SOCCER_LEAGUES, getSport, type SoccerLeague } from "./sports.ts";

const backButton =
  "inline-flex items-center gap-1.5 rounded-full border border-border-soft bg-transparent px-4 py-2 text-[13px] font-medium text-text-dim transition-colors hover:text-text cursor-pointer";

/**
 * The Soccer page. Soccer is one header entry for the whole sport, so the
 * page lists its leagues first and each league opens from there. No soccer
 * league is covered yet: a league opens its own coming-soon state, never a
 * market.
 */
export function SoccerLeagues({ onBack }: { onBack: () => void }) {
  const soccer = getSport("soccer");
  const [league, setLeague] = useState<SoccerLeague | null>(null);

  if (league) {
    return (
      <div className="mx-auto flex w-full max-w-2xl flex-col items-center px-6 py-24 text-center">
        <div className="flex h-16 w-16 items-center justify-center rounded-full bg-accent/15 text-accent">
          <LeagueLogo league={{ ...league, icon: SoccerIcon }} className="h-9 w-9" />
        </div>
        <h1 className="mt-5 text-[26px] font-bold tracking-tight">
          {league.label} markets coming soon
        </h1>
        <div className="mt-6 flex gap-2">
          <button
            type="button"
            onClick={() => {
              setLeague(null);
            }}
            className={backButton}
          >
            <ArrowLeft className="h-4 w-4" /> Soccer leagues
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-2xl px-4 py-10">
      <div className="flex items-center gap-3">
        <LeagueLogo league={soccer} className="h-9 w-9" />
        <div>
          <h1 className="text-[26px] font-bold tracking-tight">Soccer</h1>
          <p className="text-[13px] text-text-dim">Pick a league.</p>
        </div>
      </div>
      <ul aria-label="Soccer leagues" className="mt-6 flex flex-col gap-2">
        {SOCCER_LEAGUES.map((l) => (
          <li key={l.id}>
            <button
              type="button"
              data-soccer-league={l.id}
              onClick={() => {
                setLeague(l);
              }}
              className="flex min-h-14 w-full items-center gap-3 rounded-lg border border-border-soft bg-chip px-4 py-3 text-left transition-colors hover:bg-row-hover cursor-pointer"
            >
              <LeagueLogo league={{ ...l, icon: SoccerIcon }} className="h-7 w-7" />
              <span className="flex flex-col">
                <span className="text-[15px] font-semibold text-text">{l.label}</span>
                <span className="text-[12px] text-text-dim">{l.region}</span>
              </span>
              <span className="ml-auto text-[11px] text-text-mute">Coming soon</span>
              <ChevronRight className="h-4 w-4 text-text-mute" />
            </button>
          </li>
        ))}
      </ul>
      <div className="mt-6">
        <button type="button" onClick={onBack} className={backButton}>
          <ArrowLeft className="h-4 w-4" /> Home
        </button>
      </div>
    </div>
  );
}
