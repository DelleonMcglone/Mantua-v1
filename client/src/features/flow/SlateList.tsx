import { useState } from "react";
import { flowApi } from "./flow-api.ts";
import type { Origin, SlateRow } from "./flow-core.ts";

/**
 * Task 033 — this week's slate beside the decisions: every contract with
 * Mantua's call (Task 020's slate assessment, loaded on request because it
 * is slow), each opening its decision — game, contract and side carried —
 * in one action.
 */
export function SlateList({
  opKey,
  busy,
  onOpen,
}: {
  opKey: string;
  busy: boolean;
  onOpen: (gameId: string, contractId: string, side: "yes" | "no", o: Origin) => void;
}) {
  const [rows, setRows] = useState<SlateRow[] | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const s = await flowApi.slate(opKey);
      setRows(s.rows);
      setNote(s.note);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong");
    } finally {
      setLoading(false);
    }
  };
  return (
    <section aria-label="Slate" className="space-y-2">
      <h2 className="font-semibold">This week's slate</h2>
      {rows === null && (
        <button
          type="button"
          disabled={loading || busy}
          className="min-h-11 rounded-md border border-border-soft px-3 text-sm disabled:opacity-50"
          onClick={() => void load()}
        >
          {loading ? "Loading the slate…" : "Load the slate"}
        </button>
      )}
      {error && (
        <p role="alert" className="text-sm">
          <strong>Error:</strong> {error}
        </p>
      )}
      {note && <p className="text-xs text-text-dim">{note}</p>}
      {rows?.length === 0 && <p className="text-sm text-text-dim">No contracts on the slate.</p>}
      <ul className="space-y-1">
        {rows?.map((r) => (
          <li key={`${r.contractId}|${r.side}`}>
            <button
              type="button"
              disabled={busy}
              className="min-h-11 text-left text-sm underline"
              onClick={() => {
                onOpen(r.gameId, r.contractId, r.side, "opportunity");
              }}
            >
              {r.call}: {r.gameId} · {r.contractId} · {r.side}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
