import { useState } from "react";
import { assistantApi } from "../assistant/assistant-api.ts";
import { modeNote, sourceLine, type Entry } from "../assistant/assistant-core.ts";
import { decisionInLink, previewInLink } from "./flow-core.ts";

/**
 * Task 033 — the assistant beside the decision, with the page's key: a
 * question names the decision it is about (shown in the message, so the
 * assistant reads the same decision), a step chat runs lands on the same
 * timeline, and links to a decision or a preview open in place instead of
 * leaving the page.
 */
export function FlowChat({
  opKey,
  decision,
  onAfter,
  onSelectDecision,
  onOpenPreview,
}: {
  opKey: string;
  decision: { id: string; gameId: string } | null;
  onAfter: () => void;
  onSelectDecision: (id: string) => void;
  onOpenPreview: (id: string) => void;
}) {
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [entries, setEntries] = useState<Entry[]>([]);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const send = async () => {
    const m = decision
      ? `${message.trim()} (decision ${decision.id} on ${decision.gameId})`
      : message.trim();
    setBusy(true);
    setError(null);
    try {
      const reply = await assistantApi.send(opKey, conversationId, m);
      setConversationId(reply.conversationId);
      setEntries((x) => [...x, { message: m, reply }]);
      setMessage("");
      onAfter();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong");
    } finally {
      setBusy(false);
    }
  };
  const linkButton = "min-h-11 text-left text-sm underline";
  return (
    <section aria-label="Chat" className="space-y-3">
      <h3 className="font-semibold">Ask Mantua</h3>
      <ol className="space-y-3">
        {entries.map((e, i) => (
          <li
            key={`${String(i)}-${e.message}`}
            className="space-y-1 rounded-md border border-border-soft p-2"
          >
            <p className="text-sm">
              <strong>You:</strong> {e.message}
            </p>
            <div data-mode={e.reply.mode} className="whitespace-pre-wrap text-sm">
              <strong>Mantua:</strong> {e.reply.text}
            </div>
            {modeNote(e.reply.mode) && (
              <p className="text-xs text-text-dim">{modeNote(e.reply.mode)}</p>
            )}
            {e.reply.links.map((l) => {
              const d = decisionInLink(l.href);
              const p = previewInLink(l.href);
              return (
                <button
                  key={l.href}
                  type="button"
                  className={linkButton}
                  onClick={() => {
                    if (d) onSelectDecision(d);
                    else if (p) onOpenPreview(p);
                  }}
                >
                  {l.label}
                </button>
              );
            })}
            {e.reply.sources.length > 0 && (
              <details className="text-xs text-text-dim">
                <summary className="min-h-11 cursor-pointer py-3">
                  Sources ({e.reply.sources.length})
                </summary>
                <ul className="list-disc pl-5">
                  {e.reply.sources.map((s) => (
                    <li key={s.resultId}>{sourceLine(s)}</li>
                  ))}
                </ul>
              </details>
            )}
          </li>
        ))}
      </ol>
      {error && (
        <p role="alert" className="text-sm">
          <strong>Error:</strong> {error}
        </p>
      )}
      <form
        className="space-y-2"
        onSubmit={(e) => {
          e.preventDefault();
          void send();
        }}
      >
        <label className="block text-sm">
          Your question{decision ? " about this decision" : ""}
          <textarea
            rows={2}
            className="mt-1 block w-full rounded-md border border-border-soft bg-bg-elev px-2 py-1.5 text-sm"
            value={message}
            onChange={(e) => {
              setMessage(e.target.value);
            }}
          />
        </label>
        <button
          type="submit"
          disabled={busy || !message.trim()}
          className="min-h-11 rounded-md border border-border-soft px-4 text-sm"
        >
          {busy ? "Working…" : "Ask"}
        </button>
      </form>
    </section>
  );
}
