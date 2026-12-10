/**
 * Task 120 — a turn's chart follow-up prompts, as one row of chips at the
 * end of the reply, where they displace nothing when they appear. Pressing
 * one asks its question the way typing it would: nothing else happens, and
 * no chip trades. A chip shows a short label; its accessible name is the
 * label followed by the full question, which is also its tooltip and
 * appears in the thread once asked.
 */
import type { FollowUp } from "./follow-ups.ts";

export function ChartFollowUps({
  prompts,
  onAsk,
}: {
  /** The turn's prompts, in order. */
  prompts: readonly FollowUp[];
  /** Sends a question as the reader's own. */
  onAsk: (text: string) => void;
}) {
  if (prompts.length === 0) return null;
  return (
    <div className="flex min-w-0 flex-wrap gap-1.5" data-testid="chart-follow-ups">
      {prompts.map((p) => (
        <button
          key={p.text}
          type="button"
          title={p.text}
          aria-label={`${p.label}. Asks: ${p.text}`}
          onClick={() => {
            onAsk(p.text);
          }}
          className="min-h-11 max-w-full cursor-pointer rounded-full border border-border-soft px-3 py-1 text-left text-[12px] text-text-dim transition-colors hover:border-accent hover:text-text md:min-h-0"
        >
          {p.label}
        </button>
      ))}
    </div>
  );
}
