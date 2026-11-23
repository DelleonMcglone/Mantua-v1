import { useState } from "react";
import { assistantApi } from "./assistant-api.ts";
import type { Entry } from "./assistant-core.ts";
import { Transcript } from "./Transcript.tsx";

/**
 * Task 032 — `/ops/assistant`: ask about Mantua's analytics in plain
 * language. Every answer comes from Mantua's tools and is checked before
 * it is shown, with its sources. The assistant can create a trade preview
 * and hand it to the preview screen, where a paper order is confirmed;
 * there is no live trading. The operator key is kept in memory only.
 */
export function AssistantPage({ onBack }: { onBack: () => void }) {
  const [key, setKey] = useState("");
  const [message, setMessage] = useState("");
  const [resumeId, setResumeId] = useState("");
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [entries, setEntries] = useState<Entry[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const run = async (f: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await f();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong");
    } finally {
      setBusy(false);
    }
  };
  const field =
    "mt-1 block min-h-11 w-full rounded-md border border-border-soft bg-bg-elev px-2 py-1.5 text-sm";
  return (
    <main className="mx-auto max-w-3xl space-y-4 px-4 py-6">
      <button
        type="button"
        className="min-h-11 text-xs text-text-mute hover:text-text"
        onClick={onBack}
      >
        ← Mantua
      </button>
      <h1 className="text-xl font-semibold">Ask Mantua</h1>
      <p className="text-sm text-text-dim">
        Answers come only from Mantua's data, with their sources. Paper trading only: there is no
        live trading.
      </p>
      <label className="block text-sm">
        Operator key
        <input
          type="password"
          autoComplete="off"
          className={field}
          value={key}
          onChange={(e) => {
            setKey(e.target.value);
          }}
        />
      </label>
      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void run(async () => {
            setEntries(await assistantApi.resume(key, resumeId));
            setConversationId(resumeId);
          });
        }}
      >
        <label className="flex-1 text-sm">
          Resume a conversation (id)
          <input
            className={field}
            value={resumeId}
            onChange={(e) => {
              setResumeId(e.target.value);
            }}
          />
        </label>
        <button
          type="submit"
          disabled={busy || !key || !resumeId}
          className="min-h-11 rounded-md border border-border-soft px-4 text-sm"
        >
          Resume
        </button>
      </form>
      {conversationId && <p className="text-xs text-text-dim">Conversation {conversationId}</p>}
      <Transcript entries={entries} />
      {error && (
        <p role="alert" className="text-sm">
          <strong>Error:</strong> {error}
        </p>
      )}
      <form
        className="space-y-2"
        onSubmit={(e) => {
          e.preventDefault();
          const m = message.trim();
          void run(async () => {
            const reply = await assistantApi.send(key, conversationId, m);
            setConversationId(reply.conversationId);
            setEntries((x) => [...x, { message: m, reply }]);
            setMessage("");
          });
        }}
      >
        <label className="block text-sm">
          Your question
          <textarea
            rows={3}
            className={field}
            value={message}
            onChange={(e) => {
              setMessage(e.target.value);
            }}
          />
        </label>
        <button
          type="submit"
          disabled={busy || !key || !message.trim()}
          className="min-h-11 rounded-md border border-border-soft px-4 text-sm"
        >
          {busy ? "Working…" : "Ask"}
        </button>
      </form>
    </main>
  );
}
