import { DataBlock } from "./DataBlock.tsx";
import { modeNote, sourceLine, type Entry } from "./assistant-core.ts";

/**
 * Task 032 — the conversation so far: each question, the checked answer,
 * a note when the answer is a refusal, a rewrite or the plain data table,
 * links into Mantua's screens (a preview to review and confirm) and the
 * sources: every tool call and its result id.
 */
export function Transcript({ entries }: { entries: Entry[] }) {
  return (
    <ol aria-label="Conversation" className="space-y-4">
      {entries.map((e, i) => {
        const note = modeNote(e.reply.mode);
        return (
          <li
            key={`${String(i)}-${e.message}`}
            className="space-y-2 rounded-md border border-border-soft p-3"
          >
            <p className="text-sm">
              <strong>You:</strong> {e.message}
            </p>
            <div data-mode={e.reply.mode} className="whitespace-pre-wrap text-sm">
              <strong>Mantua:</strong> {e.reply.text}
            </div>
            {e.reply.data && <DataBlock data={e.reply.data} />}
            {note && <p className="text-xs text-text-dim">{note}</p>}
            {e.reply.notice && (
              <p role="status" className="text-xs text-text-dim">
                {e.reply.notice}
              </p>
            )}
            {e.reply.links.map((l) => (
              <a
                key={l.href}
                href={l.href}
                className="inline-flex min-h-11 items-center text-sm underline"
              >
                {l.label}
              </a>
            ))}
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
        );
      })}
    </ol>
  );
}
