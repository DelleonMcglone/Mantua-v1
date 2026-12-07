/**
 * Beta session, 2026-12-06 — the model's working notes must not reach the
 * chat ("Both candidates are the same franchise (Jacksonville), just two
 * keys. Let me pull the matchup directly."). The user sees findings and
 * next steps; each tool call already shows as its own status line.
 *
 * Two guards, both in code so the prompt is not the only defence:
 *  - `isWorkingNote` recognises a sentence that narrates the work (what
 *    will be called next, how a team or game was matched, keys and ids,
 *    retries) rather than stating a finding.
 *  - `createNoteFilter` applies it to streamed text sentence by sentence,
 *    so text still streams while such sentences are dropped.
 *
 * The patterns are deliberately narrow: a finding that is wrongly dropped
 * is worse than a note that slips through, so "let me know…" and
 * "I'll place it once you confirm" pass.
 */

const NEXT_STEP_VERBS =
  "pull|check|look|try|grab|fetch|query|re-?run|retry|resolve|dig|search|call|load|read|verify|find|get|use|run|start|confirm";

const PATTERNS: RegExp[] = [
  // "Let me pull the matchup directly." / "I'll check the injury report next."
  new RegExp(
    `\\b(let me|let's|i'll|i will|i need to|i should|i'm going to|i am going to|now i'll|next i'll|first i'll|time to)\\s+(?:(?:first|now|just|also|quickly|go|then)\\s+)*(?:${NEXT_STEP_VERBS})\\b(?!\\s+(?:you|it once|that for you|back to you))`,
    "i",
  ),
  // Tool names are never user-facing.
  /\b(?:mantua|get|search|call)_[a-z0-9]+(?:_[a-z0-9]+)*\b/,
  // How a team, game or market was matched.
  /\bcandidates?\b[^.!?]*\b(?:franchise|team|game|market|keys?|ids?|match(?:es)?)\b/i,
  /\b(?:two|both|three|multiple|several|duplicate)\s+(?:keys|ids|records|entries|rows)\b/i,
  /\b(?:just|only)\s+(?:two|three|\d+)\s+keys\b/i,
  /\b(?:provider|event|team|franchise|market|outcome)\s?(?:event\s?)?(?:key|id|index)s?\b/i,
  /\b(?:providerEventId|outcomeIndex|marketId|confirmationId)\b/,
  // Talking about the tools rather than the answer.
  /\bthe (?:tool|call|lookup|query|request|api|endpoint)\b[^.!?]*\b(?:returned|failed|errored|came back|timed out|needs|expects|wants)\b/i,
  /\b(?:that|the) (?:call|lookup|query|request) (?:failed|errored|didn't work|did not work)\b/i,
];

/** True when a sentence narrates the work instead of stating a finding. */
export function isWorkingNote(sentence: string): boolean {
  const s = sentence.trim();
  if (s.length === 0) return false;
  return PATTERNS.some((p) => p.test(s));
}

/** A sentence ends at . ! ? (with a closing quote or bracket) plus space, or at a newline. */
const BOUNDARY = /[.!?]["')\]]?\s+|\n+/g;

/** Drop working-note sentences from a finished piece of text. */
export function stripWorkingNotes(text: string): string {
  const f = createNoteFilter();
  return f.push(text) + f.flush();
}

export interface NoteFilter {
  /** Feed a text delta; returns the text that is safe to show now. */
  push: (delta: string) => string;
  /** End of the text: returns what remains, filtered. */
  flush: () => string;
}

/**
 * A streaming filter: text is released one complete sentence at a time, and
 * a sentence that is a working note is dropped. The tail after the last
 * sentence boundary is held until the next delta or `flush`.
 */
export function createNoteFilter(): NoteFilter {
  let held = "";
  const release = (final: boolean): string => {
    let out = "";
    let from = 0;
    BOUNDARY.lastIndex = 0;
    for (let m = BOUNDARY.exec(held); m !== null; m = BOUNDARY.exec(held)) {
      const end = m.index + m[0].length;
      const sentence = held.slice(from, end);
      if (!isWorkingNote(sentence)) out += sentence;
      from = end;
    }
    held = held.slice(from);
    if (final) {
      if (!isWorkingNote(held)) out += held;
      held = "";
    }
    return out;
  };
  return {
    push: (delta) => {
      held += delta;
      return release(false);
    },
    flush: () => release(true),
  };
}
