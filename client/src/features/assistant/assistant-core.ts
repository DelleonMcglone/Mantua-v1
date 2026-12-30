/**
 * Task 032 — the assistant page: its path and the shapes the assistant
 * API returns. Pure.
 */

export const ASSISTANT_PATH = "/ops/assistant";
export const isAssistantPath = (pathname: string): boolean =>
  pathname.replace(/\/+$/, "") === ASSISTANT_PATH;

export interface SourceRef {
  resultId: string;
  tool: string;
  input: unknown;
}
export interface Reply {
  conversationId: string;
  mode: "model" | "regenerated" | "table" | "refusal" | "error";
  text: string;
  sources: SourceRef[];
  links: { label: string; href: string }[];
  focus: { gameIds: string[]; note: string | null };
  /** Something the operator must know beside the answer; absent when there is nothing. */
  notice?: string;
  /** The figures behind the answer, as markdown tables: the model did not read them. */
  data?: string;
}
export interface Entry {
  message: string;
  reply: Reply;
}

/** @returns what an answer's mode means, in words, or null for a checked model answer */
export const modeNote = (m: Reply["mode"]): string | null =>
  m === "table"
    ? "The answer could not be checked, so the data is shown as the tools returned it."
    : m === "regenerated"
      ? "Rewritten once to match Mantua's data."
      : m === "refusal"
        ? "Not something the assistant can do."
        : null;

/** @returns a source as one line: its id, tool and input */
export const sourceLine = (s: SourceRef): string =>
  `${s.resultId} · ${s.tool} ${JSON.stringify(s.input)}`;
