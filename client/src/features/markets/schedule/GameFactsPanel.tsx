import { useEffect, useState } from "react";
import { api } from "@/lib/api.ts";
import type { SlateEvent } from "../use-slate.ts";
import {
  formLine,
  recordLine,
  resultLine,
  sinceLine,
  standingLine,
  standingsAsOf,
  type GameFacts,
  type TeamRecord,
  type TeamResult,
  type TeamStanding,
} from "./game-facts.ts";

type State = { kind: "loading" } | { kind: "error" } | { kind: "ready"; facts: GameFacts };

function Results({
  title,
  results,
  record,
  standing,
}: {
  title: string;
  results: readonly TeamResult[];
  record?: TeamRecord | null;
  standing?: TeamStanding | null;
}) {
  // The stored record this season when there is one; otherwise a count of
  // the results listed.
  const form = record ? recordLine(record) : formLine(results);
  return (
    <div className="min-w-0">
      <h3 className="text-[12px] font-semibold text-text">{title}</h3>
      {standing && (
        <p data-testid="team-standing" className="mt-0.5 text-[11.5px] text-text">
          {standingLine(standing)}
        </p>
      )}
      {form ? (
        <>
          <p
            data-testid={record ? "team-record" : undefined}
            className="mt-0.5 text-[11.5px] text-text-dim"
          >
            {form}
          </p>
          <ul className="mt-1 flex flex-col gap-0.5 font-mono text-[11.5px] text-text-dim">
            {results.map((r) => (
              <li key={`${r.date}-${r.opponent}`}>{resultLine(r)}</li>
            ))}
          </ul>
        </>
      ) : (
        <p className="mt-0.5 text-[11.5px] text-text-mute">No recent results stored yet.</p>
      )}
    </div>
  );
}

/**
 * What is known about a schedule league's game: the venue, each side's
 * recent results, their recent meetings. Loaded when the card is opened.
 * It states results and makes no prediction: there is no probability, no
 * pick and no price here.
 */
export function GameFactsPanel({ league, event }: { league: string; event: SlateEvent }) {
  const [state, setState] = useState<State>({ kind: "loading" });
  useEffect(() => {
    let cancelled = false;
    void api
      .get<GameFacts>(
        `/api/sports/game-facts?league=${encodeURIComponent(league)}&event=${encodeURIComponent(event.providerEventId)}`,
      )
      .then((facts) => {
        if (!cancelled) setState({ kind: "ready", facts });
      })
      .catch(() => {
        if (!cancelled) setState({ kind: "error" });
      });
    return () => {
      cancelled = true;
    };
  }, [league, event.providerEventId]);

  if (state.kind === "loading") {
    return (
      <p role="status" className="mt-3 border-t border-border-soft pt-3 text-[12px] text-text-dim">
        Loading details…
      </p>
    );
  }
  if (state.kind === "error") {
    return (
      <p className="mt-3 border-t border-border-soft pt-3 text-[12px] text-text-dim">
        We could not load the details for this game. Please try again shortly.
      </p>
    );
  }
  const { facts } = state;
  // With a record on the card the caveat is about the counts; without
  // one it is about how far back the listed results go.
  const since =
    facts.home.record || facts.away.record
      ? "Counts cover stored games only and may not be the full season."
      : sinceLine(facts);
  const table = facts.home.standing ?? facts.away.standing;
  const tableDay = table ? standingsAsOf(table.updatedAt) : null;
  return (
    <div data-testid="game-facts" className="mt-3 border-t border-border-soft pt-3">
      {facts.venue && (
        <p className="mb-2 text-[12px] text-text-dim">
          {facts.venue}
          {facts.neutralSite ? " (neutral site)" : ""}
        </p>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        <Results
          title={`${event.away.name}: recent results`}
          results={facts.away.recent}
          record={facts.away.record ?? null}
          standing={facts.away.standing ?? null}
        />
        <Results
          title={`${event.home.name}: recent results`}
          results={facts.home.recent}
          record={facts.home.record ?? null}
          standing={facts.home.standing ?? null}
        />
      </div>
      {facts.meetings.length > 0 && (
        <div className="mt-3">
          <Results title={`Recent meetings, for ${event.home.name}`} results={facts.meetings} />
        </div>
      )}
      {(since ?? tableDay) && (
        <p className="mt-3 text-[11px] text-text-mute">
          {[since, tableDay].filter((p) => p !== null).join(" ")}
        </p>
      )}
    </div>
  );
}
