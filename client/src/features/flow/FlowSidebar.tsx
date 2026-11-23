import { useState } from "react";
import { STEP_LABEL, type ListItem, type Origin, type Watched } from "./flow-core.ts";

/**
 * Task 033 — where decisions start and resume: the recent decisions with
 * their next step, the watchlist with each entry's call and events, a game (and contract) to start on, and a
 * position's contract to find the decision that made it.
 */
export function FlowSidebar({
  list,
  watchlist,
  busy,
  onSelect,
  onOpen,
  onFromPosition,
}: {
  list: ListItem[];
  watchlist: Watched[];
  busy: boolean;
  onSelect: (id: string) => void;
  onOpen: (gameId: string, contractId: string | null, side: "yes" | "no" | null, o: Origin) => void;
  onFromPosition: (contractId: string) => void;
}) {
  const [game, setGame] = useState("");
  const [contract, setContract] = useState("");
  const [side, setSide] = useState<"" | "yes" | "no">("");
  const [position, setPosition] = useState("");
  const field = "mt-1 block min-h-11 w-full rounded-md border border-border-soft bg-bg-elev px-2";
  const button = "min-h-11 rounded-md border border-border-soft px-3 text-sm disabled:opacity-50";
  return (
    <aside className="space-y-5" aria-label="Decisions">
      <section>
        <h2 className="font-semibold">Recent decisions</h2>
        {list.length === 0 && <p className="text-sm text-text-dim">None in the last week.</p>}
        <ul className="space-y-1">
          {list.map((d) => (
            <li key={d.id}>
              <button
                type="button"
                className="min-h-11 text-left text-sm underline"
                onClick={() => {
                  onSelect(d.id);
                }}
              >
                {d.gameId}
                {d.contractId ? ` · ${d.contractId}` : ""} — {d.status}
                {d.next ? `, next: ${STEP_LABEL[d.next] ?? d.next}` : ""}
              </button>
            </li>
          ))}
        </ul>
      </section>
      <section>
        <h2 className="font-semibold">Watchlist</h2>
        {watchlist.length === 0 && <p className="text-sm text-text-dim">Nothing watched.</p>}
        <ul className="space-y-1">
          {watchlist.map((w) => (
            <li key={`${w.gameId}|${w.contractId ?? ""}`}>
              <button
                type="button"
                disabled={busy}
                className="min-h-11 text-left text-sm underline"
                onClick={() => {
                  onOpen(w.gameId, w.contractId, null, "watchlist");
                }}
              >
                {w.gameId}
                {w.contractId ? ` · ${w.contractId}` : ""} — call {w.call ?? "none recorded"},{" "}
                {w.events.length} events
              </button>
            </li>
          ))}
        </ul>
      </section>
      <form
        className="space-y-2"
        onSubmit={(e) => {
          e.preventDefault();
          onOpen(game.trim(), contract.trim() || null, side || null, "slate");
        }}
      >
        <h2 className="font-semibold">Start or resume on a game</h2>
        <label className="block text-sm">
          Game (e.g. 2026_13_NYJ_MIA)
          <input
            className={field}
            value={game}
            onChange={(e) => {
              setGame(e.target.value);
            }}
          />
        </label>
        <label className="block text-sm">
          Contract (optional)
          <input
            className={field}
            value={contract}
            onChange={(e) => {
              setContract(e.target.value);
            }}
          />
        </label>
        <label className="block text-sm">
          Side
          <select
            className={field}
            value={side}
            onChange={(e) => {
              setSide(e.target.value as "" | "yes" | "no");
            }}
          >
            <option value="">Not chosen</option>
            <option value="yes">Yes</option>
            <option value="no">No</option>
          </select>
        </label>
        <button type="submit" disabled={busy || !game.trim()} className={button}>
          Open
        </button>
      </form>
      <form
        className="space-y-2"
        onSubmit={(e) => {
          e.preventDefault();
          onFromPosition(position.trim());
        }}
      >
        <h2 className="font-semibold">From a position</h2>
        <label className="block text-sm">
          Position's contract
          <input
            className={field}
            value={position}
            onChange={(e) => {
              setPosition(e.target.value);
            }}
          />
        </label>
        <button type="submit" disabled={busy || !position.trim()} className={button}>
          Find its decision
        </button>
      </form>
    </aside>
  );
}
